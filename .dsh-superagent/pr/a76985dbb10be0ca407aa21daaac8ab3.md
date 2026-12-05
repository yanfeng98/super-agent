## Summary

Audit of the bundled `@deepseek-ai/dsh-skill-img2threejs` integration. Five documentation/runtime mismatches are fixed; the packaged pipeline, plugin registration, profile list and GLB route were verified working and are unchanged.

### Smallest view

- `docs/INSTALL.md` no longer tells a reader to `npx --yes img2threejs install` and link the skill into `~/.claude/skills`; it documents the bundled build (nothing to install, plugin/user-side GLB dependency steps kept, `#3-add-a-plugin-only-if-you-need-one` anchor preserved).
- `SKILL.md`, `grimoire/scripts.md`, `docs/GLB_ANIMATED_CHARACTER_PROMPT.md` and `docs/STAGE_R_TEST_PLAN.md` no longer tell an agent to run the gitignored `runtime/scripts/*.mjs` exporters; the host's browser tooling produces the same mesh JSON, and the cheatsheet documents the accepted shape.
- The leftover hosted-Space mesh-generation entry (`integrations/mesh3d`) is gone; reference meshes come from a local tool, matching the removed hosted image-to-GLB provider. `scripts/character_audit.sh` is marked not packaged.
- `state.py init --profile X` now names a broken `plugins.json`/`domain.json` instead of argparse's bare `invalid choice`; `run_vision_adapter.py` names the user-side `integrations/vision` boundary instead of a command the snapshot cannot run.
- `docs/specs/dsh-img2threejs/spec.md` is rewritten to the shipped scope (packaged character plugin and GLB route, removed hosted image-to-GLB provider) with a Chinese counterpart and pairing record; the package README pair records the adaptations and raises the collected floor from 1445 to 1447.

## Evidence

**Not applicable:** no UI change. The change is bundled skill text, Python helper diagnostics and tests; there is no application screen or visual state to compare.

Commands actually run:

```text
# From packages/skill/skill-img2threejs/assets/dsh-img2threejs
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s forge/tests
→ 1447 collected, Ran 1410 tests, OK (skipped=63), exit 0

# From plugin-home/plugins/character
IMG2_HARNESS_DIR=<base>/plugin-home/harness PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests
→ Ran 235 tests, OK (skipped=5)

pnpm exec vitest run packages/skill/skill-img2threejs/tests/skill-img2threejs.spec.ts packages/bundle/web-app/tests/bundled-skills.spec.ts
→ 2 files, 13 tests passed

pnpm run verify-md-wrap            → 3173 files, no hard-wrapped prose
pnpm run verify-md-links           → 3098 files, all relative links/fragments resolve
pnpm run verify-translation-pairing docs/specs/dsh-img2threejs/spec.md  → consistent
pnpm run verify-translation-pairing packages/skill/skill-img2threejs/README.md → consistent
git diff --check                   → clean
```

Manual checks: `state.py init --help` lists `{generic,animated-character,character}`; `animated-character` init puts the nine rig steps on the checklist; a corrupt `plugins.json` reports `unknown profile ...; the domain registry could not be read: cannot read the plugin registry at ... Expecting property name ...`; the packaged `probe_glb` → shared `render-profile.v2` → six-pass comparison test passes on a local GLB; `setup_env.sh` still refuses a skill-local venv.

Pre-existing, untouched failures seen in the corpus-wide doc gates: translation pairing reports two unpaired specs (`native-workbuddy-plugin`, `session-bulk-delete`); repository-references and concrete-terms fail on existing `logs/` and `evidence/` files. `pnpm run test:docs` passes 18 gates including package README summaries/model-experience/limitations and markdown wrap/links.

## Merge Danger

**Door:** two-way — merge the local branch normally; no remote push. No schema, session-format, config, tool, route or persistence change. The only executable changes are a CLI diagnostic in `forge/state.py` and the wrapper error path in `run_vision_adapter.py`.

**Blast Radius:**

- Only the bundled `dsh-img2threejs` skill assets, its README pair and the `docs/specs/dsh-img2threejs` spec pair change; no harness package behavior, GUI, settings key or wire format.
- The packaged pipeline behavior is unchanged: profiles, plugin registration/priority, gates, read-only skill tree and GLB route all pass their existing tests. A generic or animated-character run behaves as before.
- Residual: a *missing* `plugin-home/plugins.json` still silently removes `animated-character` from the profile list; the packaged tests catch it before a release, but a runtime warning would need an expected-domains manifest. Recommendation recorded, not implemented.

### AI Usage

The implementation, tests, documentation and checks were produced by the Superagent worker in this ticket. Upstream repository bytes remain at the recorded snapshot commits; every adaptation is enumerated in the package README pair.
