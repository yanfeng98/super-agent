# Hair

How img2threejs reconstructs hair, what it measures, and — as precisely as possible — what it does
not know.

## Why hair needed its own subsystem

Before this, hair was one ellipsoid (`forge/stage2_spec/new_sculpt_spec.py`, the `("hair", "Hair",
"ellipsoid", ...)` entry). A grep for `hair` across `forge/` returned 44 lines, all of them tests,
comments or material ids, and none of them logic. Three pieces existed and were unused: a
`faceLandmarks.hairline` slot no generator read, a `fiber-strand` topology class with nothing behind
it, and the `tapered-sweep` primitive with zero specs using it.

The gap that mattered was not geometric. In one session, four separate diagnoses of a single
hairstyle were wrong, and every one was caught only by measurement after the fact. So the gates were
built before the generators.

## The measurement that set the architecture

The reference this pipeline calibrates against is
`public/references/low-poly-humanoid-glb/human_pbr.glb`. Probing it:

| property | value |
| --- | --- |
| vertices | 570,400 |
| triangles | 1,000,000 |
| meshes / materials | 1 / 1, merged |
| textures | diffuse, normal, metallic-roughness (PNG) |
| skins / animations | 0 / 0 |

`forge/stage1_intake/probe_glb.py` reports `"reliableSemanticBoundary": "multipart-glb-required"` —
the hair cannot be separated from the body by metadata.

Surface roughness, measured as the radial step between adjacent azimuth bins at each height:

| height band | radial step | vs control |
| --- | --- | --- |
| crown / hair | 0.00338 | **+8%** |
| upper hair | 0.00405 | +30% |
| hair / brow | 0.00429 | +38% |
| face / cheek | 0.00385 | +23% |
| **torso (no hair, control)** | **0.00312** | — |

The hair surface is as smooth as a torso. At a head radius of ~0.10 that is roughly 3.4 mm of
undulation, where a real lock is 10–30 mm. **The reference contains no lock geometry.** Its entire
strand appearance is in the diffuse and normal textures.

Two consequences follow, and they run in opposite directions to the obvious plan:

1. Since img2threejs emits code and no textures, the strand impression must come from **faceting and
   material response**, not from adding lock geometry.
2. The reference **cannot calibrate lock parameters**, because it has none to measure.

## Representation tiers

| tier | what it is | calibration |
| --- | --- | --- |
| `shell` (default) | a faceted mass hugging the scalp | measurable against the reference |
| `masses` | a shell plus a few named regional masses | envelope measurable |
| `locks` | individual tapered locks | **no ground truth available** |

`locks` is not forbidden. It emits a warning naming exactly why its numbers are derived rather than
observed. Unblocking it needs a multipart GLB with a separated, named hair mesh.

## Primitives

| primitive | verdict |
| --- | --- |
| `tapered-sweep` | preferred — curved spine, parallel transport, reaches a true point |
| `curve-sweep`, `lathe`, `ellipsoid` | allowed |
| `instanced-cluster` | allowed, for distant strand impressions only |
| `plane-card` | **rejected** — needs an alpha texture, which this pipeline cannot emit |
| `tube` | **rejected** — constant radius, reads as a noodle |
| `box` | **rejected** |

Enforced in `forge/stage2_spec/hair_profile.py` and again per-component in
`validate_sculpt_spec.py`.

## The stages

### Stage 1 — `extract_hair_evidence.py`

Measures from reference images: hair/skin split (Otsu, not a percentile — see below), banded dark
coverage across crown/mid/jaw, the hairline (writing the `faceLandmarks.hairline` slot that has
existed unfilled since v1.2), the specular band position, and the root-to-tip luminance delta.

It reports `notObserved` explicitly. A frontal-only set states that the rear of the head was never
seen, so nothing downstream authors a nape as if it were measured.

> **A trap worth recording.** The first implementation thresholded at a fixed percentile. That makes
> the reported hair fraction true by construction: it read 0.380, 0.384 and 0.382 across three
> different views of the same subject, which looks like agreement and is arithmetic. Otsu's
> between-class variance split fixed it, and the same three views now read 0.387 / 0.592 / 0.747 —
> front lowest because the face occupies it, rear highest.

### Stage 2 — `hair_profile.py` and `compile_hair_profile.py`

`hair_profile.py` defines and validates the schema; `compile_hair_profile.py` turns it into a
finite, named, readable `componentTree` hair layer. The distinction still matters: a schema reads
like a working feature, so the compiler, the emitted masses and the build-time gate are what make
it one.

The schema has `scalpComponentId` (the head component whose ring stack the scalp is derived from,
never authored twice), `hairline` (control points in scalp `(u, v)`), `flowField` (part line,
whorls, gravity, sweep — about six numbers, which is what makes a wide range of styles reachable
without authoring a direction per mass), and an editable layer: `groups[]` with region, fringe,
flow overrides, length, width, thickness, curl and strand count. `masses[]` remains as the original
mass-level shorthand and is mutually exclusive with `groups[]`. Editing one group and recompiling
regenerates only that group's named masses; `shell`, `standProud` and `calibration` govern the
shared scalp layer and clearance.
Each group compiles to one named `tapered-sweep` mass per root: `strandCount` fans a single
`root` into numbered masses, an explicit `roots` array gives one mass per entry, and any other
group primitive is rejected by the compiler because only `tapered-sweep` stations are emitted.

**Roots are `(u, v)` on the scalp, never absolute positions.** An absolute root is a hard validation
error. This is the same binding Blender uses for hair, where a curve root is a
`surface_uv_coordinate` on the emitter mesh, and it makes the recorded failure structurally
impossible rather than a matter of authoring care. The compiler samples the head's scaled ring
stack at each root and carries `(u, v)` on the emitted component as `hairRoot`.

### Stage 3 — `standProud` and the clearance march

A component declares `standProud: {againstComponentId, clearance, maxPush}`. The generator emits
`applyStandProud`, which pushes every vertex outward along its **own radial spoke** from the ring
stack's z centre until a signed distance field reads at least `clearance`, capped at `maxPush`.

The compiler now runs the same march in Python before writing the stations (`march_stations_proud`),
so the geometry that ships is already clear of the skull and the runtime march is a no-op. The
spoke starts at the section's z centre, not at z = 0: a skull with z offsets has its axis at
`(0, zc)`, and measuring from z = 0 made an on-axis crown vertex march sideways through the cap.

This is `hug` from the hand-written showcase demo, generalised into the skill. In that demo the
garment held its clearance as a measurement and worked; the hair held the same requirement as a
comment and broke. `maxPush` is required, not optional: an uncapped march walks inner vertices
through the target and out the far side.

Hair material comes from `hair.human.code-only` in the material reference — no maps, higher sheen
and anisotropy than the textured profile, because with no `anisotropyMap` and no `normalMap` those
are the only carriers left. A `rootTipGradient` emits vertex colours along the mass's own axis.

### Stage 4 — the gates

| gate | kind | catches |
| --- | --- | --- |
| `hair_geometry_gate.py` | **hard** | unresolved clearance, exposed scalp and bare strips on the exact emitted vertices |
| `scalp_exposure.py` | **hard** | skull showing through, geometrically, before any render |
| `hair_gate.py` | soft | banded coverage delta, hairline offset, highlight-band offset |

`hair_geometry_gate.py` reconstructs the exact vertices the factory emits from the compiled
`tapered-sweep` stations, checks per-vertex `standProud` clearance and absolute roots, and feeds
those same vertices to `scalp_exposure`. The gate and the geometry are one point set, closing the
gap where the old gate measured spec-derived points while the runtime march displaced vertices.

`calibrate_hair_locks.py` measures taper ratio, cross-section aspect and tip radius normalised by
the head's own height, plus separated hair primitive count, from a multipart GLB with a named hair
mesh; `derived_calibration()` supplies the derived head-height bounds explicitly marked
`calibrated: false` until such a GLB exists.

The hard/soft split is the point. A bald patch is always wrong; a coverage shortfall is often the
right compromise. Conflating them is what produced the recorded regression: a shortfall was answered
by widening the masses, which pushed them off the skull.

`scalp_exposure` only counts hair that is **outside** the skull. A nearest-neighbour test would have
passed the failing build, because the vertices were still nearby — they had sunk below the surface.

### Stage 5 — rigging

Hair is **rigidly parented**, never smooth-skinned. `geodesic_skinning.RIGID_ROLES` excludes
`hair`, `detail`, `decal` and `panel`.

Measured on the test fixture: the geodesic distance from the neck joint to a crown vertex is 33.6
voxels against the head bone's 15.0, which at falloff power 3 leaves the **neck holding 8.1% of the
crown**. Turning the neck would shear the hair against the skull it sits on — and because
`standProud` and `scalpExposure` are bind-pose checks, no gate would ever see it.

Long hair that crosses a joint uses a short chain of bones with one mesh segment rigidly parented
per bone. Still no blended vertex weights.

## What this does not know

- **Lock parameters are derived, not measured.** Taper ratios, cross-section aspect, lock counts,
  whorl strengths. Listed in `hair_profile.UNCALIBRATED_FIELDS`, and any mass setting one without
  `uncalibrated: true` gets a warning. Precedent for why: a recovered build had eleven hair locks
  sharing a tip radius of 0.0327 to four decimal places, and nothing objected.
- **Lock thresholds are derived, not measured**, while the available reference is one merged scan.
  `calibrate_hair_locks.py` replaces them with measured bounds once a multipart GLB is supplied.
- **Dynamics is out of scope.** A single image contains no motion, so any hair simulation would be
  invention rather than reconstruction.
- **Strand-level hair is out of scope permanently**, by architecture. No textures, no alpha.
- **The `standProud` march still warns at runtime** when a vertex exhausts `maxPush`
  (`geometry.userData.standProud`), but a compiled profile now runs the same march in Python and
  `hair_geometry_gate.py` fails the build on any unresolved vertex before code is emitted.
- **A swept ring tangent to a convex skull cannot sit flush when its radius is large.** The
  compiler pushes the station centre along its own radial spoke until the whole ring clears, so an
  oversized group moves away from the skull rather than sinking through it, and the coverage gate
  flags the resulting bare scalp.

## The recorded failure, in full

It is referenced throughout the code, so here it is once, completely.

The hair side masses of the low-poly humanoid demo were widened by hand to close a measured coverage
deficit (profile mid band: reference 41.5%, ours 7.8%).

| view | before | after | delta |
| --- | --- | --- | --- |
| profile | 46.8% | 43.2% | **−3.6** |
| left-profile | 61.4% | 59.0% | −2.5 |
| orbit−35 | 30.7% | 29.6% | −1.2 |
| front | 38.7% | 38.3% | −0.5 |
| orbit+35 | 25.7% | 25.3% | −0.4 |
| rear | 49.9% | 49.8% | −0.0 |
| **mean** | **42.2%** | **40.9%** | **−1.3** |

Worse on all six. Dark coverage went *down*. Crown scalp exposure, measured on the archived captures:

| view | before | after | delta |
| --- | --- | --- | --- |
| orbit+35 | 54.0% | 68.9% | **+14.9** |
| profile | 48.8% | 55.1% | +6.3 |
| front | 53.3% | 57.6% | +4.3 |
| orbit−35 | 43.3% | 44.3% | +1.0 |

The cause: `sectionedLoft` has a straight root-to-tip spine while the skull is convex, so thickening
a section moved the surface sideways rather than outward. The mass slid off the skull, the skull
became proud of the hair, and the render grew a bare strip. The invariant it broke was already
written in the file it broke in:

> EVERY piece must stand proud of the skull at its own height. Where the skull is proud of the hair,
> the head renders bald there.

Every gate in this subsystem exists to make that sentence arithmetic.
