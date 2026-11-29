# Agent Note: The offline index is a single SQLite file outside the repository

Status: implemented

## Problem

The offline Markdown search needs a place to keep the index it queries. Where that index lives, what format it has, and how it is operated are hard to reverse: the choice fixes how the index is refreshed, copied, shared, and deleted, and it leaks into every query path. The repository has no build or runtime infrastructure, so the store must not add a service to operate or a generated file that must be committed alongside the documents.

## Decision

The offline index is one SQLite database stored in a cache directory outside the repository. Search reads that file; there is no resident service and no index file in the repository. The index is derived data: deleting it is safe, and it can be rebuilt from the repository's searchable Markdown documents. Markdown documents remain the source of truth.

## Alternatives considered

**Scan the Markdown documents on every query.** This avoids an index and every staleness question, but it makes query cost grow with the whole document corpus and does not provide the persisted offline index this feature is specified around.

**Keep the index file inside the repository.** A generated index in the working tree or in a commit mixes derived state with the documents, can be edited or committed by accident, and enlarges every checkout. Keeping it outside the repository keeps derived state disposable and out of the document scope.

**Use a flat file or a serialized document map.** A single flat file avoids SQLite, but query, update, and consistency handling become bespoke code, and the file grows poorly as documents change. SQLite gives one file with atomic replacement and indexed reads without a separate service.

**Run a resident indexing service.** A warm service would avoid per-process startup work, but it is operational overhead and contradicts the no-service requirement: search must work from a cold checkout with nothing running.

## Consequences

The index is not copied with the repository and is not part of a commit, so a fresh clone pays the rebuild cost and deleting the cache is a supported recovery. The search must locate the cache directory and treat the index as rebuildable rather than authoritative. SQLite becomes the storage contract for the feature: moving to another store later means rewriting both indexing and query paths, which is why this decision is recorded. The indexed document text stays local; no search data leaves the machine.

## Related

The confirmed search behavior and scope are in [the offline Markdown search spec](../../../../docs/specs/offline-markdown-search/spec.md).
