## Summary

Generated and imported meshes now carry an explicit `generativeAssist` marker and a source/license record instead of being treated as silent procedure. A shared `asset-provenance` validator binds the file hash to `meshSource` (`procedural` or `generative`), role (`measurement-reference` or `delivered-asset`), method, provider/model, task id, source images and license terms.

`probe_glb.py` accepts a record file or source flags, rejects invalid or hash-mismatched records, emits `provenanceStatus`, `meshSource`, `generativeAssist`, `provenanceRole` and the normalized record, and warns when a GLB has no record. `new_sculpt_spec.py --glb-probe` records an admitted GLB as a `generativeAssist` measurement reference while keeping the delivered spec `meshSource: procedural`; the validator requires full source/license provenance and role `delivered-asset` for any directly delivered generated mesh, and rejects that role on a procedural claim. Generated factories expose `root.userData.meshSource` and `root.userData.generativeAssist`. `render_bridge.py init --reference-provenance` requires a `measurement-reference` record for a GLB reference and validation rechecks it.

The game skills record the same contract: the Tripo helper writes a source/license `.provenance.json` sidecar for downloads and has a `record` subcommand (with role and license flags, preserving old checkpoints), while the Three.js generator, image generator, game director, QA, Game Studio review/content and implementation-kit asset manifest docs require source/license records, keep generated meshes as measurement references by default, and forbid presenting generated meshes as procedural. No runtime dependency, session format or wire protocol changed.

### Smallest view

```text
packages/skill/skill-threejs/assets/dsh-img2threejs/forge/_shared/asset_provenance.py
packages/skill/skill-threejs/assets/dsh-img2threejs/forge/stage1_intake/probe_glb.py
packages/skill/skill-threejs/assets/dsh-img2threejs/forge/stage2_spec/{new_sculpt_spec,validate_sculpt_spec}.py
packages/skill/skill-threejs/assets/dsh-img2threejs/forge/stage3_build/generate_threejs_factory.py
packages/skill/skill-threejs/assets/dsh-img2threejs/forge/stage4_review/render_bridge.py
packages/skill/skill-threejs/assets/dsh-img2threejs/forge/tests/{test_asset_provenance,test_glb_reference,test_packaged_glb_route}.py
packages/skill/skill-threejs/assets/dsh-img2threejs/{SKILL.md,docs/,grimoire/,forge/tests/test_suite_integrity.py}
packages/skill/skill-game-studio/assets/threejs-craft/skills/threejs-3d-generator/scripts/threejs_3d_asset.py
packages/skill/skill-game-studio/assets/{game-studio-content,game-studio-review}/SKILL.md
packages/skill/skill-game-studio/assets/implementation-kit/.../{asset-manifest.json,provenance.md}
packages/skill/skill-game-studio/tests/threejs-source-record.spec.ts
```

## Evidence

**Not applicable:** no UI change; there is no rendered surface to compare before/after.

- Python suite from `packages/skill/skill-threejs/assets/dsh-img2threejs`: `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s forge/tests` — `Ran 1451 tests in 54.698s`, `OK (skipped=63)`; discovery collects 1488 tests with no failed imports. New tests cover generative-assist measurement references, provenance flags/file, license/source requirements, hash mismatch rejection, spec/factory markers, delivered-asset role rejection, and `render_bridge` provenance enforcement.
- `./node_modules/.bin/vitest run packages/skill/skill-game-studio/tests/threejs-source-record.spec.ts packages/skill/skill-game-studio/tests/threejs-craft.spec.ts packages/skill/skill-game-studio/tests/corrections.spec.ts packages/skill/skill-game-studio/tests/implementation-kit.spec.ts packages/skill/skill-game-studio/tests/skill-bodies.spec.ts` — 5 files, 30 tests passed.
- `node scripts/generate-craft-record.mjs --check` — passes after updating the adapted records and shipped file list.
- `verify-translation-pairing` for both package README pairs — consistent; `verify-doc-budgets` — 24 budgeted docs within ceiling; `git diff --check` — clean.
- Full game-studio package Vitest run: 34 files passed, 149 tests passed, 10 skipped; two environment-dependent failures (`workflow-e2e.spec.ts` beforeAll timeout under load, `role-delegation.spec.ts` delegated run ended without a terminal completion record) are outside the changed code. Targeted game-studio tests pass after rerun.

## Merge Danger

**Door:** two-way. No session format, wire protocol, tool contract or runtime dependency changed. Removing the commit restores the previous probe/spec/root-userData fields and skill instructions; generated-asset records remain ordinary local JSON files.

**Blast Radius:** The GLB route now refuses a GLB reference without a `measurement-reference` provenance record, and `validate_sculpt_spec.py` rejects `meshSource: generative` without full source/license provenance or `delivered-asset`; existing specs without `meshSource` remain valid and are treated as procedural with a warning. The Tripo helper adds optional flags and sidecar writes to downloads (old checkpoints remain accepted with defaults). Two vendored implementation-kit overrides changed, so their upstream hashes and `MODIFICATIONS.md` were updated and a re-sync must replay the same corrections.
