# Superagent handoff

The shared vocabulary of the engineering workflow that designs work and the Superagent runtime that executes it. Each entry gives one canonical English term, its Chinese name, and a definition; the owning document or source carries the rules and fields. [The handoff decision](.agents/notes/implemented/process/2026-11-28-superagent-handoff-manifest-over-issue-tracker.md) records why a manifest joins the two.

## Terms

**Design session** (设计会话):
The engineering session that produces a confirmed spec and its issue entries. It decides what the work is and which entries block which; it does not execute the work or create Superagent Tickets. A Superagent design Ticket hosts it in one persistent Executor Session, where its questions and the person's answers cross the orchestration session. The interview's results land in the repository as structured content the host validates, writes and commits: definition-only first-seen terms in `GLOSSARY.md`, a hard-to-reverse decision as an ADR triplet, and the confirmed spec at `docs/specs/<feature>/spec.md`; it then proposes the vertical slices with their blocking edges and acceptance points, waits for the person to confirm the granularity, and submits the handoff manifest at `docs/specs/<feature>/superagent.yml` only after that confirmation. It writes no file and runs no git itself.
设计会话产出已确认的 spec 与 issue 条目，决定工作内容以及条目之间的阻塞关系；它不执行工作，也不创建 Superagent Ticket。Superagent 的设计工单把它承载在一个持续的执行器 Session 里，提问与回答经编排会话往返。访谈结果以结构化内容交给宿主校验、写入并提交：首次出现的定义性术语进 `GLOSSARY.md`，难以回退的决定记一套 ADR 三件套，已确认的 spec 落在 `docs/specs/<feature>/spec.md`；随后它给出带阻塞边和验收要点的垂直切片建议，等请求人确认粒度后才提交交接清单 `docs/specs/<feature>/superagent.yml`。它自己不写文件、不运行 git。
_Avoid_: planning session, spec session

**Design Ticket** (设计工单):
The Superagent Ticket a person opens by typing `设计：<question>` in the orchestration session. It hosts the design session in its own worktree and branch, so the interview, the spec, the glossary terms and the decision records have a report, a retry and a branch like any other Ticket; it implements no product code and expects no implementation merge: the requester's exact `合并` lands the host-written documents and `按清单做` imports the manifest, and a person's stop abandons it while keeping what the host wrote.
人在编排会话输入 `设计：<问题>` 时开的 Superagent 工单。设计会话在它自己的 worktree 和分支里工作，因此访谈、spec、术语与决定记录像其他 Ticket 一样有报告、可重试、有分支；它不实现产品代码、不等待实现评审合并：请求人的确切 `合并` 才会把宿主写好的文档并入目标，`按清单做` 才导入清单；人停止它即为放弃，已产出保留。
_Avoid_: implementation Ticket, spec Ticket

**Issue entry** (issue 条目):
One issue on the design session's issue tracker, or one file in its local issue set, carrying a title, a description, acceptance criteria, and the entries that block it. It is the design-side unit of work; a Superagent Ticket is a different concept.
设计会话所用 issue tracker 中的一条 issue，或本地 issue 文件中的一份条目，包含标题、描述、验收标准，以及阻塞它的其他条目。它是设计侧的工作单位；Superagent Ticket 是另一个概念。
_Avoid_: Superagent Ticket, work item

**Handoff manifest** (交接清单):
The versioned YAML file that restates a confirmed spec and its issue entries, or one retrospective's confirmed environment conclusions, in fixed fields; one file per feature beside its spec. It is the only artifact the handoff from a design session or a retrospective produces.
交接清单是与 spec 同目录、每个 feature 一份的版本化 YAML 文件，用固定字段重述已确认的 spec 与 issue 条目，或一次复盘确认的环境结论。设计会话或复盘交给执行侧时，它是唯一的交接产物。
_Avoid_: handoff file, ticket list, import file

**Environment entry** (环境条目):
A handoff manifest entry whose change is to the agent environment rather than product behavior: `AGENTS.md`, an automated check, a coding standard, or a navigation pointer. A retrospective's handoff produces these entries, and they run as Tickets with the same gates as feature entries.
环境条目不改产品行为，而改智能体的环境：`AGENTS.md`、自动检查、编码标准或导航指针。复盘交接产出这类条目，它们作为 Ticket 走与功能条目相同的门。
_Avoid_: chore, infrastructure task

**Retrospective handoff** (复盘交接):
A handoff manifest with `source: retro` whose entries are one retrospective's confirmed environment conclusions. It uses the same manifest, import, dependency gates, dispatch and review gate as a feature handoff, and its Tickets record the source so retrospection counts them apart from feature entries.
复盘交接是 `source: retro` 的交接清单，条目来自一次复盘确认的环境结论。它使用与功能交接相同的清单、导入、依赖门、接单与评审门；Ticket 记录来源，复盘时可与功能条目分开统计。
_Avoid_: environment bypass, separate retro queue

**Orchestration session** (编排会话):
Superagent's main Session. It receives requests, evaluates them, imports a handoff manifest, and dispatches and coordinates Tickets; the runtime and prompts call it the main Session, or `orchestrator`.
Superagent 的主 Session：接收请求、进行评估、导入交接清单，并派发和协调 Ticket；运行时与提示词称它为主 Session，或 `orchestrator`。
_Avoid_: orchestrator agent, dispatcher, supervisor

**Execution session** (执行会话):
The Session Superagent starts for one Ticket. It does that Ticket's work in the Ticket's worktree and reports the result; the runtime and prompts call it the Executor Session, or `worker`.
Superagent 为一张 Ticket 启动的 Session：在该 Ticket 的 worktree 中完成工作并回报结果；运行时与提示词称它为执行器 Session，或 `worker`。
_Avoid_: worker session, subagent, task session

**Ticket** (工单):
Superagent's unit of authorized work: one request with its own worktree, execution session, review, checks, merge gates, and reports. The runtime's Ticket model owns the full definition.
Superagent 的授权工作单位：一个请求，拥有自己的 worktree、执行会话、评审、检查、合并门与报告。完整定义由运行时的 Ticket 模型负责。
_Avoid_: issue, task, job

**Frontier** (frontier):
The part of the task graph that can start now: issue entries whose blockers are all done. After the handoff, the same relation holds as each Ticket's start gate, so the frontier is the set of Tickets not waiting on another Ticket.
任务图中当前可以开始的部分：所有阻塞条目都已完成的那批 issue 条目。交接之后，同一关系由每张 Ticket 的启动门承担，因此 frontier 就是没有在等待其他 Ticket 的那批 Ticket。
_Avoid_: backlog, queue, ready list

**Scene snapshot** (场景快照):
One pinned, read-only copy of an upstream three.js scene repository inside the packaged threejs skill, carrying the repository's source, reference frames, comparison shots and working notes together with the commit, license and entry command it was taken from. A snapshot is an input to reuse, study and display; it is never edited, built or installed in place.
随包 threejs 技能内一份固定的、只读的上游 three.js 场景仓库副本，连同所取提交、许可证与入口命令一起携带其源码、参考帧、对比截图与工作笔记。快照是复用、学习与展示的输入，永不在原地编辑、构建或安装。
_Avoid_: checkout, submodule, vendored app

**Scene library** (场景库):
The manifest-indexed set of scene snapshots a threejs skill ships, in which every snapshot has its own catalog entry and its own upstream attribution, so adding a scene repository means adding one snapshot directory and one manifest row rather than editing router text.
threejs 技能随包携带、由清单索引的场景快照集合；其中每份快照都有自己的目录条目与上游归属，因此新增一个场景仓库只需增加一个快照目录与一行清单，而不必改路由正文。
_Avoid_: gallery, repo collection

**Scene manifest** (场景清单):
The packaged record that states, for each scene snapshot, its identity, upstream repository, pinned commit, license, catalog entry, showcase command, toolchain requirements and reference material. Loading the skill validates the manifest against the shipped directories and fails loudly on a mismatch instead of serving a short scene list.
随包记录，逐份场景快照写明其标识、上游仓库、固定提交、许可证、目录条目、展示命令、工具链要求与参考材料。加载技能时清单会与随包目录互相校验，不一致即显式失败，而不是悄悄给出更短的场景列表。
_Avoid_: config file, index

**Game Studio** (游戏工作室):
The DSH capability for developing a game through design, playable prototypes, implementation, and verification. Its scope includes the workflows and specialist roles used across those stages.
DSH 中覆盖游戏设计、可玩原型、实现与验证的能力，包含各阶段所需的工作流和专业角色。
