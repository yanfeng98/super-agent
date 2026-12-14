---
description: "Persistent-mode status chip for the Web GUI: the composer control that shows persistent mode is on and turns it off; for users and maintainers of persistent mode."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-persistent

English | [中文](README.zh.md)

## Summary

Persistent mode keeps the agent working after each answer until the called work is complete. Enter it with `/persistent` and leave it with the composer chip. While the mode is on, the chip shows a persistent status button marked with an infinity sign; a switch the host has not committed yet renders the same button as busy and disabled, and a failed exit leaves an inline error until the projection settles.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount this plugin alongside `ui-conversation` and `dsh-persistent-mode`; the chip then occupies the composer's persistent seat immediately after the plan seat whenever persistent mode is active or a switch is in flight. Turn the mode on through the `/persistent` command path and off with the chip.

### What the chip shows

While the mode is active, the seat renders the blue "Persistent" status button — an infinity mark ahead of the label — whose tooltip and accessibility name read "Persistent mode on — click to turn off (/persistent off)". Clicking it executes `/persistent off`. Otherwise the seat stays empty: a host without persistent mode, or a Session whose mode is settled off, shows nothing.

A switch that the host has not committed yet — entering or leaving — renders the same chip in a pending state: dashed business outline, `aria-busy`, and disabled, with the tooltip "Persistent mode changes from the next step". Only an arriving projection clears it; the chip holds no countdown and never assumes the new mode itself.

### Failures

Admission failures (`matched: false`, business errors, transport faults) surface as an inline error and the chip stays until the projection confirms the exit.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The chip occupies the conversation-declared `conversation.input.persistent` single seat; the node half is an empty apply (the roster row). Reads ride the generic projection pair through the standard-kit `useProjection`: the key's absence means the capability is absent, `{ active: false, pending: false }` means the settled off state, and `pending` covers both directions of an uncommitted switch — a folded host value, not client optimism. The seat's injected face carries one verb, `exitPersistentMode`, which executes `/persistent off` through `ctx.remote.commands.execute` and maps admission failures to an inline error line. An automatic continuation's Chat attribution is not this package's: `ui-chat` renders it as the standard collapsed Turn trigger under `message.trigger.persistent`.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the persistent surface is not enough. They move from the chip to the persistent-mode domain and the composer shell.

- [dsh-persistent-mode](../../persistent/persistent-mode/README.md) — owns persistent mode, the `/persistent` command, the projection, the policy and budget context, and the wait and completion actions.
- [ui-conversation](../ui-conversation/README.md) — declares the composer's `conversation.input.persistent` seat.
- [Client package map](../README.md) — adjacent browser UI packages.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through the `/persistent off` command line the chip dispatches: dsh-persistent-mode owns the model-visible policy/status/budget context and the wait and completion tools.

#### KV Cache effect

Entering or leaving persistent mode changes the `persistent:policy`, `persistent:status`, and `persistent:budget` prompt entries and therefore the request prefix; the chip itself adds no prompt content.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define the current persistent chip. They are current package constraints, not a task backlog.

- **The chip only turns the mode off** — entry uses the shared `/persistent` command source; an inactive Session shows no persistent affordance in the tool row.
- **The chip belongs to the default composer** — a pending whole-composer interaction such as plan review temporarily replaces the InputBar and its chip.
- **The run is not shown** — remaining budget, continuation count, and pause reasons stay with the host domain and `/persistent` status output; the chip reports the mode alone.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
