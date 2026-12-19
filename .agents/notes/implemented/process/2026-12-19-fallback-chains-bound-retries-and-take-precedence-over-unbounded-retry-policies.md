# Agent Note: Fallback chains bound retries and take precedence over unbounded retry policies

Status: implemented

English | [中文](2026-12-19-fallback-chains-bound-retries-and-take-precedence-over-unbounded-retry-policies.zh.md)

## Problem

Existing provider retry policies can retry indefinitely through unbounded connection reconnection or always mode. If retry policy always runs to exhaustion first, a chain can never switch away from a dead or permanently failing provider, and quota failures waste retries. Conversely, switching on every failure would hide configuration, context, content, or tool errors and would override retry settings on ordinary models.

## Decision

When a request under a chain selection fails with an availability failure, the active entry retries only within a finite budget: an optional chain-level per-entry retry limit caps the provider policy's finite limit, and unbounded provider retry modes are capped at the applicable normal limit so they cannot block fallback. Quota failures advance immediately; other availability failures keep provider backoff and eligible codes until the budget is spent. Each entry has its own retry budget and is tried at most once. Non-availability failures never advance or skip entries, and exhausting the chain ends the turn with an error summarizing attempts. These arbitration rules apply only while a chain is selected; ordinary model choices retain their retry behavior.

## Alternatives considered

Retry policy always wins so a chain never triggers under unbounded retries; direct fallback on network loss without reconnect attempts; no chain-level retry limit; fallback on all request failures.

## Consequences

Selecting a chain deliberately limits unbounded retry behavior for its entries. Users get failover on network and server failures by default while transient failures still get same-model retries. Retry accounting must be per entry rather than per provider route, and failure classification plus retry-versus-fallback arbitration become tested product behavior.
