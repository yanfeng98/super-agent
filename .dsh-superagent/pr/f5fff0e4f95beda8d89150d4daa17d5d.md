## Summary

Unblocks pushing `main` after the 0.4.0-rc.1 merge without changing tracked files. The failure was a stale dependency install, not missing declarations, lockfile drift, or code incompatibility.

### Smallest view

No tracked code change is needed. The 0.4.0-rc.1 merge already declared the new dependencies and updated `pnpm-lock.yaml`; the pre-push failure came from stale `node_modules` in the implementation checkout.

Root cause: `/home/luyanfeng/luyanfeng/super-agent/node_modules` still had the pre-merge install. New package-local links for `unicode-case-folding`, `which-command`, and `mdast-util-to-markdown` were absent, and `@earendil-works/pi-ai` was still at `1.10.0` while `packages/llm/llm-pi-ai/src/catalog.ts` already targets the locked `1.11.0` API (`thinkingConfig`, `requiresToolCallId`).

Remediation: ran `pnpm install --frozen-lockfile --prefer-offline` against the unchanged lockfile, refreshing both the implementation checkout and the ticket worktree. No source, manifest, lockfile, or other tracked files changed.

## Evidence

**Not applicable:** no UI change.

- `pnpm install --frozen-lockfile --prefer-offline` in both checkouts: lockfile up to date, install completed without modifying tracked files.
- `pnpm run typecheck` in the ticket worktree: 5/5 gates passed.
- `node scripts/pre-push-typecheck.mjs` in the implementation checkout: 5/5 gates passed, exit 0.
- `git status --porcelain` in both checkouts: clean.

## Merge Danger

**Door:** two-way. No tracked files changed; the dependency refresh exists only in local ignored `node_modules`.

**Blast Radius:** local ignored `node_modules` in the implementation checkout and ticket worktree only; no source, manifest, lockfile, session, wire, or profile changes.
