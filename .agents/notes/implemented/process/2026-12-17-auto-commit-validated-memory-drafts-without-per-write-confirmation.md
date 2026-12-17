# Agent Note: Auto-commit validated memory drafts without per-write confirmation

Status: implemented

English | [中文](2026-12-17-auto-commit-validated-memory-drafts-without-per-write-confirmation.zh.md)

## Problem

A complete memory loop needs explicit memory tools and unattended writers for reflection, fact extraction, and consolidation. Asking the user to approve every memory write would interrupt the work the memory is meant to support and would probably leave the repository stale. Letting a background model edit the live repository directly would let one malformed, conflicting, secret-bearing, or out-of-scope change corrupt authoritative memory. The feature needs a trust model between zero automation and per-change review that still keeps every change auditable and reversible.

## Decision

No model writes directly to authoritative memory. Explicit memory-tool writes and automatic writers go through the memory service; automatic writers run in an isolated draft checked out from a base revision with only restricted note-editing tools and no shell or repository control. The parent acquires a per-repository write lock, verifies that the draft touches only allowed note paths, validates note metadata, sizes, and conflicts against the current authoritative head, rejects recognized credentials, and applies the accepted changes as one commit with writer, session, and turn provenance. Accepted changes commit automatically without per-write confirmation. Web-page edits and deletions are validated by the same service and commit as user changes. Only committed history is projected or searched, and users can inspect, edit, delete, or revert through the memory page, commands, files, or Git history.

## Alternatives considered

Queue every generated change for user approval before commit; let background writers commit directly; edit the live working tree without commits; restrict the feature to explicit model tools and omit unattended writers.

## Consequences

Memory stays current without interrupting the user. Safety rests on restricted drafts, parent validation, serialized commits, and reversible Git history rather than on prior approval. Incorrect or injected prose can still be committed; every model-bound use therefore treats memory as reference material rather than instructions. Concurrent writers may need retry or parking when they conflict, rejected credentials never echo their matched text, and automatic writers consume model usage under the visible memory-model policy.
