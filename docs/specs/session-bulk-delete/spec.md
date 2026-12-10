# Sidebar session management mode and batch delete

English | [中文](spec.zh.md)

## Problem Statement

Sessions accumulate in the left sidebar of the Web client. Deleting one Session today requires opening that row's menu, choosing the delete item, and confirming a dialog that names that Session. Cleaning up dozens of old Sessions therefore repeats the same pointer work dozens of times, with no way to select several rows and no select-all control.

The sidebar already groups Sessions by Workspace, folds Workspace sections, shows only a few rows per Workspace behind a "show the remaining N Sessions" control, filters by archived state, and searches across Session metadata and content. None of those views offers a selection concept, so the bulk cleanup the user needs scales with the number of Sessions to remove.

## Solution

Add a management mode to the sidebar's Session list. A management control in the section header turns every deletable Session row into a checkbox row and replaces the header with a select-all control, a selected count, a delete action and an exit action.

In the mode, clicking a row (or its checkbox, or pressing Space/Enter on it) toggles selection instead of opening the Session. Select-all covers every Session matching the current search and archived filter, including rows hidden by the per-Workspace "show the remaining N Sessions" control and Sessions inside folded Workspace sections. Rows the client can determine cannot be deleted show a disabled checkbox with the reason, and the blank New Session row is never selectable.

Delete asks for one confirmation that states the count, lists a few titles and warns that deletion is permanent. Confirming deletes the selected Sessions one at a time with visible progress. Successful deletions leave the list and the selection; refusals remain selected and are listed with their reasons. The user stays in management mode afterwards, with a localized result notice. Selection survives search, archived-filter and grouping changes, and the confirmation reports how many selected Sessions no longer match the current filter. The Session currently open in the main area may be selected; deleting it clears the main area. Exiting the mode, pressing Escape, or collapsing the sidebar discards the selection.

## User Stories

1. As a person with a long Session list, I want a management entry in the sidebar's Session section header, so that I can start a batch cleanup without opening each row's menu.
2. As a person, I want a checkbox on every deletable Session row in management mode, so that I can select several Sessions before acting.
3. As a person, I want clicking a row in management mode to toggle its selection instead of opening it, so that I do not navigate away while selecting.
4. As a person, I want a select-all control, so that I can select every matching Session in one action.
5. As a person, I want select-all to include Sessions hidden behind the "show the remaining N Sessions" control, so that cleanup matches the current filter rather than what happens to fit on screen.
6. As a person, I want select-all to include Sessions inside folded Workspace sections, so that "select all" means all matching Sessions, not just the expanded sections.
7. As a person, I want select-all to respect the current search and archived filter, so that Sessions I filtered out are not deleted by accident.
8. As a person, I want select-all to work on the listed search results when a search is active, so that I can find and clean up specific old Sessions.
9. As a person, I want to see how many Sessions are selected, so that I can verify the batch before deleting.
10. As a person, I want to select Sessions across Workspaces, so that one pass cleans the whole sidebar.
11. As a person, I want my selection to survive search, archived-filter and grouping changes, so that I can build a selection in several steps.
12. As a person, I want the confirmation to tell me how many selected Sessions are no longer in the current filter, so that hidden selections are not deleted unnoticed.
13. As a person, I want one confirmation for the whole batch instead of one per Session, so that bulk cleanup stays quick.
14. As a person, I want the confirmation to name some of the selected Sessions and warn that deletion is permanent and irreversible, so that I understand the consequence before confirming.
15. As a person, I want to see deletion progress, so that I know the batch is being processed and which step it reached.
16. As a person, I want rows that cannot be deleted to show a disabled checkbox with the reason, so that select-all skips them instead of failing on them.
17. As a person, I want unpredictable refusals, such as a Session held by another window, to be reported per Session after the attempt, so that I know exactly what remains.
18. As a person, I want failed deletions to stay selected and list their reasons, so that I can retry or exit knowingly.
19. As a person, I want successful deletions to leave the selection and the list immediately, so that the remaining work is obvious.
20. As a person, I want a notice that says how many Sessions were deleted, so that I know the batch finished.
21. As a person, I want to remain in management mode after a batch, so that I can continue cleaning without re-entering the mode.
22. As a person, I want to exit management mode and discard the selection, so that normal navigation and row actions return.
23. As a person, I want the currently open Session to be selectable, and the main area to clear if it is deleted, so that I do not have to close it first.
24. As a person, I want the blank New Session row to be excluded from selection, so that cleanup only touches real conversations.
25. As a person, I want archived Sessions that the current filter shows to be selectable, so that I can clean archived conversations too.
26. As a keyboard user, I want Space or Enter on a row to toggle its selection and Escape to exit the mode, so that I can manage Sessions without a mouse.
27. As a screen-reader user, I want each checkbox labeled with its Session title and the select-all control to expose its checked or mixed state, so that I know what the batch contains.
28. As a person, I want collapsing the sidebar or leaving the mode to drop the selection, so that no destructive hidden selection survives.
29. As a person, I want the existing single-Session delete flow to keep working unchanged, so that the new mode does not disturb the familiar action.

## Implementation Decisions

- Management state is browser-local and transient: a mode flag plus a set of selected Session ids, held by the workspace browser. Entering starts with an empty selection; exiting, pressing Escape, or collapsing the sidebar to its rail drops the mode and the selection. Nothing is persisted across reloads, windows or Sessions, and no Host or wire state is added.
- The entry is a localized management action in the wide sidebar's Session section header actions. In the mode the section label is replaced by a management toolbar containing a tri-state select-all checkbox, the selected count, a delete action that stays disabled while the selection is empty, and an exit action. The add-Workspace action is hidden in the mode; search and the view options (grouping, ordering, archived filter) remain usable, and the management toolbar stays reachable while the search field is expanded.
- In the mode each listable Session row renders a checkbox in its leading position, keeps its existing title, role marker and status marker, and toggles selection on row click, checkbox change, Space and Enter. Opening a Session is unavailable until the mode exits. Row drag, hover quick actions, the row context menu and hover cards are suppressed so a row gesture has exactly one meaning. The blank New Session row keeps its current appearance and never renders a checkbox.
- Known-ineligible rows render a disabled checkbox with a localized reason in its tooltip and accessible description: the Session's access snapshot excludes `session/delete`, or the row reports a running turn, a running direct subagent, or a pending interaction. Select-all skips them. Refusals the row cannot predict (a Session held by another window, scheduled or background work, a subagent conversation, an already removed Session) are only discoverable at deletion and are reported per Session.
- Eligibility is recomputed from the current row state on each render, so a Session that starts or stops running while the mode is open updates without leaving the mode.
- Selection scope is "every eligible Session matching the current search and archived filter", using the same predicate that produces the visible Session list but independent of the per-Workspace watermark and of whether a Workspace section is folded. In search view the scope is the listed search results (the current result page). A row's checkbox reflects membership in the selection set.
- The select-all checkbox is checked when every eligible Session in scope is selected, indeterminate when some are, and unchecked otherwise. Clicking it while checked clears the entire selection, including selected Sessions outside the current filter; otherwise it adds every eligible Session in scope. The selected count always reports the whole selection, not only the visible subset.
- The batch confirmation is one modal. It states the number of Sessions, warns that the Sessions and their history are permanently removed with no undo, lists up to five display titles followed by a "and N more" line, and names the count on the confirm action. When part of the selection no longer matches the current search or archived filter, it adds a line reporting that count (rows merely hidden by folding or the watermark do not produce the line). Cancel keeps the selection and does nothing else.
- Confirming runs the existing per-Session deletion hop once per selected Session, sequentially, one Host request at a time, so the existing in-use retry and main-area clearing behavior apply unchanged. No bulk RPC, transaction, server behavior or session-format change is introduced.
- The running modal cannot be dismissed by Escape, backdrop or the cancel action; it shows "deleting i of N" progress in an aria-live status and locks its actions until the batch settles.
- On settlement, successful Sessions are removed from the selection; failed Sessions remain selected and are listed with their title and the localized refusal reason already used by single deletion (active work, in use, not found, subagent conversation, other), with the active-work refusal allowed to include its activity detail. With no failures the modal closes, the selection clears and a localized toast reports the deleted count. With failures the modal stays open showing the failure list; closing it returns to the mode with the failed Sessions still selected. The mode remains active after the batch.
- Deleted Sessions disappear from the active list and from active search results without changing the query; the search view reconciles the removal instead of leaving stale rows.
- The confirmation and the toolbar expose accessible roles, labels and states: row checkboxes are named by their Session title, select-all exposes checked and mixed states, and the selected count and progress are announced where appropriate. Escape exits only when no confirmation is open and no deletion is running; no keyboard shortcut starts a deletion.
- All new copy is added to the workspace locale dictionaries for every shipped locale, including plural-aware count entries and the existing refusal strings reused for the batch, with no hardcoded product text.

## Testing Decisions

Tests assert external, rendered behavior through the existing client test harness (real sidebar, row and dialog components with fake services), not internal state:

- Management mode entry and exit, including Escape and collapsing the sidebar to the rail, and that exiting drops the selection.
- Row behavior in the mode: checkbox rendering, click/Space/Enter toggling selection, opening suppressed, drag and row actions suppressed, blank New Session row excluded.
- Select-all states and scope: checked, indeterminate and unchecked; folded Workspace sections, watermark-hidden rows, archived filter, active search results, ineligible rows skipped, and clearing the whole selection when already fully selected.
- Selected count, toolbar delete enabled only with a selection, and the off-filter count in the confirmation after a filter or search change.
- Disabled rows with their localized reasons when access denies deletion or the row reports running work, a running subagent or a pending interaction.
- Confirmation content: count, permanent-deletion warning, title list and overflow line, count-named action, cancel keeping the selection.
- Sequential deletion: one deletion call per selected Session in order, progress and dismissal lock while running, in-use retry reuse, partial failure list and retention, success removal from selection, toast, staying in the mode, and current-Session deletion clearing the main area.
- Search reconciliation after deletion and unchanged query.
- Accessibility: checkbox names, select-all mixed state, dialog roles and aria-live progress.

Prior art is the existing workspace-browser, rows and session-action client specs, in particular the single-delete confirmation and refusal tests and the watermark/filter tests. The shared Checkbox primitive gains tests only if it changes (indeterminate presentation or a visually hidden label). Locale key parity is covered by the existing client locale gate; focused ui-workspace tests, typecheck and lint follow repository policy. No keyless recorded-session snapshot is involved, because the change adds no model-visible input, Session event, or persisted format. The implementing change is a product-user-visible GUI change, so it also gets a short recorded browser demonstration and a visual review against the client UI/UX skill in the running GUI.

## Out of Scope

- Batch archive, unarchive, pin, unpin, move or fork of Sessions.
- A select-all that is scoped to one Workspace or one section.
- Undo, a trash or recycle bin, restoring deleted Sessions, or any retention/auto-cleanup policy.
- A Host bulk-delete endpoint, transactional or atomic deletion, or new server-side batch semantics.
- Persisting the management mode or its selection across reloads, windows or Sessions.
- Changing the existing single-Session delete flow, its confirmation copy or its refusal mapping.
- Deleting subagent or child Sessions that the sidebar does not list, and any change to the sidebar's grouping, filtering, ordering or navigation model.
- Changes to the rail layout, which keeps its current search and add controls.

## Further Notes

- "In use by another window" cannot be known before a deletion attempt, so it is a per-Session failure rather than a disabled row. Active work the sidebar does not project (for example scheduled or background work) behaves the same way.
- Batch deletion is deliberately best-effort per Session, not all-or-nothing: the confirmed failure contract keeps successful deletions and reports the rest. This is why an interruption leaves a clear, partly applied result.
- Expected cleanup scale is dozens of Sessions. Sequential deletion keeps Host load bounded and makes progress meaningful; no artificial limit is placed on the selection size.
- The disabled-state reason and the failure reason share localization strings with the existing delete refusal copy where the meaning matches, so the batch adds no parallel vocabulary for the same refusals.
- The sidebar rail has no management entry; collapsing while managing exits the mode rather than hiding a destructive selection.
