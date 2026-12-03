# Merged-Ticket cleanup evidence

Captured from the real application: two isolated `dsh web` instances, each with its own temporary `DSH_HOME`, its own
throwaway git repository and the same seeded Ticket. The baseline instance ran from the `main` checkout
(at the branch point of this Ticket), the changed one from the Ticket branch
`agent/auto-cleanup-on-merge-5a081f83a5f0`. Nothing from the live Superagent state, the live checkout's Tickets or any
Feishu content was involved; the scripts take only paths and the instance's own token as arguments.

## Same scenario on both revisions

One ended Ticket, `合并后自动清理 worktree 与分支`, whose branch `agent/merge-cleanup` has one reviewed and approved
commit. `.dsh-superagent` state seeded by `seed.ts`; the Ticket sits under **Ended** because it carries a standing merge
request whose blocker never merged, so the capture shows the merge controls without merging anything.

Viewport 1280×900, light theme (`ui-theme preference: light`), boot animation disabled through the profile so the panel
is what the capture shows, English UI (the instance's own locale).

| Revision | Capture | What it shows |
| --- | --- | --- |
| `main` checkout at this Ticket's branch point | `before-merge-controls.png` | The merge row offers **Rebase**, **Merge strategy**, **Push after merging**, **Merge**, **Discard**; nothing decides what happens to the worktree |
| `agent/auto-cleanup-on-merge-5a081f83a5f0` | `after-merge-controls.png` | The same row gains **Keep the worktree** (unchecked), which is the opt-out from the default cleanup |
| `main` checkout at this Ticket's branch point | `before-ticket-page.png` | Whole Ticket page before the change |
| Ticket branch | `after-ticket-page.png` | Whole Ticket page after the change |
| Ticket branch | `after-merged-cleaned.png` | A merged Ticket whose merge removed its worktree and branch: the Changes section says the checkout was cleaned and still lists the commits and changed files, and the history records **Worktree cleaned up** |
| Ticket branch | `after-merged-diff-from-repository.png` | The same cleaned Ticket after **View diff**: the changes load from the repository the merge moved, which is what keeps the review readable once the checkout is gone |

Both merge-row captures use the same Ticket page, viewport and theme, and the controls sit in the same place, so the two
images are directly comparable: the only difference in that row is the added **Keep the worktree** checkbox.

## The default cleanup ran end to end

The same changed instance, seeded with a standing merge request whose gates were open, merged the Ticket by itself and
then removed its checkout. Read back from the seeded state and the throwaway repository:

```
merged:  { target: "main", branch: "agent/merge-cleanup", head: <the branch commit>, via: "auto" }
cleaned: { via: "auto" }                      # recorded by the merge, not by a separate request

$ git -C <workspace>/repo worktree list
<workspace>/repo  5d6fee3 [main]              # the Ticket worktree is gone
$ git -C <workspace>/repo branch --format='%(refname:short)'
main                                          # agent/merge-cleanup is gone
$ git -C <workspace>/repo log --oneline -3
5d6fee3 说明合并后清理                        # the commit is on the target
01a9910 base
```

That run is the requested behavior: previously the same standing merge left the worktree and the branch behind until a
person asked for a cleanup.

## Reproduce

1. Build the artifacts from the checkout under capture: `pnpm run build:artifacts`.
2. Seed a throwaway home and workspace, `ended` for the merge controls or `merged` for the cleaned state:
   `pnpm exec tsx evidence/auto-cleanup/seed.ts <dshHome> <workspaceDir> [ended|merged]`.
3. Give `<dshHome>/profiles/web` the copied `cordis.yml`, a `package.json` listing the `@deepseek-ai/dsh-base` and
   `@deepseek-ai/dsh-web-app` bundles, and a `cordis.patch.yml` that sets `webserver.port`, disables `ui-boot-animation`
   and selects the light theme.
4. Start the instance from that checkout: `DSH_HOME=<dshHome> node --import tsx/esm apps/cli/src/bin.ts web --no-open`,
   and read the printed `?token=` URL.
5. Capture: `node evidence/auto-cleanup/capture-merge-area.mjs "<url>" <out.png> <checkout-root> [filter] [title]`, or
   `capture-panel.mjs` for a whole page.
