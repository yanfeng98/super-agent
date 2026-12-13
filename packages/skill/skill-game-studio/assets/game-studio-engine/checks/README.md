# Packaged engine checks

Read-only Python 3.10+ checkers vendored from `gamedev-skills/awesome-gamedev-agent-skills` at commit
`38c4a02` (Apache-2.0; the licence ships under `assets/implementation-kit/upstream/`). They use the
standard library, open no network connection, and never run an engine.

| Script | Checks | Exit codes |
|---|---|---|
| `check_godot_project.py` | broken scene, resource and script paths, autoloads, and `preload()`/`load()` targets | 0 clean, 1 findings, 2 cannot inspect |
| `check_unity_project.py` | missing `.meta` files and broken script references | 0 clean, 1 findings, 2 cannot inspect |
| `check_unity_build_size.py` | uncompressed textures, embedded glTF images and other build-size causes | 0 clean, 1 findings, 2 cannot inspect |

Run one with `python3 <script> <project> [--json] [--strict] [--max-issues N]`. The Godot checker treats
a missing `preload()` target as an error because the engine blocks that build; `load()` stays a warning.

A check that cannot run (no Python, no project) reports exit 2 or a stated skip; it is never reported as
passed.
