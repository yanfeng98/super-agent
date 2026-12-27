---
description: "Settings page for enabling and configuring DSH's integrated capabilities from the Web client."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-integrated-capabilities

English | [中文](README.zh.md)

## Summary

This browser plugin registers the **Integrated capabilities** page in Settings. It turns on cross-session memory by enabling the four memory Loader entries, turns on parallel workflow by selecting the Workflow orchestration bundle, and configures Team mode's new-session default plus named team definitions through the `agent-team` settings namespace. All writes go through the existing `pluginManager` and `settings` Remote services; no profile or JSONC file editing is needed.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the package through the `dsh-web-app` bundle. The page appears in Settings as a section; opening it reads live plugin, bundle, and Team settings state from the Host, and every write triggers a fresh read. A definition name must match the Team service's rule, a member's category and prompt cannot be blank, and a member's provider and model must be set together.

Team definitions saved here are user-scoped. On a name clash, priority is project file (`<project>/.dsh/teams/<name>/config.json`) > settings definition > user file (`$DSH_HOME/teams/<name>/config.json`).

<a id="model-experience"></a>
## Model Experience

None, as the package is a browser-side UI plugin layer that registers nothing model-facing.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work
<a id="known-limitations-and-deferred-work"></a>

- Enabling or disabling memory and workflow changes profile-level composition; a running Host applies it immediately when HMR is active and otherwise on the next start.
- Team mode's per-session toggle remains in the model and reasoning menu; the settings switch controls the default for future sessions.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
