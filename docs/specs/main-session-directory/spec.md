# Main Session directory

English | [中文](spec.zh.md)

## Problem Statement

The main Session (the orchestrator) is created with a working directory fixed to the plugin's state directory: `master.cwd = machine.stateDir`. Everything that resolves against it — relative paths, the `workspace-write` sandbox boundary, the Files tree, instruction and skill discovery — follows the state directory, which is also where the database, the lock and the worker shims live. A person who wants the orchestrator to work inside their repository can only edit the profile's `stateDir`, which moves that machine state as well and remounts the plugin, or reach the repository through absolute paths. Neither is a panel action, and moving the state directory to answer a working-directory need is disproportionate.

## Solution

Settings → Execution gains a "Main Session directory" control inside the Environment block, immediately before "Directory root". It shows the current directory read-only with two actions: "Browse…", which opens the host directory picker and returns an existing absolute directory, and "Use default", which restores the state directory. A chosen directory applies immediately to the live main Session through DSH's Host-side working-directory service, is recorded so a recreated main Session is created there, and never touches the state directory, the ticket directories or any ticket worktree. A directory that no longer exists falls back to the state directory and is reported as a health fact rather than a silent move.

## User Stories

As the operator, I browse to a directory in Settings → Execution and the main Session works there from its next step without a restart. As the operator, I can see the current main Session directory and its default, and restore the default in one action. As the operator, if I delete the main Session, its replacement is created in the directory I chose. As the operator, if the directory I chose has disappeared, the panel tells me that the main Session fell back to the state directory. As the operator, changing this directory never moves a ticket, its worktree, a running terminal or a persistent shell. As the operator whose deployment mounts no directory picker, I can type an absolute path and have it validated on save.

## Implementation Decisions

The Host reports the value as `settings.environment.orchestrator` with `current`, `default` and, when the recorded directory could not be used, `fallback`, and accepts `POST orchestrator/directory` with a path. The endpoint validates that the path is absolute, exists and is a directory, moves the live main agent through `ctx.workingDirectory.set`, records the choice and returns the committed directory; "Use default" is the same call with the state directory.

The choice is saved as its own `workspace` settings block rather than in bare key-value state, so the configuration history holds a revision whose diff names the previous and the new directory, and the panel reads the effective directory from the live service. It is also the creation directory of the main Session: session creation uses it instead of `machine.stateDir`, so a deleted main Session returns to it. The state directory keeps owning the database, the lock, `worker-bin`, the worker git configuration and the default ticket root.

The working-directory service persists the move as `workspace-root/change`, so the choice survives a reload and the next request receives the new directory context; the panel reads the live value through the service and uses the KV record only to seed creation.

The client injects the `remote` service and calls its directory picker for Browse…; cancelling changes nothing and reports no error, while a picker failure raises a toast and keeps the previous value. Without a mounted picker the field degrades to a text input accepting an absolute path with the same save-time validation.

The control is not part of the executor settings block: applying it is a Host action on the live Session, which the panel performs through its own route rather than by saving the block itself, and the block exists so a change has a revision in the configuration history.

The sidebar keeps the existing orchestrator Workspace-group hint, which is independent of the directory, so the main Session row does not move between groups. The directory need not be a git repository: ticket repositories continue to come from the project row, the Execution repository setting, or the installation's own working tree. Labels read "Main Session directory", with Chinese and English text in the panel dictionaries, which are the two languages the panel ships.

## Testing Decisions

Host unit tests cover the settings view reporting both values, the endpoint rejecting a relative, missing or file path while moving nothing, the endpoint moving a live main agent and recording the choice, and "Use default" restoring the state directory. Creation tests cover a recorded directory used for a new main Session and a vanished recorded directory falling back to the state directory with a health fact. Client tests cover Browse… applying the picked directory, cancelling making no call, a picker failure leaving the value unchanged, and the manual input validating. An i18n completeness test covers the new labels in every locale, and a history test records one entry per applied change. Manual verification in the panel chooses the checkout directory, asks the main Session for its working directory and a relative listing, confirms that a ticket's worker still runs in its own worktree, and restarts the Host to confirm that the choice persisted.

## Out of Scope

Moving the state directory, the database, the lock or the worker shims from the panel. Coupling the main Session directory to the Execution directory root or to new tickets' default root. Moving terminals, persistent shells or subprocesses that already started. Changing the sidebar grouping of the main Session. Any GitHub Source behaviour.

## Further Notes

DSH deliberately gives the model no tool that moves a Session's directory, because the move also changes the `workspace-write` sandbox boundary; only a Host operation may. The fallback surfaced in the panel is the working-directory service's own recovery when the current directory disappears, not a new mechanism. A Session stored by an earlier release resumes in its original project, so the recorded choice takes effect the next time the main Session is created or moved, not by rewriting history.
