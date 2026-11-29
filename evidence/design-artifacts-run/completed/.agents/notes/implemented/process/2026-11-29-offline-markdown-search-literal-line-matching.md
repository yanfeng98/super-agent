# Agent Note: Match search keywords literally at line level

Status: implemented

English | [中文](2026-11-29-offline-markdown-search-literal-line-matching.zh.md)

## Problem

The repository holds both Chinese and English Markdown documents. A search must behave the same way for both and let
a reader predict from the query why a line appears. Tokenized full-text search needs a tokenizer that splits Chinese
text, relevance ranking needs a scoring model, and both make the output harder to explain and to test. Word-boundary
matching has no natural meaning for Chinese, which does not separate words with spaces.

The matching rule also decides what the index has to store and what the command can promise about its output. A rule
that changes per language or depends on a scoring model would be visible to every caller.

## Decision

Keywords are separated by whitespace, and a query has at least one. A document line is a hit only when it contains
every keyword, and each keyword is matched as a case-insensitive literal substring of the line. Matching is per line:
every keyword must occur on that same line, and a hit line is reported once regardless of how many keywords or
occurrences it holds.

The command supports no regular expressions and no other query syntax. It does not tokenize text, rank hits, expand
terms, or apply fuzzy or word-boundary matching. Case insensitivity uses Unicode case folding, so Latin letters ignore
case and Chinese text is unaffected.

Hits are ordered by document path and then by 1-based line number, so the output depends only on the query and the
documents, not on scores.

## Alternatives considered

**Tokenized full-text search with relevance ranking.** A token index, for example SQLite FTS5, provides word-level
recall and a ranking that puts the best hit first. It loses because Chinese needs a tokenizer the repository does not
have, ranking makes the output order harder to predict and to test, and the Python standard library's SQLite may be
built without FTS5, which would add a runtime assumption. Literal matching also answers the common question - where
does this exact word or phrase appear? - directly.

**Match any keyword instead of all keywords.** OR matching returns more lines, but a query with several keywords
becomes noisier and cannot express "a line that mentions both". AND is the narrower, more predictable reading of a
multi-keyword query.

**Support regular expressions.** Regular expressions would cover patterns that literal strings cannot, but they add
escaping rules, catastrophic-match risk, and a query syntax the request did not ask for. Callers who need patterns can
combine `md-search` with their own tools.

**Match whole words only.** Word-boundary matching avoids partial-word hits in English, but Chinese has no word
boundaries, so the rule would be inconsistent across the repository's two languages. Substring matching behaves the
same for both.

## Consequences

- Hits are explainable: a line appears exactly when every keyword occurs in it, and the output order is deterministic.
- Recall is limited to literal strings. Inflections, synonyms and spelling variants are not found, and a keyword that
  spans a line break never matches.
- Chinese and English documents follow one rule; no language-specific tokenizer or dictionary is needed.
- The search cannot rank by relevance, so the output is a complete, ordered set of matching lines rather than a
  "best hits" list.
- Every text line of an in-scope document is searchable, including headings, prose, lists and fenced code blocks.
- A later ranked or fuzzy search would replace this contract rather than extend it, because the output order and the
  matching semantics are visible to callers.
