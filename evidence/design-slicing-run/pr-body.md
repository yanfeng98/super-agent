## Summary

Adds the design documents for the local Markdown link checker: the seven-section spec, glossary terms, and the two-ticket handoff manifest. No product code is included.

### Smallest view

Review `docs/specs/markdown-link-check/spec.md` for behavior and `docs/specs/markdown-link-check/superagent.yml` for the handoff; `GLOSSARY.md` gains the new definitions.

## Evidence

- **Not applicable:** No UI change; this is a docs-only design ticket. The deliverables are the committed spec, glossary entries, and manifest; review validates their content and structure.

## Merge Danger

**Door:** two-way

Docs-only design change; reverting removes the spec, glossary entries, and manifest.

**Blast Radius:** docs-only

The branch adds files under `docs/specs/markdown-link-check/` and four glossary entries; no existing behavior changes.
