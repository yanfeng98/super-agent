# Agent Note: Vendor the WorkBuddy plugin as a native app plugin

Status: implemented

English | [中文](2026-12-02-vendor-the-workbuddy-plugin-as-a-native-app-plugin.zh.md)

## Problem

This fork already ships two private native plugins under apps/web/native, and the owner wants the WorkBuddy connector, a mature external bundle at v5.36.1 with about 150 source files and 160 tests, to be part of the same build. The placement decides which repository gates apply, whether the package is published, and whether an upstream release is copied or merged. Moving the plugin after the fact would change its package identity, release channel and documentation links.

## Decision

Vendor the upstream repository at v5.36.1 (commit 45a5ba2e556ebecca8ee3cf5a695e21d8809b83f) into apps/web/native/dsh-connect-workbuddy as a private workspace package named dsh-connect-workbuddy. Preserve the upstream layout, style, tests and documentation, and adapt only packaging, build and host-binding seams to this fork's current packages. The upstream repository remains the development home; this fork records the baseline commit and a delta of local adaptations and syncs by copying a newer release and replaying that delta. The vendored copy is not published from this fork.

## Alternatives considered

- **Publish it as @deepseek-ai/dsh-workbuddy under packages/connector.** This would make it a first-party published artifact with a marketplace entry, but it would force the vendored tree through the packages pipeline: per-file 100 percent coverage, exported-JSDoc, error-type, cast and style gates over about 150 third-party files, and every upstream sync would become a merge instead of a copy. It would also imply DeepSeek ownership and support for an unofficial WorkBuddy integration.
- **Keep it external and only add it to the official catalog.** This is the smallest change, but it does not satisfy the shipped-by-default request: each profile would still install the npm package, and the fork's build, type and composition gates would never see the code.
- **Rewrite the plugin inside the repository.** A faithful rewrite of a mature 160-test implementation would discard upstream fixes and duplicate the maintenance the owner already performs, which the request did not ask for.

## Consequences

The plugin ships with this fork's Web and Desktop builds by default, under its upstream package name, author and license, without becoming an npm release of this fork. Being under apps/web/native, it keeps the same linter and coverage exemption as dsh-im and dsh-superagent, so upstream style survives; in exchange the fork owns a small recorded delta and must re-vendor manually for upstream fixes. A future move into packages would be a deliberate migration, not a rename, because package identity, publication and coverage expectations would all change.
