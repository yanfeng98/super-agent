# Evidence — awesome-gamedev-agent-skills

Captured 2026-12-13 from a shallow clone of
<https://github.com/gamedev-skills/awesome-gamedev-agent-skills> at
`38c4a0267b7fc7e454a53186992ba30d209f04ac` (main, 2026-12-07), plus a locally
downloaded Godot 4.7.2 headless binary. Nothing here comes from the author's
machine or CI artefacts.

| File | What was run |
|---|---|
| `validate.txt` | `python3 scripts/validate-skills.py` on the clean clone; exit 0, 80 skill files, no errors or warnings |
| `eval-check.txt` | `python3 scripts/run-trigger-evals.py --check`; 366 evals, 79 skills, exit 0 |
| `eval-structure.txt` | Raw `evals/triggers.json` counts and the 80 description entries (29,866 chars, the number `evals/RESULTS.md` reports) |
| `tests.txt` | Full `python3 -m unittest discover -s tests` with `GODOT_BIN=/tmp/godot/Godot_v4.7.2-stable_linux.x86_64`; 337 tests, 9 skipped (all .NET/C#) |
| `godot.txt` | The downloaded Godot binary version and the 10 `tests.test_godot_examples` tests that execute published GDScript examples |
| `site.txt` | `python3 scripts/generate-site.py` and `scripts/check-site.py`; 100 pages, 0 broken internal links |
| `plugin-validate.txt` | `claude plugin validate .`; repository passes, with README install-line advice only |
| `releases.txt` | GitHub Releases API responses for every version baseline in `docs/VERSION-SUPPORT.md` |
| `github.txt` | Repository metadata, releases and open PRs at capture time |
| `latest-releases.txt` | Godot 4.8-stable and npm Phaser 4.3.0 / three 0.187.0 queries taken on 2026-12-13, for the version-drift section |
| `install-layout.txt` | `npx skills add ... --copy` layout: 80 flat skill folders under `.agents/skills/`, no source `skills/` tree |
| `validator-mutations.txt` | Validator mutation matrix: structural errors fail, writing-rule warnings and unlinked references pass |

The Godot download and the browser/Node runs are local reproductions, not the
author's claimed results. Unity, Unreal, Roblox Studio and the .NET SDK were not
available here, so the README's "10 of 12 engines" claim remains partially
unverified (see the analysis's unverified section).
