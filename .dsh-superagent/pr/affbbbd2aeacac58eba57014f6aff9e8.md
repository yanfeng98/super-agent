## Summary

Remove the hosted image-to-GLB plugin from the bundled `@deepseek-ai/dsh-skill-img2threejs` provider and make the GLB track start from a user-supplied or locally generated GLB.

### Smallest view

- `plugin-home/plugins/img2glb/` is deleted, and `plugin-home/plugins.json` keeps only the `character` row.
- `SKILL.md`, `docs/INSTALL.md`, `docs/PLUGINS.md`, `docs/GLB_CHARACTER_PROMPT.md` and both package READMEs now say a GLB reference comes from Blender, TripoSR, Hunyuan3D, another local image-to-3D tool, or a handmade asset; `forge/stage1_intake/probe_glb.py` admits it. No hosted service, no `img2 add`, no `gradio_client`/`huggingface_hub`.
- The request's preserved surface stays: `plugin-home/harness/img2_core/` (including its upstream `state.py`), the character plugin, `integrations/glb_character_pipeline/`, `probe_glb`, `render-profile.v2` validation and the six-pass `compare_region_passes` comparison, with their tests.
- `forge/tests/test_packaged_img2glb.py` (4 cases) is deleted; the collected floor drops from 1449 to 1445. The package suite reports `Ran 1408 tests`, `OK (skipped=63)`.
- The removal reason and restoration commit `6f7b62a26ca7025a373f1579876ce8e8fff5bb00` (tag `v0.1.1`) are recorded in the README dev note and a new Agent Note; the two partially superseded notes are cross-linked and their still-current facts updated.

## Evidence

**Not applicable:** no UI change. This is bundled skill text, Python helper assets, tests and Agent Notes; there is no application screen or visual state to compare.

Commands actually run:

```text
# From packages/skill/skill-img2threejs/assets/dsh-img2threejs
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s forge/tests
→ Ran 1408 tests, OK (skipped=63); test_suite_integrity accepts floor 1445

pnpm exec vitest run packages/skill/skill-img2threejs/tests/skill-img2threejs.spec.ts
→ 10 passed

pnpm exec tsx scripts/verify-agent-note-format.ts        → 525 notes conform
pnpm exec tsx scripts/verify-agent-note-classification.ts → 525 notes consistent
pnpm exec tsx scripts/verify-doc-refs.ts                 → 5996 references resolve
pnpm run verify-package-readme-summaries                 → 488 README summaries within 100 words
pnpm run verify-package-readme-limitations               → 431 READMEs conform
pnpm run verify-md-wrap                                  → 3172 files clean
pnpm run verify-translation-pairing <4 changed pairs>    → consistent
git diff --check                                         → clean
```

Functional evidence:
- The packaged registry resolves one domain (`animated-character`); the removed `image → glb` capability row no longer exists.
- The spec test asserts the router carries `### Producing or obtaining a GLB` and no `img2glb` text, and that `plugin-home/plugins/img2glb` is absent.
- The end-to-end GLB test still covers `probe_glb` → shared `render-profile.v2` → six-pass `compare_region_passes`.

Pre-existing, unrelated gate failures remain in untouched files on this branch: corpus pairing flags `docs/specs/dsh-img2threejs/spec.md`, `docs/specs/native-workbuddy-plugin/spec.md` and `docs/specs/session-bulk-delete/spec.md`; `verify-concrete-terms` flags `evidence/attention-delivery-evidence.md`; `verify-repository-references` flags logs/evidence commit-hash references.

## Merge Danger

**Door:** two-way — merge the local branch normally; no remote push. The change is confined to the skill package assets, its tests and Agent Notes, with no public TypeScript API, session event, settings key or wire format change.

**Blast Radius:**

- Only the bundled `dsh-img2threejs` skill changes: the asset tree loses the plugin snapshot (~64 KB) and its four-case packaged test, and the skill no longer generates a GLB from an image.
- A run that needs image → GLB must obtain the GLB locally first; the GLB-reference build → polish → animation route, character rigging and all gates are unchanged.
- Re-adding the provider is a documented copy from the recorded upstream commit, not a configuration flip.

### AI Usage

The implementation, tests, documentation and checks were produced by the Superagent worker in this ticket. Upstream repository bytes are copied at the recorded commits; adaptations are enumerated in the package README.
