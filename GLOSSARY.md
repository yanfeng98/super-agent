# Superagent handoff

The shared vocabulary of the engineering workflow that designs work and the Superagent runtime that executes it. Each entry gives one canonical English term, its Chinese name, and a definition; the owning document or source carries the rules and fields. [The handoff decision](.agents/notes/implemented/process/2026-11-28-superagent-handoff-manifest-over-issue-tracker.md) records why a manifest joins the two.

## Terms

**Design session** (设计会话):
The engineering session that produces a confirmed spec and its issue entries. It decides what the work is and which entries block which; it does not execute the work or create Superagent Tickets.
设计会话产出已确认的 spec 与 issue 条目，决定工作内容以及条目之间的阻塞关系；它不执行工作，也不创建 Superagent Ticket。
_Avoid_: planning session, spec session

**Issue entry** (issue 条目):
One issue on the design session's issue tracker, or one file in its local issue set, carrying a title, a description, acceptance criteria, and the entries that block it. It is the design-side unit of work; a Superagent Ticket is a different concept.
设计会话所用 issue tracker 中的一条 issue，或本地 issue 文件中的一份条目，包含标题、描述、验收标准，以及阻塞它的其他条目。它是设计侧的工作单位；Superagent Ticket 是另一个概念。
_Avoid_: Superagent Ticket, work item

**Handoff manifest** (交接清单):
The versioned YAML file that restates a confirmed spec and its issue entries in fixed fields, one file per feature beside its spec. It is the only artifact the handoff from design to execution produces.
交接清单是与 spec 同目录、每个 feature 一份的版本化 YAML 文件，用固定字段重述已确认的 spec 与 issue 条目。设计侧交给执行侧时，它是唯一的交接产物。
_Avoid_: handoff file, ticket list, import file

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
