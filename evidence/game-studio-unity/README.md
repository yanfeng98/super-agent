# Unity combat verification

Target Unity 6.3 LTS editor 6000.3.26f1 (de8167e7440c). [Official release](https://unity.com/releases/editor/whats-new/6000.3.26f1)

| Check | Observed result |
| --- | --- |
| C# syntax | All three example source files parsed without errors with Tree-sitter C# 0.24.0. This covers C# syntax only. |
| Portable command | Tests ran the batch command against an executable fixture and checked the project directory, argument handling, exit status, and exact verification marker. An editor exit without a marker failed the check. |
| Superagent merge gate | The native handoff rehearsal ran the packaged wrapper in an isolated Ticket worktree. The editor fixture exited successfully without the marker and the reviewed merge was refused. After check handback, a new commit with the complete marker passed the named check and merged after review. The fixture exercised the merge gate. |
| Unity Editor | Unverified. From the packaged project root, `node verify.mjs` exited 1 with `spawnSync Unity ENOENT`. Unity Editor was not located on the WSL PATH or at the checked Windows install paths. |
| Animation, baked mesh and Game view | Unverified in Unity. The C# batch method and the Game view preview need a compatible licensed Unity Editor. |

Copy the package's `assets/game-studio-engine/examples/unity-combat` into a writable game directory. Run `node verify.mjs` from the copy using a licensed editor on PATH or set `UNITY_EDITOR`. Record the actual editor version with the marker `GAME_STUDIO_UNITY_OK unity=<version> bones=2 attacks=2 hits=2`. The preview's Space and Attack controls, motion and target flash require a separate visual run.
