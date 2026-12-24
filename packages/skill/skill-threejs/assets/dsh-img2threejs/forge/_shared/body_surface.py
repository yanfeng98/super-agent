#!/usr/bin/env python3
"""Exact triangle-mesh body surface and linear-blend pose sampling for outfit checks.

The body surface comes from the spec's own `parametric-humanoid` mesh (or a ring-stack component
lofted into a closed mesh), never from a second hand-authored approximation. Signed distance is
`+` outside and `-` inside: the sign comes from ray parity and the magnitude from the nearest
point on a triangle, so a garment vertex can neither sink into the body nor float away from it
without being measured.

Pose sampling applies the rig's bone rotations to both the body and the garment vertices with
linear-blend skinning. Garment vertices inherit weights from their nearest body vertex, which is
what makes pose-dependent penetration a geometric measurement rather than a visual guess.

Pure Python 3.10+ standard library.
"""
from __future__ import annotations

import math
from typing import Any, Iterable, Mapping, Sequence

Point = tuple[float, float, float]
Triangle = tuple[int, int, int]

RAY_DIRECTION: Point = (0.8317, 0.3721, 0.4093)


class BodySurfaceError(ValueError):
    """The spec cannot describe a body surface for outfit checks."""


def _num(value: Any, label: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise BodySurfaceError(f"{label} must be a number, got {value!r}")
    number = float(value)
    if not math.isfinite(number):
        raise BodySurfaceError(f"{label} must be finite, got {number!r}")
    return number


def _vec3(value: Any, label: str) -> Point:
    if not isinstance(value, (list, tuple)) or len(value) != 3:
        raise BodySurfaceError(f"{label} must be [x, y, z]")
    return (_num(value[0], f"{label}[0]"), _num(value[1], f"{label}[1]"), _num(value[2], f"{label}[2]"))


def _sub(a: Point, b: Point) -> Point:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _add(a: Point, b: Point) -> Point:
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _scale(a: Point, s: float) -> Point:
    return (a[0] * s, a[1] * s, a[2] * s)


def _dot(a: Point, b: Point) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a: Point, b: Point) -> Point:
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _point_triangle_distance(p: Point, a: Point, b: Point, c: Point) -> float:
    """Ericson's closest-point-on-triangle distance."""
    ab, ac, ap = _sub(b, a), _sub(c, a), _sub(p, a)
    d1, d2 = _dot(ab, ap), _dot(ac, ap)
    if d1 <= 0.0 and d2 <= 0.0:
        return math.sqrt(_dot(ap, ap))
    bp = _sub(p, b)
    d3, d4 = _dot(ab, bp), _dot(ac, bp)
    if d3 >= 0.0 and d4 <= d3:
        return math.sqrt(_dot(bp, bp))
    vc = d1 * d4 - d3 * d2
    if vc <= 0.0 and d1 >= 0.0 and d3 <= 0.0:
        v = d1 / (d1 - d3)
        cp = _sub(p, _add(a, _scale(ab, v)))
        return math.sqrt(_dot(cp, cp))
    cp_vec = _sub(p, c)
    d5, d6 = _dot(ab, cp_vec), _dot(ac, cp_vec)
    if d6 >= 0.0 and d5 <= d6:
        return math.sqrt(_dot(cp_vec, cp_vec))
    vb = d5 * d2 - d1 * d6
    if vb <= 0.0 and d2 >= 0.0 and d6 <= 0.0:
        w = d2 / (d2 - d6)
        q = _sub(p, _add(a, _scale(ac, w)))
        return math.sqrt(_dot(q, q))
    va = d3 * d6 - d5 * d4
    if va <= 0.0 and (d4 - d3) >= 0.0 and (d5 - d6) >= 0.0:
        w = (d4 - d3) / ((d4 - d3) + (d5 - d6))
        q = _sub(p, _add(b, _scale(_sub(c, b), w)))
        return math.sqrt(_dot(q, q))
    denom = 1.0 / (va + vb + vc)
    v, w = vb * denom, vc * denom
    q = _sub(p, _add(a, _add(_scale(ab, v), _scale(ac, w))))
    return math.sqrt(_dot(q, q))


def _ray_hits_triangle(origin: Point, direction: Point, a: Point, b: Point, c: Point) -> bool:
    """Möller–Trumbore with a half-open barycentric convention so shared edges count once."""
    e1, e2 = _sub(b, a), _sub(c, a)
    h = _cross(direction, e2)
    det = _dot(e1, h)
    if abs(det) < 1e-12:
        return False
    inv = 1.0 / det
    s = _sub(origin, a)
    u = inv * _dot(s, h)
    if u < 0.0 or u >= 1.0:
        return False
    q = _cross(s, e1)
    v = inv * _dot(direction, q)
    if v < 0.0 or u + v >= 1.0:
        return False
    t = inv * _dot(e2, q)
    return t > 1e-9


def _rotation_matrix(axis: str, degrees: float) -> tuple[Point, Point, Point]:
    """Rotation matrix as three rows, for a Cartesian x/y/z axis."""
    theta = math.radians(degrees)
    c, s = math.cos(theta), math.sin(theta)
    if axis == "x":
        return ((1.0, 0.0, 0.0), (0.0, c, -s), (0.0, s, c))
    if axis == "y":
        return ((c, 0.0, s), (0.0, 1.0, 0.0), (-s, 0.0, c))
    if axis == "z":
        return ((c, -s, 0.0), (s, c, 0.0), (0.0, 0.0, 1.0))
    raise BodySurfaceError(f"unsupported rotation axis {axis!r}")


class BodySurface:
    """A closed triangle mesh with bone skinning, queryable as a signed distance field."""

    def __init__(
        self,
        vertices: Sequence[Sequence[float]],
        faces: Sequence[Sequence[int]],
        *,
        bones: Sequence[Mapping[str, Any]] = (),
        skin_indices: Sequence[Sequence[int]] = (),
        skin_weights: Sequence[Sequence[float]] = (),
        bone_names: Sequence[str] = (),
        shells: Sequence[Mapping[str, Any]] = (),
        name: str = "body",
    ) -> None:
        self.name = name
        self.vertices: list[Point] = [_vec3(v, f"{name}.vertices[{i}]") for i, v in enumerate(vertices)]
        self.faces: list[Triangle] = []
        for i, face in enumerate(faces):
            if len(face) != 3:
                raise BodySurfaceError(f"{name}.faces[{i}] must be a triangle")
            self.faces.append((int(face[0]), int(face[1]), int(face[2])))
        if not self.vertices or not self.faces:
            raise BodySurfaceError(f"{name} has no triangle surface")
        for tri in self.faces:
            for idx in tri:
                if idx < 0 or idx >= len(self.vertices):
                    raise BodySurfaceError(f"{name} face index {idx} out of range")
        self.bones = [dict(b) for b in bones]
        self.bone_names = list(bone_names)
        self.skin_indices = [list(map(int, row)) for row in skin_indices]
        self.skin_weights = [[float(w) for w in row] for row in skin_weights]
        self.shells = [dict(s) for s in shells]
        self.lo = tuple(min(v[axis] for v in self.vertices) for axis in range(3))
        self.hi = tuple(max(v[axis] for v in self.vertices) for axis in range(3))
        self.face_aabbs: list[tuple[Point, Point]] = [
            (
                tuple(min(self.vertices[i][axis] for i in tri) for axis in range(3)),
                tuple(max(self.vertices[i][axis] for i in tri) for axis in range(3)),
            )
            for tri in self.faces
        ]
        self._vertex_faces: list[list[int]] = [[] for _ in self.vertices]
        for face_index, tri in enumerate(self.faces):
            for idx in tri:
                self._vertex_faces[idx].append(face_index)
        self._grid, self._cell_size = self._build_grid()
        self._ray = _scale(RAY_DIRECTION, 1.0 / math.sqrt(_dot(RAY_DIRECTION, RAY_DIRECTION)))

    def _build_grid(self) -> tuple[dict[tuple[int, int, int], list[int]], float]:
        diagonal = math.sqrt(sum((self.hi[axis] - self.lo[axis]) ** 2 for axis in range(3)))
        cell = max(diagonal / 24.0, 1e-4)
        grid: dict[tuple[int, int, int], list[int]] = {}
        for face_index, (lo, hi) in enumerate(self.face_aabbs):
            base = [int(math.floor((lo[axis] - self.lo[axis]) / cell)) for axis in range(3)]
            top = [int(math.floor((hi[axis] - self.lo[axis]) / cell)) for axis in range(3)]
            for x in range(base[0], top[0] + 1):
                for y in range(base[1], top[1] + 1):
                    for z in range(base[2], top[2] + 1):
                        grid.setdefault((x, y, z), []).append(face_index)
        return grid, cell

    def _nearest_distance(self, p: Point) -> tuple[float, int]:
        key = tuple(int(math.floor((p[axis] - self.lo[axis]) / self._cell_size)) for axis in range(3))
        best = math.inf
        best_face = -1
        radius = 0
        while radius <= 48:
            for dx in range(-radius, radius + 1):
                for dy in range(-radius, radius + 1):
                    for dz in range(-radius, radius + 1):
                        if radius > 0 and max(abs(dx), abs(dy), abs(dz)) != radius:
                            continue
                        candidates = self._grid.get((key[0] + dx, key[1] + dy, key[2] + dz))
                        if not candidates:
                            continue
                        for face_index in candidates:
                            tri = self.faces[face_index]
                            d = _point_triangle_distance(
                                p, self.vertices[tri[0]], self.vertices[tri[1]], self.vertices[tri[2]]
                            )
                            if d < best:
                                best, best_face = d, face_index
            # Lower bound on the distance to any cell in the next ring.
            if best < math.inf:
                lower = max(0.0, radius * self._cell_size - self._cell_size)
                if best <= lower:
                    return best, best_face
            radius += 1
        if best_face < 0:
            raise BodySurfaceError(f"no nearby surface found for point {p}")
        return best, best_face

    def signed_distance(self, p: Point) -> float:
        """Signed distance to the closed body: positive outside, negative inside."""
        distance, _ = self._nearest_distance(p)
        hits = 0
        for (lo, hi), tri in zip(self.face_aabbs, self.faces):
            t_min, t_max = 1e-9, math.inf
            for axis in range(3):
                d = self._ray[axis]
                if abs(d) < 1e-12:
                    if p[axis] < lo[axis] or p[axis] > hi[axis]:
                        break
                else:
                    t1, t2 = (lo[axis] - p[axis]) / d, (hi[axis] - p[axis]) / d
                    t_min, t_max = max(t_min, min(t1, t2)), min(t_max, max(t1, t2))
                    if t_min > t_max:
                        break
            else:
                if _ray_hits_triangle(p, self._ray, *[self.vertices[i] for i in tri]):
                    hits += 1
        return -distance if hits % 2 == 1 else distance

    def nearest_vertex(self, p: Point) -> int:
        """Index of the nearest body vertex (used to inherit skin weights for a garment vertex)."""
        best = math.inf
        best_index = -1
        for index, vertex in enumerate(self.vertices):
            d = _dot(_sub(p, vertex), _sub(p, vertex))
            if d < best:
                best, best_index = d, index
        return best_index

    def weights_for_point(self, p: Point) -> tuple[list[int], list[float]]:
        """Bind weights for a garment vertex, inherited from the nearest body vertex."""
        index = self.nearest_vertex(p)
        if index < len(self.skin_indices) and index < len(self.skin_weights):
            return list(self.skin_indices[index]), list(self.skin_weights[index])
        return [], []

    def dominant_bone(self, p: Point) -> int | None:
        """Bone with the largest skin weight at `p`, for rigid single-bone binding."""
        indices, weights = self.weights_for_point(p)
        pairs = [(int(i), float(w)) for i, w in zip(indices, weights)]
        return max(pairs, key=lambda pair: pair[1])[0] if pairs else None

    def bone_transforms(self, rotations: Sequence[Mapping[str, Any]]) -> list[tuple[tuple[Point, Point, Point], Point]]:
        """Return one `(linear, translation)` rest-to-posed transform per bone.

        Each transform is `M_j(p) = M_parent(J_j + R_j(p - J_j))`, i.e. a rotation about the
        bone's own joint in the parent's posed frame. The order is derived from bone parent links
        so callers need not rely on the skeleton's array order.
        """
        by_name = {str(bone.get("id") or ""): index for index, bone in enumerate(self.bones)}
        by_index = {index: bone for index, bone in enumerate(self.bones)}
        identity = ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0))
        parent_of: dict[int, int | None] = {}
        for index, bone in enumerate(self.bones):
            parent = bone.get("parent")
            parent_of[index] = by_name.get(str(parent)) if parent else None
        order: list[int] = []
        visiting: set[int] = set()
        done: set[int] = set()

        def visit(index: int) -> None:
            if index in done or index in visiting:
                return
            visiting.add(index)
            parent = parent_of.get(index)
            if parent is not None and parent in by_index:
                visit(parent)
            visiting.discard(index)
            done.add(index)
            order.append(index)

        for index in range(len(self.bones)):
            visit(index)
        local: dict[int, tuple[tuple[Point, Point, Point], Point]] = {}
        for rotation in rotations:
            bone_index = by_name.get(str(rotation.get("bone") or ""))
            if bone_index is None:
                raise BodySurfaceError(f"pose rotation names unknown bone {rotation.get('bone')!r}")
            axis = str(rotation.get("axis") or "")
            degrees = _num(rotation.get("degrees"), "pose rotation.degrees")
            rows = _rotation_matrix(axis, degrees)
            joint = _vec3(self.bones[bone_index].get("jointPos"), f"bone {rotation['bone']}.jointPos")
            # p -> joint + R(p - joint) = R p + (joint - R joint)
            shift = _sub(joint, tuple(_dot(row, joint) for row in rows))
            prev = local.get(bone_index, (identity, (0.0, 0.0, 0.0)))
            local[bone_index] = (rows, shift) if prev == (identity, (0.0, 0.0, 0.0)) else prev
        transforms: list[tuple[tuple[Point, Point, Point], Point]] = [(identity, (0.0, 0.0, 0.0))] * len(self.bones)
        for index in order:
            parent = parent_of.get(index)
            parent_m = transforms[parent] if parent is not None else (identity, (0.0, 0.0, 0.0))
            own = local.get(index, (identity, (0.0, 0.0, 0.0)))
            # Compose parent_m(own(p)): linear = parent_linear * own_linear,
            # translation = parent_linear * own_shift + parent_shift.
            rows, shift = own
            pl, pt = parent_m
            combined_rows = tuple(
                tuple(sum(pl[r][k] * rows[k][c] for k in range(3)) for c in range(3))
                for r in range(3)
            )
            rotated_shift = tuple(sum(pl[r][k] * shift[k] for k in range(3)) for r in range(3))
            combined_shift = _add(rotated_shift, pt)
            transforms[index] = (combined_rows, combined_shift)
        return transforms

    @staticmethod
    def apply_transform(p: Point, m: tuple[tuple[Point, Point, Point], Point]) -> Point:
        rows, shift = m
        return tuple(sum(rows[r][c] * p[c] for c in range(3)) + shift[r] for r in range(3))  # type: ignore[return-value]

    def pose_vertices(
        self,
        points: Sequence[Point],
        rotations: Sequence[Mapping[str, Any]],
        *,
        weights: Sequence[tuple[list[int], list[float]]] | None = None,
    ) -> list[Point]:
        """Apply linear-blend skinning to `points` under `rotations`.

        @param points: bind-pose vertices.
        @param rotations: bone rotation records `{bone, axis, degrees}`.
        @param weights: per-point `(bone_indices, bone_weights)`; inferred from nearest body vertex if omitted.
        @returns: posed vertices in the same order.
        """
        transforms = self.bone_transforms(rotations)
        identity = ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0))
        posed: list[Point] = []
        for index, p in enumerate(points):
            pair = weights[index] if weights is not None else self.weights_for_point(p)
            indices, values = pair
            total = 0.0
            out = [0.0, 0.0, 0.0]
            for slot, weight in zip(indices, values):
                if weight <= 0.0:
                    continue
                transform = transforms[slot] if 0 <= slot < len(transforms) else (identity, (0.0, 0.0, 0.0))
                q = self.apply_transform(p, transform)
                for axis in range(3):
                    out[axis] += q[axis] * weight
                total += weight
            if total <= 0.0:
                posed.append(p)
            else:
                posed.append((out[0] / total, out[1] / total, out[2] / total))
        return posed

    def posed_copy(self, rotations: Sequence[Mapping[str, Any]]) -> "BodySurface":
        """A new BodySurface with its vertices posed but the same topology and weights."""
        indices, weights = [], []
        for index in range(len(self.vertices)):
            if index < len(self.skin_indices):
                indices.append(self.skin_indices[index])
                weights.append(self.skin_weights[index])
            else:
                indices.append([])
                weights.append([])
        moved = self.pose_vertices(self.vertices, rotations, weights=list(zip(indices, weights)))
        return BodySurface(
            moved, self.faces, bones=self.bones, skin_indices=indices, skin_weights=weights,
            bone_names=self.bone_names, shells=self.shells, name=self.name,
        )

    def region_vertices(self, region: str) -> list[int]:
        """Vertex indices belonging to a named body region (`torso`, `arm-l`, ...)."""
        wanted = {
            "torso": "core",
            "arm-l": "arm-left",
            "arm-r": "arm-right",
            "leg-l": "leg-left",
            "leg-r": "leg-right",
        }.get(region)
        if wanted is None:
            raise BodySurfaceError(f"unknown body region {region!r}")
        vertices: set[int] = set()
        shells = [s for s in self.shells if wanted in str(s.get("name") or "")]
        if not shells and wanted == "core":
            shells = [s for s in self.shells if "core" in str(s.get("name") or "")]
        if shells:
            for shell in shells:
                start = int(shell.get("faceStart", 0))
                end = int(shell.get("faceEnd", len(self.faces)))
                for face_index in range(start, min(end, len(self.faces))):
                    vertices.update(self.faces[face_index])
        else:
            # Ring-stack bodies have no shells; split by lateral sign and height.
            for index, (x, y, _) in enumerate(self.vertices):
                if wanted in {"arm-left", "arm-right"}:
                    if wanted == "arm-left" and x > 0:
                        vertices.add(index)
                    elif wanted == "arm-right" and x < 0:
                        vertices.add(index)
                elif wanted in {"leg-left", "leg-right"}:
                    if y <= self.lo[1] + 0.45 * (self.hi[1] - self.lo[1]):
                        if wanted == "leg-left" and x > 0:
                            vertices.add(index)
                        elif wanted == "leg-right" and x < 0:
                            vertices.add(index)
                else:
                    vertices.add(index)
        return sorted(vertices)

    def region_axis(self, region: str) -> tuple[Point, Point, float]:
        """Return `(origin, unit_direction, length)` for a named region's band axis."""
        if region == "torso":
            pelvis = next((b for b in self.bones if b.get("id") == "pelvis"), None)
            chest = next((b for b in self.bones if b.get("id") == "chest"), None)
            lo = _num(pelvis["jointPos"][1], "pelvis.jointPos[1]") if pelvis else self.lo[1] + 0.5 * (self.hi[1] - self.lo[1])
            hi = _num(chest["tipPos"][1], "chest.tipPos[1]") if chest else self.hi[1] - 0.15 * (self.hi[1] - self.lo[1])
            return (0.0, lo, 0.0), (0.0, 1.0, 0.0), max(hi - lo, 1e-6)
        start_bone, end_bone = {
            "arm-l": ("upper-arm-l", "hand-l"),
            "arm-r": ("upper-arm-r", "hand-r"),
            "leg-l": ("thigh-l", "foot-l"),
            "leg-r": ("thigh-r", "foot-r"),
        }[region]
        bone = next((b for b in self.bones if b.get("id") == start_bone), None)
        last = next((b for b in self.bones if b.get("id") == end_bone), None)
        if bone is None or last is None:
            raise BodySurfaceError(f"body has no bone chain {start_bone!r}..{end_bone!r} for region {region!r}")
        joint = _vec3(bone.get("jointPos"), f"{start_bone}.jointPos")
        tip = _vec3(last.get("tipPos"), f"{end_bone}.tipPos")
        delta = _sub(tip, joint)
        length = math.sqrt(_dot(delta, delta))
        if length < 1e-9:
            raise BodySurfaceError(f"bone chain {start_bone!r}..{end_bone!r} has zero length for region {region!r}")
        return joint, _scale(delta, 1.0 / length), length


def _ring_stack_faces(rings: Sequence[Sequence[float]], radial: int = 16) -> tuple[list[Point], list[Triangle]]:
    """Loft `[y, rx, rz]` or `[y, rx, rz, zc]` rings into a closed, outward-wound mesh."""
    rows = sorted(rings, key=lambda r: float(r[0]))
    vertices: list[Point] = []
    for row in rows:
        if len(row) < 3:
            raise BodySurfaceError("ringStack ring needs [y, rx, rz] or [y, rx, rz, zc]")
        y, rx, rz = float(row[0]), float(row[1]), float(row[2])
        zc = float(row[3]) if len(row) > 3 else 0.0
        for j in range(radial):
            theta = (j / radial) * 2.0 * math.pi
            vertices.append((rx * math.cos(theta), y, zc + rz * math.sin(theta)))
    bottom = (0.0, float(rows[0][0]), float(rows[0][3]) if len(rows[0]) > 3 else 0.0)
    top = (0.0, float(rows[-1][0]), float(rows[-1][3]) if len(rows[-1]) > 3 else 0.0)
    bottom_idx = len(vertices)
    vertices.append(bottom)
    top_idx = len(vertices)
    vertices.append(top)
    faces: list[Triangle] = []
    for i in range(len(rows) - 1):
        for j in range(radial):
            a, b = i * radial + j, i * radial + (j + 1) % radial
            c, d = (i + 1) * radial + j, (i + 1) * radial + (j + 1) % radial
            faces.append((a, d, b))
            faces.append((a, c, d))
    for j in range(radial):
        faces.append((bottom_idx, j, (j + 1) % radial))
        last = (len(rows) - 1) * radial
        faces.append((top_idx, last + (j + 1) % radial, last + j))
    return vertices, faces


def body_surface_from_spec(spec: Mapping[str, Any], body_component_id: str | None = None) -> BodySurface:
    """Extract the fitted body's triangle surface and skinning from a sculpt spec.

    Accepts a `parametric-humanoid` component (`geometryDescriptor.humanoidTemplate.mesh`) or a
    component carrying `geometryDescriptor.ringStack.rings`. Anything else is refused loudly
    instead of approximating a body that the gate would then mis-measure.
    """
    components = spec.get("componentTree")
    if not isinstance(components, list):
        raise BodySurfaceError("spec has no componentTree")
    by_id = {str(c.get("id")): c for c in components if isinstance(c, dict)}
    component = None
    if body_component_id:
        component = by_id.get(str(body_component_id))
        if component is None:
            raise BodySurfaceError(f"body component {body_component_id!r} not found in componentTree")
    else:
        for candidate in components:
            if isinstance(candidate, dict) and candidate.get("primitive") == "parametric-humanoid":
                component = candidate
                break
    if component is None:
        raise BodySurfaceError(f"body component {body_component_id!r} not found in componentTree")
    descriptor = component.get("geometryDescriptor")
    if not isinstance(descriptor, dict):
        raise BodySurfaceError(f"body component {component.get('id')!r} has no geometryDescriptor")
    template = descriptor.get("humanoidTemplate")
    if isinstance(template, dict) and isinstance(template.get("mesh"), dict):
        mesh = template["mesh"]
        return BodySurface(
            mesh["vertices"], mesh["faces"],
            bones=template.get("bones", ()),
            skin_indices=mesh.get("skinIndices", ()),
            skin_weights=mesh.get("skinWeights", ()),
            bone_names=mesh.get("boneNames", ()),
            shells=mesh.get("shells", ()),
            name=str(component.get("id")),
        )
    stack = descriptor.get("ringStack")
    if isinstance(stack, dict) and isinstance(stack.get("rings"), list) and stack["rings"]:
        offsets = stack.get("zOffsets") if isinstance(stack.get("zOffsets"), list) else None
        rings = [
            [float(list(ring)[0]), float(list(ring)[1]), float(list(ring)[2]),
             float(offsets[i]) if offsets and i < len(offsets) else 0.0]
            for i, ring in enumerate(stack["rings"])
        ]
        vertices, faces = _ring_stack_faces(rings)
        return BodySurface(vertices, faces, name=str(component.get("id")))
    raise BodySurfaceError(
        f"body component {component.get('id')!r} has neither a parametric mesh nor a ring stack; "
        "outfit checks need a measurable body surface"
    )
