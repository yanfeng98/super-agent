# Unreal combat verification

Target Unreal Engine 5.8, matching the pinned Studio's engine reference. The example uses one shared two-joint CPU-skinned arm in its C++ preview and commandlet. [Unreal Engine 5.8 documentation](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-5-8-documentation?application_version=5.8)

| Check | Observed result |
| --- | --- |
| Source syntax | Seven C++ files and three Unreal Build Tool C# files parsed without errors with Tree-sitter C++ 0.23.4 and C# 0.24.0 after omitting Unreal reflection and module declaration macros for the parser. Unreal Build Tool compilation and header generation were unverified. |
| Portable check | Tests used separate executable fixtures for Unreal Build Tool and Unreal Editor. They verified Ticket-local build paths and rejected build errors, commandlet errors, missing or incompatible evidence, and an attempt to reuse evidence from a prior successful invocation. |
| Superagent merge gate | The isolated handoff rehearsal ran the packaged wrapper in the Ticket worktree. A failed build blocked an approved merge. After handback and a corrected commit, the editor fixture produced a fresh marker and the named check permitted merge after review. |
| Unreal Editor | Unverified. From the packaged project root, `node verify.mjs` exited 1 because no Unreal 5.8 installation was configured. Unreal Editor was not found on the WSL PATH or at the checked Windows installation directories. |
| Animation and viewport | Unverified in Unreal. The preview requires the matching editor and host C++ toolchain. Its procedural skin covers two joints. A production character still needs its own imported Skeletal Mesh and animation assets. |

Set `UNREAL_ENGINE_ROOT` in the Executor's operating environment and run `node verify.mjs` from a writable copy of the project. The wrapper builds the checked-out source and expects `GAME_STUDIO_UNREAL_OK unreal=5.8.<patch> joints=2 attacks=2 hits=2` from that commandlet run. Open the project in the editor separately to test the viewport and repeat the Space input.
