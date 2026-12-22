# Use the Web UI

English | [中文](index.zh.md)

Start the Web UI through the [root README](../../../README.md#run); the command prints its URL. This guide begins after that server is running. The `dsh` process uses its invoking directory as the default filesystem location, but a fresh Web UI has no selected workspace until you add one.

## Configure a model

Open **Settings → Models**, enter a [DeepSeek API key](https://platform.deepseek.com/), and save it. The model route becomes usable immediately without restarting the server.

The [model configuration guide](./providers.md) covers other providers and custom OpenAI-compatible endpoints.

## Choose a workspace

Click **Choose workspace**, add the project directory where you started `dsh`, and select it. The session composer remains unavailable until a workspace is selected.

## Run a task

Start a session and send:

> Summarize this repository and identify its main packages.

The agent can read and edit workspace files, run commands, delegate work, and maintain a plan. The Web UI asks before operations that require approval under the active permission policy.

## Recall previous input

The composer keeps the newest 100 accepted inputs for the current workspace folder. With an empty composer, `↑` recalls the newest one; `↑` and `↓` walk older and newer entries, and `↓` past the newest clears the composer. A trigger menu, IME composition, a non-empty draft, or attachments keep their normal arrow behavior, and editing a recalled entry ends history navigation. This history is stored in the current browser and keyed by the workspace's exact path, so another browser, or a renamed or moved folder, starts without it.

## Continue

- [Use the built-in engineering skills](./engineering-skills.md)
- [Plan and build a game with Game Studio](./game-studio.md)
- [Port code to Rust with rust-anything](./rust-anything.md)
- [Make the slow part fast with fast-anything](./fast-anything.md)
- [Configure models](./providers.md)
- [Import DeepSeek chats](./deepseek-chat-import.md)
- [Use computer use](./computer-use.md)
- [Keep working after an answer with persistent mode](./persistent-mode.md)
- [Send messages between Sessions](../session-control.md)
- [Choose a delegation category](../../subsystems/subagent.md)
- [Configure fallback chains](./providers.md)
- [Use cross-session memory](../../subsystems/memory.md)
- [Ultrawork mode](../../subsystems/ultrawork-mode.md)
- [Hash-anchored editing and tool-call reliability](../../upgrade-guide/v0.3.0-rc.2/hashline-edit-default/guide.md)
- [Use the integrated oh-my-openagent capabilities](./integrated-capabilities.md)
- [Use the Python SDK](./python-sdk.md)
- [Publish the Web UI behind a reverse proxy](./public-deployments.md)
- [Uninstall DSH Desktop](./desktop-uninstall-cleanup.md)
- [Use other CLI modes](../../../apps/cli/README.md)
- [Develop a plugin](../develop/basic/index.md)
