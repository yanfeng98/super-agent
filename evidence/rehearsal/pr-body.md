# PR body on a real Ticket

Run at: 2026-11-28T16:21:50.471Z

This run used the production runtime and the local Source in a temporary repository; the worker stand-in wrote one file and committed it before reporting ready.

Ticket: Read notes in one step (91564af69a7bef4466046e4762684a54)

Branch: agent/read-notes-91564af69a7b; head: dacbb541db52d4c82b10d03d3671b3b5d5cbee18

## Branch file

`.dsh-superagent/pr/91564af69a7bef4466046e4762684a54.md` at dacbb541db52d4c82b10d03d3671b3b5d5cbee18:

~~~markdown

## Summary

Adds a `readNote` helper and uses it in the notes command.

### Smallest view

```diff
+export function readNote(file) { return parseNote(readFileSync(file, "utf8")) }
```

## Evidence

- **Not applicable:** this Ticket changed no UI.

Checks: `node --test test/*.test.js` passed.

## Merge Danger

**Door:** two-way

**Blast Radius:** one module

~~~

## Ticket report (`ticket/<id>/pr`)

~~~text

## Summary

Adds a `readNote` helper and uses it in the notes command.

### Smallest view

```diff
+export function readNote(file) { return parseNote(readFileSync(file, "utf8")) }
```

## Evidence

- **Not applicable:** this Ticket changed no UI.

Checks: `node --test test/*.test.js` passed.

## Merge Danger

**Door:** two-way

**Blast Radius:** one module

~~~

## Merge gate before review

~~~text

The changes have no review yet; review them and approve them before merging

~~~
