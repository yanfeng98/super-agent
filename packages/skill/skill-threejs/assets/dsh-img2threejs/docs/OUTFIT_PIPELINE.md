# Outfit check chain

How img2threejs represents garments as code-only panels, what the build-time chain measures, and what
it deliberately does not know.

## Why a check chain instead of a cloth solver

The character spec had `outfit-and-palette` as a visual review target and a single-sided-material
error for open garment boundaries, but no pattern, seam, clearance, penetration or pose checks.
Clothes were primitive shells: a tube that intersected the body or floated off it survived until
someone looked at a render, and a pose change could push a sleeve through the torso with no gate
objecting.

Phase 1 is pure code: panels are `tapered-sweep` shells fitted to the body's own triangle mesh, and
the five checks are geometry arithmetic on the exact vertices the factory emits. `outfitProfile.solver`
is fixed to `"none"`; a local cloth solver is a separate, explicitly-labelled adapter decision and is
never bundled here.

## The body is measured, not approximated twice

`_shared/body_surface.py` builds a closed triangle surface from the spec's `parametric-humanoid`
mesh (or a `ringStack` component loft). Signed distance is `+` outside and `-` inside: ray parity
gives the sign and the nearest point on a triangle gives the magnitude. Garment vertices inherit
4-influence skin weights from their nearest body vertex, so pose samples rotate body and garment
with the same rig.

## The profile

`outfitProfile` is the editable parameter layer:

| field | meaning |
| --- | --- |
| `bodyComponentId` | component whose mesh/ring stack is the fitted surface |
| `solver` | `"none"` in phase 1; any other value is a hard error |
| `clearance` | `minGap`, `maxGap`, `tolerance`, `maxPush`, `layerMinGap` |
| `panels[]` | id, kind (`bodice`, `sleeve`, `collar`, `skirt`, `trouser`, `rigid-prop`), `movement` (`cross-joint-fitted` or `rigid-prop`), `layer`, `material`, `seamAllowance`, `ease`, `gather`, `pleats`, `meshBudget`, `baseCoverage`, and either `band` or explicit `stations` |
| `seams[]` | `panelA`/`panelB`, `edgeA`/`edgeB` station indices, `allowance`, `maxLengthRatio`, `maxGap`, `gather` |
| `poseSamples[]` | named bone rotations `{bone, axis, degrees}` applied to body and garment |

A `band` samples the body's envelope along a named region axis (`torso`, `arm-l/r`, `leg-l/r`) by
interpolating the body's own cross-section clusters, then adds `ease`, `gather` and `pleats`.
`band.start`/`end` are fractions of that region's chain: a sleeve on the upper arm uses
`arm-l` with `start: 0.0, end: 0.48`, since the full axis runs shoulder to fingertips.

## The compiler and the clearance march

`stage2_spec/compile_outfit_profile.py` emits one named `tapered-sweep` component per panel with
`capEnds: false` (a garment hem or collar is open, not a solid plug across the body), `side:
DoubleSide` and `garment.boundaries` so the open-boundary material rule holds. Every emitted vertex is
marched outward along its radial spoke (switching to the signed-distance gradient where a spoke
cannot clear a concavity such as an armpit) until it reaches `clearance.minGap`, capped by
`maxPush`. The ring then expands by the largest radial displacement any of its vertices needed, so
the refit cannot pull a cleared vertex back inside a bounding box dominated by other angles. The
compiler checks the exact refitted stations before declaring success.
It also writes 4-influence `geometryDescriptor.skinBinding` into every panel: fitted panels inherit
weights from their nearest body vertex, rigid props bind to one dominant bone, and factory emission
attaches those exact weights before binding the panel as a `SkinnedMesh`. That keeps pose checks and
runtime deformation on the same skinning data.

Inline compilation is available at spec authoring with
`new_sculpt_spec.py --character --parametric-template --outfit-profile PROFILE.json`.

## The five checks

| check | what it measures |
| --- | --- |
| `pattern` | compiled component exists, at least two stations, finite vertices, triangle count within `meshBudget`, positive seam allowance, compiled gate marker |
| `seam` | paired edge rings exist, sew length ratio within `maxLengthRatio * (1 + gather)`, minimum ring-to-ring gap within `maxGap`, positive allowance, no isolated panels |
| `gap` | every emitted vertex's signed distance to the body is within `[minGap - tolerance, maxGap + tolerance]` (fitted panels) or `>= -tolerance` (rigid props) |
| `penetration` | `self_intersection.analyze_meshes` on the panel meshes, plus outer-layer vertices against the closed volume of every inner layer at `>= layerMinGap` |
| `pose` | for each `poseSamples[]`, linear-blend skinning of fitted panels and single-bone rigid transforms for `rigid-prop`, applied to both body and garment, then the same gap check on the posed vertices |

`outfit_check_chain.py` records `verdict`, `hardFailures`, `softWarnings`, per-check metrics and
`unmeasured`. `validate_sculpt_spec.py` refuses a compiled spec whose `outfitBuildGate` is missing or
failed; `orchestrate_passes.py` requires the gate report as visual-pass evidence.

## What this does not know

- **No armhole or dart geometry.** A simple elliptical sleeve tube starting inside the torso cannot
  clear the armpit; the gate fails rather than silently inflating the shoulder ring. Start a fitted
  sleeve band outside the torso or author explicit stations for a shaped cap.
- **No drape, gravity or cloth solve.** Pose checks are rigid-skin kinematic samples; they catch
  a sleeve pulling through the body when an arm lowers, not how fabric folds under motion.
- **No texture or pattern print.** As everywhere in this skill, surface finish is code-only.
- **No solver adapter.** When pure-code panels cannot reach a drape target, evaluate a local cloth
  solver separately with its own license and offline-deployment review; do not set `solver` to a
  value this phase does not implement.
