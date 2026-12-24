# Multi-view Reference Set and Matching-View Review

A character or complex prop is reconstructed from an **approved turnaround reference set**, not
from whichever single view happened to be supplied. Establish and approve that set before spec
authoring, then compare each review branch against its matching approved view.

`reference-set.json` is the intake artifact (`grimoire/readiness/standard_character_pipeline.md`).
`forge/stage1_intake/reference_set.py` creates, approves and validates it;
`forge/stage4_review/matching_view_review.py` enforces matched comparison per branch and packages
the sheets `forge/stage4_review/append_review.py` consumes.

## Views and required coverage

Canonical roles and default camera geometry:

| Role | Camera role | Default azimuth | Default scale |
| --- | --- | --- | --- |
| `front` | `full-body` | 0° | `full-body` |
| `three-quarter-right` | `full-body` | 35° | `full-body` |
| `three-quarter-left` | `full-body` | -35° | `full-body` |
| `profile` (alias `side`) | `full-body` | 90° | `full-body` |
| `rear-three-quarter` | `full-body` | 135° | `full-body` |
| `rear` (alias `back`) | `full-body` | 180° | `full-body` |
| `head-front` (alias `head-hero`) | `head` | 0° | `head` |
| `head-three-quarter` | `head` | 35° | `head` |
| `head-side` (alias `head-profile`) | `head` | 90° | `head` |

Custom detail roles (for example `hand-left` or `accessory-detail`) default to camera role
`detail`; supply `--camera-role`, `--azimuth`, `--pose` and `--scale` explicitly when the detail
camera is known. The six full-body roles and head controls match the required character capture
batch in `grimoire/readiness/standard_character_pipeline.md`.

Required roles per subject:

| Subject | Required approved views | Recommended turnaround |
| --- | --- | --- |
| `character` | `front`, `profile`, `rear` | all six full-body views + `head-front`, `head-three-quarter`, `head-side` |
| `complex-prop` | `front`, `profile`, `rear` | the six full-body views |
| `prop` | `front` | add `profile` and `rear` when the object has non-trivial depth |

For a character or complex prop, obtain front/side/back views before reconstruction. The user may
supply them, or `threejs-image-generator` may generate a turnaround sheet (see that skill). **A
generated view is inferred, not observed**: record `--source generated --confidence <0..1>`.
Missing required views must be declared explicitly with `missing --confidence`; a required view
that is neither approved nor declared missing fails validation.

## Commands

Run from the workspace; write artifacts into the workspace, never into the read-only skill
directory.

```bash
# 1. Start a set for the subject.
python3 <base>/forge/stage1_intake/reference_set.py init reference-set.json --subject character

# 2. Admit each view. The script runs reference admission (resolution, isolable subject,
#    duplicate pHash) and records the file hash, dimensions, camera metadata and provenance.
python3 <base>/forge/stage1_intake/reference_set.py add reference-set.json \
  --role front --path refs/front.png
python3 <base>/forge/stage1_intake/reference_set.py add reference-set.json \
  --role profile --path refs/profile.png
python3 <base>/forge/stage1_intake/reference_set.py add reference-set.json \
  --role rear --path refs/rear.png --source generated --confidence 0.65
python3 <base>/forge/stage1_intake/reference_set.py add reference-set.json \
  --role head-front --path refs/head-front.png \
  --hidden-region "back-of-head=0.35"

# 3. Show the views to the user and record their explicit confirmation.
python3 <base>/forge/stage1_intake/reference_set.py approve reference-set.json \
  --role front --approved-by "<user>" --user-confirmed
python3 <base>/forge/stage1_intake/reference_set.py approve reference-set.json \
  --all --approved-by "<user>" --user-confirmed

# 4. Declare any required view that truly cannot be obtained (inferred, with its confidence).
python3 <base>/forge/stage1_intake/reference_set.py missing reference-set.json \
  --role rear --confidence 0.0 --note "no rear reference supplied"

# 5. Validate; --subject accepts character | complex-prop | prop | animated-character | generic.
python3 <base>/forge/stage1_intake/reference_set.py validate reference-set.json \
  --subject character --json
```

`add` replaces a view of the same role and resets it to `pending`: re-approve after any change.
`approve` refuses to write unless `--user-confirmed` and `--approved-by` are present. Never approve
a generated or inferred view on the user's behalf; show the images and wait for the user's reply.
A generated view without `--confidence` is refused. `--hidden-region REGION=CONFIDENCE` records an
inferred hidden region with its own confidence and `inferred: true`.

Every view stores `path`, `sha256`, `width`, `height`, `cameraRole`, `azimuthDegrees`, `pose`,
`scale`, `source`, `inferred`, `confidence`, `hiddenRegions`, `status`, `approval` and admission
provenance. Validation fails when an approved image changed after admission, a view is pending, a
required view is undeclared missing, or approval lacks the user-confirmation record.

## Evidence modes

The validator derives `evidenceMode`:

- `multi-view-measurement`: every required view is approved and the set has at least **two
  approved observed (non-inferred) views**. Only here may a review be described as measurement
  evidence against observed views.
- `plausibility-check`: fewer than two approved observed views, a required view declared missing,
  or the required views not all approved. The run may still proceed honestly, but its comparison
  is labelled a plausibility check and **must not be reported as measurement evidence**.

Inferred and generated views remain labeled in the report with their confidence values. They
supplement comparison targets but never upgrade a run to measurement evidence by themselves.
Hidden regions likewise stay `inferred: true` with per-region confidence.

## Matching-view review per branch

`forge/stage4_review/matching_view_review.py` compares each branch against the approved reference
view at the same view role, camera, pose and scale, and packages one side-by-side sheet per pair.
Write `matching-views.json` in the workspace:

```json
{
  "branches": [
    {
      "branch": "body",
      "pairs": [
        {
          "referenceView": "front",
          "render": "renders/front.png",
          "cameraRole": "full-body",
          "azimuthDegrees": 0.0,
          "pose": "neutral",
          "scale": "full-body"
        },
        {
          "referenceView": "profile",
          "render": "renders/profile.png",
          "cameraRole": "full-body",
          "azimuthDegrees": 90.0,
          "pose": "neutral",
          "scale": "full-body"
        }
      ]
    },
    {
      "branch": "head",
      "pairs": [
        {
          "referenceView": "head-front",
          "render": "renders/head-front.png",
          "capture": {
            "cameraRole": "head",
            "azimuthDegrees": 0.0,
            "pose": "neutral",
            "scale": "head"
          }
        }
      ]
    }
  ],
  "unexposedView": {
    "render": "renders/unexposed-270.png",
    "cameraRole": "full-body",
    "azimuthDegrees": 270.0,
    "pose": "neutral",
    "scale": "full-body"
  }
}
```

Capture metadata may sit on the pair (`cameraRole`, `azimuthDegrees`, `pose`, `scale`) or inside a
`capture` object. All four fields are required for every pair: the render must declare the same
camera role, azimuth (within `--azimuth-tolerance`, default 5°), pose and scale as the approved
reference view, and the paired images must have identical pixel dimensions (recapture the render at
the reference dimensions).

Allowed reference roles by branch:

| Branch (aliases) | Allowed approved reference roles |
| --- | --- |
| `body` (`anatomy`, `proportion`, `figure`) | the six full-body roles |
| `head` (`face`, `head-detail`) | `head-front`, `head-three-quarter`, `head-side`, `front`, `profile` |
| `hair` | the six full-body roles and the three head roles |
| `outfit` (`clothing`, `garments`, `costume`) | the six full-body roles |
| `accessory` (`accessories`) | any approved view role |

For a character, the manifest must include matched `body` and `head` branches; add `hair`,
`outfit` and `accessory` branches for every other present component. A character or complex prop
also requires an `unexposedView` (or `unexposedViews`) check render from an angle not represented
by an approved reference view; the review fails if that angle duplicates an approved view. This
keeps one check on a surface the reference set does not show.

Run:

```bash
python3 <base>/forge/stage4_review/matching_view_review.py \
  --reference-set reference-set.json --manifest matching-views.json \
  --out-dir matching-views --out matching-view-review.json --json
```

The script does not score visuals. It verifies approvals, file hashes, metadata and dimensions,
writes `comparison-<branch>-<view>.png` per pair, and reports `passed`, `evidenceMode`,
per-branch inferred flags and the unexposed-view verdict. `stage4_review/append_review.py`
requires `--matching-view-review-json` for a visual `continue`, rejects failed or stale reports
(reference-set JSON changed, the reference set no longer validates because a view image changed or
went missing, or a reviewed render no longer matches its recorded hash), and records
`verificationLevel` (`matching-view-measurement` or `plausibility-check`) on the review entry.
Pass completion and generation gates use the same matching-view requirement.

## Limits

- The scripts enforce that an approved file exists, matches its hash, carries matching declared
  camera/pose/scale metadata and is paired at identical dimensions. They cannot prove the render
  actually used that camera, pose or scale; agent vision still reviews the sheets.
- Approval is a human gate. `--user-confirmed` records that the user was shown and accepted the
  view; it is not a quality score.
- A single-view or incomplete set is never measurement evidence. State which required views or
  branches are missing or inferred, with confidence, in the review report.
- Generated turnarounds and external assets keep their provenance records (license metadata optional); do not
  describe an inferred view as an observed photograph.
