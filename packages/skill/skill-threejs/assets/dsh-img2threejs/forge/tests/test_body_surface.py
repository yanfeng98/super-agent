"""Body surface extraction, exact signed distance and pose skinning tests."""
from __future__ import annotations

import math
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "stage2_spec"))

from _shared.body_surface import (  # noqa: E402
    BodySurface,
    BodySurfaceError,
    body_surface_from_spec,
)
from stage2_spec import parametric_humanoid  # noqa: E402


def _parametric_spec():
    template = parametric_humanoid.generate_template(None)
    return {
        "componentTree": [{
            "id": "humanoid-body",
            "primitive": "parametric-humanoid",
            "geometryDescriptor": {"humanoidTemplate": template},
        }]
    }


class BodySurfaceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.spec = _parametric_spec()
        cls.body = body_surface_from_spec(cls.spec, "humanoid-body")

    def test_signed_distance_sign_is_exact(self) -> None:
        self.assertLess(self.body.signed_distance((0.0, 1.2, 0.0)), 0.0)
        self.assertGreater(self.body.signed_distance((0.0, 1.2, 0.4)), 0.0)
        self.assertGreater(self.body.signed_distance((0.0, 5.0, 0.0)), 0.0)
        surface = self.body.vertices[0]
        self.assertLess(abs(self.body.signed_distance(surface)), 1e-5)

    def test_nearest_distance_matches_true_surface_offset(self) -> None:
        front = max(v[2] for v in self.body.vertices if abs(v[0]) < 0.02 and abs(v[1] - 1.2) < 0.05)
        back = min(v[2] for v in self.body.vertices if abs(v[0]) < 0.02 and abs(v[1] - 1.2) < 0.05)
        self.assertAlmostEqual(self.body.signed_distance((0.0, 1.2, 0.3)), 0.3 - front, delta=0.01)
        self.assertAlmostEqual(self.body.signed_distance((0.0, 1.2, -0.3)), 0.3 + back, delta=0.01)

    def test_nearest_vertex_inherits_skin_weights(self) -> None:
        point = self.body.vertices[42]
        indices, weights = self.body.weights_for_point(point)
        self.assertEqual(indices, self.body.skin_indices[42])
        self.assertEqual(weights, self.body.skin_weights[42])
        self.assertAlmostEqual(sum(weights), 1.0, delta=1e-4)

    def test_region_axes_and_vertices_cover_torso_and_limbs(self) -> None:
        origin, direction, length = self.body.region_axis("torso")
        self.assertGreater(length, 0.5)
        self.assertAlmostEqual(sum(d * d for d in direction), 1.0, delta=1e-9)
        for region in ("arm-l", "arm-r", "leg-l", "leg-r"):
            with self.subTest(region=region):
                _, axis, span = self.body.region_axis(region)
                self.assertGreater(span, 0.2)
                self.assertAlmostEqual(sum(d * d for d in axis), 1.0, delta=1e-9)
                self.assertGreater(len(self.body.region_vertices(region)), 10)

    def test_pose_rotation_moves_arm_vertices_only(self) -> None:
        arm_vertex = self.body.region_vertices("arm-l")[0]
        torso_vertex = self.body.region_vertices("torso")[0]
        rotations = [{"bone": "upper-arm-l", "axis": "z", "degrees": 45.0}]
        posed = self.body.posed_copy(rotations)
        arm_delta = math.dist(self.body.vertices[arm_vertex], posed.vertices[arm_vertex])
        torso_delta = math.dist(self.body.vertices[torso_vertex], posed.vertices[torso_vertex])
        self.assertGreater(arm_delta, 0.005)
        self.assertLess(torso_delta, 1e-9)
        self.assertLess(abs(posed.signed_distance(posed.vertices[arm_vertex])), 1e-4)

    def test_pose_rotation_composes_down_the_chain(self) -> None:
        rotations = [
            {"bone": "upper-arm-l", "axis": "z", "degrees": -30.0},
            {"bone": "forearm-l", "axis": "z", "degrees": -20.0},
        ]
        posed = self.body.posed_copy(rotations)
        elbow = posed.vertices[0]
        self.assertTrue(all(math.isfinite(v) for v in elbow))
        moved = sum(
            1 for i in self.body.region_vertices("arm-l")
            if math.dist(self.body.vertices[i], posed.vertices[i]) > 0.01
        )
        self.assertGreater(moved, 10)

    def test_unknown_bone_in_pose_is_refused(self) -> None:
        with self.assertRaises(BodySurfaceError):
            self.body.posed_copy([{"bone": "wing-l", "axis": "z", "degrees": 10.0}])

    def test_ring_stack_body_is_supported(self) -> None:
        spec = {"componentTree": [{
            "id": "torso-stack",
            "primitive": "lathe",
            "geometryDescriptor": {
                "ringStack": {
                    "rings": [[0.0, 0.2, 0.15], [1.0, 0.2, 0.15]],
                    "zOffsets": [0.0, 0.0],
                }
            },
        }]}
        surface = body_surface_from_spec(spec, "torso-stack")
        self.assertLess(surface.signed_distance((0.0, 0.5, 0.0)), 0.0)
        self.assertGreater(surface.signed_distance((0.5, 0.5, 0.0)), 0.0)

    def test_unmeasurable_body_is_refused_loudly(self) -> None:
        with self.assertRaises(BodySurfaceError):
            body_surface_from_spec({"componentTree": [{"id": "box", "primitive": "box"}]}, "box")
        with self.assertRaises(BodySurfaceError):
            body_surface_from_spec(self.spec, "missing")

    def test_body_surface_rejects_out_of_range_faces(self) -> None:
        with self.assertRaises(BodySurfaceError):
            BodySurface([[0.0, 0.0, 0.0]], [[0, 1, 2]])

    def test_ring_stack_loft_is_outward_wound(self) -> None:
        from _shared.body_surface import _ring_stack_faces

        for rings in ([[0.0, 0.2, 0.15], [1.0, 0.2, 0.15]],
                      [[0.0, 0.2, 0.15, 0.0], [1.0, 0.2, 0.15, 0.0]]):
            with self.subTest(rings=rings):
                vertices, faces = _ring_stack_faces(rings)
                volume = sum(
                    (vertices[a][0] * (vertices[b][1] * vertices[c][2] - vertices[b][2] * vertices[c][1])
                     + vertices[a][1] * (vertices[b][2] * vertices[c][0] - vertices[b][0] * vertices[c][2])
                     + vertices[a][2] * (vertices[b][0] * vertices[c][1] - vertices[b][1] * vertices[c][0])) / 6.0
                    for a, b, c in faces
                )
                self.assertGreater(volume, 0.0)
                surface = BodySurface(vertices, faces)
                self.assertGreater(surface.signed_distance((0.31, 0.5, 0.0)),
                                   surface.signed_distance((0.29, 0.5, 0.0)))

    def test_region_axis_zero_length_bone_reports_structured_error(self) -> None:
        surface = BodySurface(
            [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]], [[0, 1, 2]],
            bones=[
                {"id": "upper-arm-l", "jointPos": [0, 0, 0], "tipPos": [0, 0, 0]},
                {"id": "hand-l", "jointPos": [0, 0, 0], "tipPos": [0, 0, 0]},
            ],
        )
        with self.assertRaises(BodySurfaceError) as caught:
            surface.region_axis("arm-l")
        self.assertIn("zero length", str(caught.exception))

    def test_dominant_bone_uses_largest_skin_weight(self) -> None:
        surface = BodySurface(
            [[0.0, 0.0, 0.0]], [[0, 0, 0]],
            skin_indices=[[3, 7, 1, 2]], skin_weights=[[0.1, 0.6, 0.2, 0.1]],
        )
        self.assertEqual(surface.dominant_bone((0.0, 0.0, 0.0)), 7)
        ring = body_surface_from_spec({
            "componentTree": [{"id": "torso-stack", "primitive": "lathe",
                               "geometryDescriptor": {"ringStack": {"rings": [[0.0, 0.2, 0.15], [1.0, 0.2, 0.15]]}}}],
        }, "torso-stack")
        self.assertIsNone(ring.dominant_bone((0.0, 0.5, 0.0)))


if __name__ == "__main__":
    unittest.main()
