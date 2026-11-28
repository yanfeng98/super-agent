# Retrospective: the Superagent handoff slices

English | [中文](retro.zh.md)

This retrospective reviews the session that built the Superagent handoff slices and hands its conclusions to Superagent as environment Tickets.

## Scope and evidence

The review covers the built-in handoff skill, the manifest parser, the gated import, the frontier dispatch, the review gate, and the session that produced them.

Evidence comes from the committed slice logs, the shipped skill, the parser and import tests, the panel evidence scripts, and the first test run in a fresh ticket checkout.

## Findings

### 1. The shipped handoff example is not parsed by a check

The example in the eng-to-superagent skill is the manifest a person copies, but the parser tests read a separate copy in [checkout.yml](../../../apps/web/native/dsh-superagent/tests/fixtures/handoff/checkout.yml), and no test parses the YAML example; the closest check asserts the `## Manifest format` heading.

A parser field change can therefore pass the suite while the shipped example names fields the import refuses.

Remediation: an automated check that parses the skill's YAML example with `parseHandoffManifest`.

### 2. Panel evidence capture is rediscovered each change

Before and after panel evidence comes from a real seeded state, two builds on separate ports, the Web token from the run log, and a Playwright capture; the seed and capture scripts under [evidence/](../../../evidence/) encode most of it, but no cookbook or README states the sequence.

The next change that needs panel evidence repeats the search.

Remediation: a cookbook page that records the sequence, and a navigation pointer to it from the Superagent development notes.

### 3. A fresh checkout needs artifacts before package tests

The first package test run in a fresh checkout stops before any test with `Failed to resolve entry for package @deepseek-ai/cordis`; after `pnpm run build:artifacts` the same command passes. That run was `pnpm --filter dsh-superagent exec vitest run tests/handoff-import.spec.ts` in this change's ticket checkout.

The build requirement is documented for artifacts and launching, not as this test failure's cause and fix.

Remediation: a navigation pointer recording the install and build steps before package tests, and the error they prevent.

## Handoff

The findings become four environment entries in [superagent.yml](superagent.yml): one automated check, one cookbook page and two navigation pointers; the pointer to the recipe depends on the cookbook page it links.

The import creates them as Tickets through the same manifest and gates as feature entries; this retrospective changes no workspace itself.
