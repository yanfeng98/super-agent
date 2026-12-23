"""Character domain profile.

Converted to a provider in the same change as CS2, deliberately: an extension point whose only
consumer is one hardcoded in-repo domain is a rename, not an abstraction. Character stays in-repo --
it is not being extracted -- but it reaches the pipeline through the same registry a plugin uses, so
the seam has two consumers from the day it exists.
"""

from __future__ import annotations

from typing import Any, Final

DOMAIN: Final[dict[str, Any]] = {
    "id": "character",
    "referenceSubject": "character",
    "setupSteps": (
        (
            "character-contract-read",
            "Read {base}/grimoire/character/reconstruction.md and {base}/grimoire/character/likeness_maximization.md completely",
        ),
        (
            "character-landmarks",
            "python3 {base}/forge/stage1_intake/extract_landmarks.py {reference} --out anatomy.json --overlay landmarks.png",
        ),
        (
            "character-named-controls",
            "python3 {base}/forge/stage2_spec/named_controls.py init --out controls.json"
            " (set confirmed values and locks, then apply to anatomy.json with named_controls.py apply)",
        ),
        (
            "character-control-fit",
            "python3 {base}/forge/stage4_review/character_control_fit.py --controls controls.json"
            " --landmarks anatomy.json --camera reference-camera.json --front-image refs/front.png"
            " --side-image refs/profile.png --controls-out fitted-controls.json --json"
            " (a single-view fit remains a plausibility check)",
        ),
        (
            "character-parametric-template",
            "python3 {base}/forge/stage2_spec/new_sculpt_spec.py <name> --character --parametric-template"
            " --controls fitted-controls.json [--face-controls face-controls.json]"
            " (generates and embeds the continuous code-generated humanoid/face mesh and derives"
            " rig.bones from its skeleton; validate an exported template with"
            " parametric_humanoid.py validate)",
        ),
    ),
    "setupAnchorBefore": "local-spec-search",
}
