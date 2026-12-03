# Agent Note: Ship the WorkBuddy provider on by default in the Web composition

Status: implemented

English | [中文](2026-12-02-ship-the-workbuddy-provider-on-by-default-in-the-web-composition.zh.md)

## Problem

The requester uses WorkBuddy models daily and asked for the vendored plugin to be on by default. The plugin is an unofficial integration that uses the WorkBuddy desktop sign-in and private endpoints, with account-ban and interface-change risk, and its host code starts background work whenever it is mounted. Loading it for every Web and Desktop profile is hard to reverse: profiles, plugin-page expectations, documentation and composition tests would all assume it, and users would treat the WorkBuddy provider as part of the product.

## Decision

The shipped Web application bundle depends on the vendored WorkBuddy plugin and inserts its row with no configuration override. Existing and new Web profiles, including Desktop which runs the same composition, load it after updating. Its visible entry is the Settings WorkBuddy section; the Plugins page does not render rows of built-in profile bundles, so the composition row is switched through plugin management. Chargeable and privileged features keep their upstream defaults off, and the risk, privacy and disclaimer documents stay in the tree. Headless, SDK, SDK-minimal and ACP profiles do not select it by default.

## Alternatives considered

- **Ship it as an optional bundle that is off by default.** This is the safest default for an unofficial integration, but the requester explicitly chose default-on so that existing profiles need no action, and the plugin would then sit outside the default composition test, where a broken row stays invisible.
- **Insert the row disabled by default.** This keeps the code shipped but requires the user to find the row and enable it, which is the same friction as installing the external bundle and does not satisfy the request.
- **List it as its own bundle in the Web profile template.** This gives it a separate card, but a template change reaches only newly created profiles; existing profiles would need a migration, while the Web application bundle's row reaches them immediately.
- **Put it behind a product feature flag.** This adds a second defaulting rule and a configuration surface the request did not ask for, and leaves the shipped default ambiguous.

## Consequences

Every Web and Desktop profile loads the plugin and its startup path, and the provider, settings page and plugin management row become part of the shipped product. No models appear until the local user signs in to WorkBuddy, and chargeable or privileged capabilities stay off until enabled. The fork accepts the unofficial-interface and account risk with the upstream notices visible; turning the integration off is one plugin-management switch. The composition and sync tests must keep proving the row, and headless, SDK, SDK-minimal and ACP profiles stay opt-in.
