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

**Web craft layer** (Web 技术层):
The part of Game Studio that owns how a Web game is built: the craft specialists for gameplay, graphics, VFX, UI, debugging and asset generation, together with the scaffold, capture and validation tools they use. It works under the project layer, which owns stages, documents and gates.
Game Studio 中负责 Web 游戏如何被做出来的部分：gameplay、graphics、VFX、UI、debug 与资产生成的工艺专家，以及它们使用的脚手架、捕获与校验工具。它工作在项目层之下，由项目层负责阶段、文档与门禁。
_Avoid_: technical stack, engine layer, frontend layer

**Project layer** (项目层):
The part of Game Studio that owns a game's process: stage, brief and design documents, production tracking, review, the QA plan and stage gate, release, and the roles delegated for that work. It does not own how a Web build is made.
Game Studio 中负责游戏流程的部分：阶段、简报与设计文档、生产跟踪、评审、QA 计划与阶段门、发布，以及为这些工作委派的角色。它不负责 Web 构建具体怎么做。
_Avoid_: workflow layer, management layer, process layer

**Three.js game scaffold** (three.js 游戏脚手架):
The packaged Vite and TypeScript game base that the Web craft layer copies into a workspace to start or extend a three.js game. It carries the test hooks, seeded random generator, Playwright capture and bot-playtest templates the evidence flow expects, and it is starter material rather than a runtime dependency.
Web 技术层复制进工作区、用来开始或扩展 three.js 游戏的随包 Vite 与 TypeScript 游戏基底。它携带证据流程所需的测试钩子、带种子的随机数生成器、Playwright 捕获与机器人试玩模板；它是起始材料，不是运行时依赖。
_Avoid_: template, boilerplate, project generator

**Canvas inspector** (画布检查器):
The packaged browser helper that captures every viewport and state a run declares in one browser and reports each capture's pass or fail, GPU, pixel metrics, over-budget rows, error counts, and report and screenshot paths. It produces evidence; it does not judge visual quality or gameplay correctness.
随包的浏览器辅助程序：在一个浏览器里捕获一次运行声明的每个视口与状态，并逐条报告通过或失败、GPU、像素指标、超预算行、错误计数以及报告与截图路径。它产出证据，不评判画面质量或玩法正确性。
_Avoid_: screenshot tool, canvas checker, render test

**Evidence manifest** (证据清单):
The current-run declaration of which viewport and state pairs and which artifacts one verification pass must capture, with a run identifier and the report path for each. The inspector executes it and the validator checks it; it proves coverage of the declared set, not the freshness of historical reports elsewhere.
一次验证必须捕获哪些视口与状态组合、哪些产物的当次声明，附运行标识与每条的報告路径。检查器执行它，校验器核对它；它证明的是所声明集合的覆盖，而不是别处历史报告的新鲜度。
_Avoid_: evidence report, capture list, test plan

**Evidence validator** (证据校验器):
The packaged checker that verifies an evidence manifest: run identifier, viewport and state fields, a successful non-blank inspection, no recorded browser errors, and non-trivial declared artifacts. It ignores reports outside the manifest.
随包校验程序，核对证据清单：运行标识、视口与状态字段、成功且非空白的检查、没有记录到浏览器错误，以及声明产物非空。它忽略清单之外的历史报告。
_Avoid_: verifier, evidence gate, validator script

**Skill-pack snapshot** (技能包快照):
The pinned, read-only copy of an entire upstream skills repository inside a DSH package, carrying every skill directory with its references, scripts and assets together with the commit and license notice it was taken from. The package never clones or tracks the upstream at run time.
DSH 包内对整棵上游技能仓库所做的固定、只读副本，携带每个技能目录及其 references、scripts 与 assets，并连同所取提交与许可证声明一并记录。该包在运行时不克隆、也不跟踪上游。
_Avoid_: submodule, vendored skills, external pack

**Studio entry** (游戏工作室入口):
The single Game Studio skill the model sees: it identifies the project's recorded stage, selects one studio workflow, and reads that workflow's procedure before acting.
模型可见的唯一个游戏工作室技能：它识别项目已记录的阶段，选择一个工作室工作流，并在行动前读取该工作流的流程。
_Avoid_: router, game entry, master skill

**Studio workflow** (游戏工作室工作流):
One named game-development procedure, such as brainstorming, a system design, a smoke check or a release checklist, that the studio entry can select; the 78 upstream workflows are carried by the studio's procedure bodies.
一个具名的游戏开发流程，例如头脑风暴、系统设计、冒烟检查或发布清单，可由游戏工作室入口选择；78 个上游工作流由工作室的流程正文承载。
_Avoid_: command, step, task

**Workflow reference** (工作流参考):
The read-only procedure body of a studio skill that the studio entry reads as a file for the selected workflow; it is not loaded as a separate skill.
工作室技能的只读流程正文；工作室入口为选中的工作流以文件方式读取它，而不把它作为独立技能加载。
_Avoid_: sub-skill, hidden skill, doc

**Model-visible skill catalog** (模型可见技能目录):
The skills advertised to the model with their names and descriptions, and the only skills the model may load; a skill outside it is invisible to the model even when a person can invoke it.
向模型展示名称与描述、且模型可加载的技能集合；不在此集合中的技能对模型不可见，即使人仍可调用它。
_Avoid_: skill list, menu, tool catalog

**persistent continuation mode** (持久续跑模式):
An opt-in session mode in which, after answering a person's request, an agent may continue directly supporting that work without new human input until it declares completion, its run's budget or continuation cap ends, or the person turns the mode off. It also refers to the session that carries the mode. It grants no new authority and does not keep any execution environment alive.
一种按会话选择加入的模式：Agent 回答完人的请求后，可以在没有新人类输入的情况下继续直接支持那项工作，直到它声明完成、本次运行的预算或续跑上限结束，或人关闭该模式。也可指承载该模式的会话。它不授予新权限，也不保留任何执行环境。
_Avoid_: persistent execution mode, autonomous mode, auto mode

**persistent execution mode** (持久执行模式):
The PTC runtime setting that keeps one program execution environment alive across tool calls. It describes where code runs between calls; it is not the session behavior that continues an agent's work after an answer, and the two names must not be used for each other.
PTC 运行时的一种设置：在多次工具调用之间保留同一个程序执行环境。它描述代码在调用之间在哪里运行，不是 Agent 回答之后继续工作的会话行为；这两个名称不能互相代用。
_Avoid_: persistent mode (when persistent continuation mode is meant)

**persistent run** (持久运行):
The bounded span that starts at a human request while persistent continuation mode is active and ends when the agent declares completion, the run's budget or continuation cap ends, the person disables or leaves the mode, or the turn ends abnormally. One run has one budget, one deadline and one continuation count, shared by every persistent continuation inside it.
在持久续跑模式激活时从一次人类请求开始、到 Agent 声明完成、运行的预算或续跑上限结束、人关闭或离开该模式、或该回合异常结束时为止的有界区间。一次运行只有一个预算、一个截止时间与一个续跑计数，由其中每次持久续跑共享。
_Avoid_: session, task, goal round

**persistent continuation** (持久续跑):
One automatic turn that the continuation driver starts inside a persistent run without new human input. It is attributed to the mode rather than to the person, appears in the conversation as a trigger notice, and counts against the run's continuation cap.
续跑驱动在一次持久运行内、没有新人类输入时启动的一个自动回合。它归属于该模式而不是人，在对话中显示为触发通知，并计入运行的续跑上限。
_Avoid_: round, goal round, automatic message

**persistent budget** (持久预算):
The wall-clock time granted to one persistent run, twelve hours by default and shared by all of its persistent continuations. A new human request starts a new run with a fresh budget; the budget does not meter tokens, currency or provider quotas.
授予一次持久运行的墙钟时间，默认十二小时，由其中所有持久续跑共享。新的人类请求会开启一次拥有新预算的新运行；该预算不计量 token、货币或提供方配额。
_Avoid_: timeout, token budget

**persistent deadline** (持久截止时间):
The instant at which a persistent run's budget is exhausted. Reaching it stops new persistent continuations but does not cancel a turn already running; the mode itself stays active for the person's next request.
一次持久运行的预算耗尽的时刻。到达该时刻会停止新的持久续跑，但不会取消已经在运行的回合；模式本身仍然对下一次人类请求保持激活。
_Avoid_: timeout, deadline (alone)

**completion declaration** (完成声明):
The agent's explicit statement, through the mode's completion action, that no further authorized and useful follow-up remains. It ends the current persistent run without turning the mode off, so the person's next request starts a new run.
Agent 通过该模式的完成操作明确声明已经没有进一步获得授权且有价值的后续工作。它结束当前持久运行，但不关闭模式，因此人的下一次请求会开启一次新运行。
_Avoid_: done, completion

**bounded wait** (有界等待):
A model-requested pause with a maximum duration that the person can cancel through the same Stop control that cancels the turn. An agent uses it to wait for external progress instead of polling tightly or ending the turn only to be continued immediately.
由模型请求、有最长时长、可由人通过取消该回合的同一个 Stop 控件取消的暂停。Agent 用它等待外部进展，而不是密集轮询，或结束回合后立刻又被续跑。
_Avoid_: sleep, polling

**delegation category** (委派类别):
A named task type offered on a fresh subagent delegation that appends fixed working guidance to the child's initial task prompt. It changes neither the child's model nor its tools, preset, or permissions.
在新建子代理的委派中可选的任务类型，用于把固定的工作指导追加到子代理的初始任务提示词。它不改变子代理的模型、工具、预设或权限。
_Avoid_: agent category, task type

**Memory repository** (记忆仓库):
The durable, user-owned collection of memory notes for one workspace identity, whose committed history is the only authoritative memory and records which writer and session produced each change.
一个工作区身份所拥有的持久、用户私有的记忆笔记集合；其已提交历史是唯一权威记忆，并记录每项变更由哪个写入者和哪个会话产生。
_Avoid_: memory store, memory database

**Memory identity** (记忆身份):
The stable workspace-level key that links all sessions and worktrees of the same project checkout to one memory repository, derived from the project's canonical repository checkout or from the working directory outside a repository.
把同一项目检出的所有会话与工作树关联到一份记忆仓库的稳定工作区级键；在仓库内由项目规范检出目录推导，在仓库外由工作目录推导。
_Avoid_: workspace record, agent name

**Memory note** (记忆笔记):
One Markdown memory document carrying a short description; a note under the reserved system namespace is always projected into context, while every other note is listed by path and description and read only on demand.
一份带简短描述的 Markdown 记忆文档；保留的 system 命名空间下的笔记总是投影进上下文，其他笔记只列出路径与描述，按需读取。
_Avoid_: memory item, memo, memory card

**Memory projection** (记忆投影):
The bounded, revision-pinned context that presents a workspace's always-projected notes and the paths and descriptions of its other notes to a top-level session, without including external note bodies.
呈现给顶层会话的有界、固定修订的上下文；包含该工作区总是投影的笔记，以及其他笔记的路径与描述，不包含外部笔记正文。
_Avoid_: memory prompt, memory cache

**Memory commit** (记忆提交):
A validated change recorded in the memory repository together with its writer, originating session, and turn; it is the only form in which a memory change becomes effective.
连同写入者、来源会话与回合一起记录在记忆仓库中的、经校验的变更；记忆变更只有以这种形式才生效。
_Avoid_: save, checkpoint

**Recall sidecar** (召回旁路):
A per-session read-only advisor that observes a bounded redacted view of an active top-level session, examines memory candidates, and can speak only through one short observation about a specific memory note.
每个会话各自的只读顾问；观察活跃顶层会话的有界脱敏视图，审阅记忆候选，并且只能通过针对某篇具体记忆笔记的一句简短观察发言。
_Avoid_: Kibitzer agent, memory bot, assistant agent

**Memory reminder** (记忆提醒):
A logged, user-visible context message carrying one reference-only observation and its source note path, explicitly subordinate to the current task and neither an instruction nor user approval.
一条已记录、用户可见的上下文消息，携带一句仅供参考的观察及其来源笔记路径，明确从属于当前任务，既不是指令也不是用户批准。
_Avoid_: nudge, memory injection, system instruction

**Reflection** (反思):
An automatic or manual memory-writing task that reviews a bounded snapshot of a session to propose enduring lessons, preferences, decisions, and corrections for the memory repository.
自动或手动触发的记忆写入任务；审阅会话的有界快照，为记忆仓库提出可长期保留的经验、偏好、决定与纠正。
_Avoid_: summary, memory extraction

**Facts extraction** (事实抽取):
A frequent automatic memory-writing task that turns settled session turns into atomic durable facts and merges them into memory notes.
高频自动记忆写入任务；把已结束的会话回合转化为原子的持久事实，并合并进记忆笔记。
_Avoid_: profile mining, fact database

**Dream** (记忆整理):
An idle-time memory-writing task that consolidates the memory repository by merging duplicates, updating stale notes, and auditing reusable procedures.
空闲时执行的记忆写入任务；通过合并重复内容、更新过时笔记和审计可复用流程来整理记忆仓库。
_Avoid_: cleanup, consolidation job

**Memory write nudge** (写入提醒):
An advisory context reminder that asks a top-level session to save durable learnings after enough user turns have passed without a memory commit.
一种建议性上下文提醒，在足够多的用户回合过去且没有产生记忆提交后，请顶层会话保存可长期保留的经验。
_Avoid_: save reminder, autosave

**Memory model** (记忆模型):
The model selection used by recall judgment and automatic memory writers; it is either explicitly configured or inherited from the triggering top-level session with a visible cost notice.
用于召回判断和自动记忆写入者的模型选择；要么显式配置，要么继承触发它的顶层会话模型，并向用户明示成本。
_Avoid_: quick model, small model, background model

**Fallback chain** (回退链):
A named, ordered set of model choices that a person selects as one model choice for a session. The first entry is preferred; later entries take over only on availability failures within a turn, and every new turn starts from the first entry.
由一组有序模型组成、可被用户作为会话的一个模型选择来选中的命名集合。首选第一档；同一回合内只有在发生可用性故障时才切换到后续档位，每个新回合都从第一档重新开始。
_Avoid_: model list, retry chain, fallback policy

**Fallback entry** (回退档):
One ordered model choice within a fallback chain, carrying its model and optional reasoning effort. A chain advances to its next entry only after the active entry fails with an availability failure and exhausts its allowed retries.
回退链中的一个有序模型选择，包含模型和可选的思考强度。只有当前档因可用性故障失败并耗尽允许的重试后，回退链才会前进到下一档。
_Avoid_: fallback model, step

**Availability failure** (可用性故障):
A model-request failure that makes a model route temporarily unable to serve a request: rate limiting, quota exhaustion, server failure, timeout, or network and stream loss. Configuration, authentication, capability, context, content, tool, and cancellation failures are not availability failures and never trigger fallback.
模型路由暂时无法服务请求而导致的模型请求失败，包括限流、配额耗尽、服务故障、超时以及网络或断流。配置、鉴权、模型能力、上下文、内容、工具和用户取消类失败不属于可用性故障，不会触发回退。
_Avoid_: provider error, retryable error

**Ultrawork mode** (ultrawork 工作模式):
An opt-in, per-agent work mode entered with a command, whose active state is logged and whose directive tells the main agent to read the codebase before editing, keep detailed todos, delegate through the existing subagent and Ticket handoff, prove each step on the real surface, prepare each verified increment as a commit proposal for approval, and keep working until the task is genuinely done. It grants no new authority and changes no model routing.
一种通过命令进入的按 agent 选择加入的工作模式：激活状态记录在会话日志中，其指令要求主 agent 先读代码再修改、维护详细待办、通过现有子代理与 Ticket 交接委派、在真实界面或命令上证明每一步、把每个已验证增量整理为待批准的提交提案，并在任务真正完成前不停止。它不授予新权限，也不改变模型路由。
_Avoid_: ultrawork session, deep work mode, autopilot

**Ultrawork directive** (ultrawork 指令):
The bundled guidance section included in a model request only while ultrawork mode is active and not suppressed by plan mode. Deployment configuration may append policy text to it but cannot replace its canonical body.
仅在 ultrawork 工作模式激活且未被计划模式抑制时、包含进模型请求的随包指导段落。部署配置可以追加策略文本，但不能替换其规范正文。
_Avoid_: ultrawork prompt, mode prompt, system prompt

**Ultrawork completion** (ultrawork 完成):
The agent's explicit declaration through the mode's completion action that no further authorized and useful work remains; unlike a persistent completion declaration, it turns ultrawork mode off rather than ending only a run.
Agent 通过该模式的完成操作明确声明已无进一步获得授权且有价值的后续工作；与持久续跑的完成声明不同，它关闭 ultrawork 工作模式，而不只是结束一次运行。
_Avoid_: done, finish, completion declaration

**Verified increment** (已验证增量):
A unit of work whose changed behavior has been exercised on its real surface with captured evidence and whose covering tests still pass, prepared as a commit proposal for the person's approval while ultrawork mode is active.
在 ultrawork 工作模式激活时，一项其变更行为已在真实界面用捕获的证据执行、覆盖它的测试仍然通过、并整理成待本人批准的提交提案的工作单元。
_Avoid_: checkpoint, partial commit, green build

**Result relay** (结果回灌):
The message the host sends into the orchestration session when a Ticket ends, carrying that Ticket's complete result as its body so the person can read the outcome where they coordinate work instead of in the Ticket's own conversation. It keeps a pointer to the Ticket's stored result for deeper reading. It does not authorize a merge or import.
工单结束时宿主发进编排会话的消息，正文携带该工单的完整结果，让人在协调工作的地方就能读到结果，而不必进入工单自己的对话。它保留指向工单已存结果的指针供深入阅读，但不授权合并或导入。
_Avoid_: worker report, summary, notification

**Workflow run** (工作流运行):
One phase of work the main agent submits as a declarative dependency-ordered graph of nodes through the workflow tool and drives to completion. It has a stable key for idempotent re-start, executes ready nodes in parallel waves as their dependencies clear, is journaled as log-only session events, and is resumed with completed nodes' results reused. It grants no new authority and makes no commit.
主 agent 通过工作流工具提交、并驱动完成的一个阶段的工作：以稳定的定义键支持幂等重启，就绪节点按依赖清除后并行成波执行，运行状态以仅日志会话事件记录，恢复时复用已完成节点的结果。它不授予新权限，也不产生提交。
_Avoid_: workflow job, DAG run, task graph

**Workflow node** (工作流节点):
One unit of child-agent work inside a workflow run, carrying a self-contained prompt, a delegation category, optional dependency edges naming nodes that must finish first, and an optional label. It is delegated to an in-process spawn subagent and counts as done only after the main agent verifies its deliverable through a real check.
工作流运行中的一个子 agent 工作单元，携带自包含的提示词、一个委派类别、指明必须先完成的节点的可选依赖边，以及可选标签。它被委派给进程内 spawn 子代理，只有主 agent 用真实检查验收其产物后才算完成。
_Avoid_: task, step, job

**Dependency edge** (依赖边):
The relation on a workflow node, declared by its dependsOn list of node ids, stating which nodes must finish before that node can start. It orders execution and carries no data; data travels through workflow handoff files. A cycle or a reference to a missing node is rejected before the run starts.
工作流节点上的一种关系，由该节点的 dependsOn 节点 id 列表声明，指明哪些节点必须先完成它才能开始。它只决定执行顺序、不携带数据；数据经工作流交接文件传递。环或指向不存在节点的引用会在运行开始前被拒绝。
_Avoid_: dependsOn field, link, arrow

**Wave** (波次):
The set of workflow nodes that become runnable together once their dependency edges have cleared and are delegated in parallel in the same batch. A run advances wave by wave, each finished wave unlocking the nodes that waited only on it, up to the configured concurrency cap.
依赖边全部清除后同时变为可运行、并在同一批中并行委派的一组工作流节点。一次运行逐波推进，每完成一波就解锁只等待它的那些节点，并受配置的并发上限约束。
_Avoid_: phase, stage, batch

**Workflow handoff file** (工作流交接文件):
A file one workflow node writes and a downstream node reads to pass data between them, named by the upstream node's prompt and read by the downstream node's prompt. Dependency edges substitute nothing into prompts, so this file is how work products move along the graph. Distinct from a Handoff manifest, which is the handoff YAML.
由一个工作流节点写出、下游节点读取以在两者间传递数据的文件：上游节点提示词命名它，下游节点提示词读取它。依赖边不向提示词注入任何内容，因此该文件是工作产物沿图传递的方式。它不同于作为交接 YAML 的交接清单。
_Avoid_: handoff file, Handoff manifest, artifact

**Named team definition** (命名团队定义):
A user- or project-scoped, named configuration that fixes a team's member specifications and boundaries so the same team can be reused across sessions. It seeds members into a Team-enabled session tree but is not a source of membership authority: the live session tree remains the only membership authority. A project-scoped definition takes precedence over a user-scoped one of the same name.
按用户或项目作用域存放的具名配置，固定一支团队的成员规格与边界，使同一支团队可跨会话复用。它只向启用 Team 的会话树 seed 成员，不构成成员权威；实时会话树仍是唯一的成员权威。同名的项目级定义优先于用户级定义。
_Avoid_: team template, team profile, roster

**Team boundary** (团队边界):
A declared, validated limit on a team's membership count, concurrency, wall-clock time, per-member turns, or message sizes. Boundaries are checked when the definition is loaded and reported as typed errors when breached at runtime.
对团队人数、并行度、墙钟时间、每成员回合数或消息大小所做的、经校验的声明式限制。边界在定义加载时校验，运行时越界报 typed 错误。
_Avoid_: team quota, team limit, cap

**Team broadcast** (团队广播):
A message a Team Lead sends to every live, reachable member of the current team tree at once, excluding the sender. It is fire-and-forget and is recorded in the Lead's session log.
团队负责人一次性发给当前团队树内所有在线可达成员（不含发送者）的消息。它是 fire-and-forget，并记录在负责人的会话日志中。
_Avoid_: team announcement, group message, notify all

**Team shutdown handshake** (团队关闭握手):
The cooperative sequence that ends a team after all its tasks reach a terminal state: the Lead requests shutdown, members approve or reject, and on full approval the tree's Team mode returns to off while tasks and subagents are retained.
在所有任务进入终态后结束一支团队的协作序列：负责人请求关闭，成员批准或拒绝，全部批准后该树的 Team 模式置回关闭并保留任务与子代理。
_Avoid_: team teardown, team disposal, team stop
