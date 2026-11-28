# Agent Note: 以交接清单而非共享 issue tracker 交付工程工作

Status: implemented

[English](2026-11-28-superagent-handoff-manifest-over-issue-tracker.md) | 中文

## 问题

工程的设计会话结束时，会产出已确认的 spec 及其 issue 条目，发布为本地 Markdown 文件，或 GitHub、GitLab 等 tracker 上的 issue。Superagent 则把每个工作单位当作一张 [Ticket](../../../../apps/web/native/dsh-superagent/docs/001-domain.md#concepts)，各自拥有授权、worktree、执行器 Session、评审、检查与合并门。两个模型有重叠，因此最先想到的集成方式是让 tracker 充当执行队列：轮询或订阅带标签的 issue，为每个 issue 建一张 Ticket，再把状态写回去。

问题正出在这种耦合上。tracker 记录设计团队决定了什么；Superagent 记录谁可以做、在哪里运行、以及能否落地。把一方镜像到另一方，会让两个存储都只持有同一批事实的一部分，任何重启、漏掉的事件或失败的写入都会让它们不一致。tracker 的身份也无法映射到 Superagent 的 Source 或 Mandate，因此 issue 作者仅仅开一个 issue 并不能授权工作；issue 文本来自任意作者，而 Superagent 等待的是操作者的明确请求。tracker 原生的阻塞链接因平台而异，对执行 agent 而言只是提示；Superagent 需要由宿主实际执行的启动关系与合并关系。交接需要一个经过评审、承载已确认计划、又不会变成第二个实时队列的产物。

## 决策

设计会话把交接清单写到 spec 旁边，路径为 `docs/specs/<feature>/superagent.yml`，并与 spec 在同一次变更中提交。清单用固定字段重述已确认的 spec 与 issue 条目：feature、来源（功能 spec，或复盘的环境条目）、spec 路径或 URL，以及每个条目的 key、title、worktree name、`depends_on` 和验收标准。[eng-to-superagent 技能](../../../../packages/skill/skill-superagent/assets/eng-to-superagent/SKILL.md) 负责写出清单；[GLOSSARY.md](../../../../GLOSSARY.md) 界定跨系统使用的术语。

随后由一个人把清单导入 Superagent。每个条目变成一张 Ticket，沿用条目的标题与 worktree 名称。每个 `depends_on` 在 Ticket 上记录为两种关系：启动门，在阻塞项合并前按住首次 Assignment；合并门，在阻塞项合并前阻止本 Ticket 合并。导入要么整体成功要么整体拒绝，并且幂等：feature 与 key 标识一张 Ticket，内容相同的条目直接复用，条目被改动或删除时整份清单被拒绝，并指出每个有问题的条目。导入的授权来自这个人的明确请求，而不是 Eval 决定，也不是 issue 作者的身份；生成的 Ticket 携带 import Mandate。

issue 条目仍是设计侧的工作单位，Ticket 是执行侧的工作单位。没有任何东西把执行状态写回 tracker，也没有任何东西把 tracker 读进 Superagent。

## 曾考虑的替代方案

**把 tracker 当作实时执行队列。** 桥接器会监视配置的 tracker，把带标签的 issue 变成 Ticket，并把状态镜像回去。它因几个原因不成立。两个存储会各持一部分执行状态，每次重启、漏事件和写失败后都要对账。tracker 状态无法表达 Ticket 的 pending/running/ended 状态、评审轮次、检查、合并门或 worktree。原生阻塞链接因平台而异且只是提示，而 Ticket 需要宿主执行的启动与合并关系。tracker 身份不是 Source 身份，桥接器必须为任意 issue 作者另造授权路径。桥接器还会增加一个常驻、带凭据、存在部分失败状态（issue 已建但没有 Ticket，或反过来）的服务。

**由设计会话通过 Superagent 的 API 或工具直接建 Ticket。** 设计会话将需要实时的 Superagent 凭据与状态；中途失败会留下半份计划；已确认的计划只以工具调用存在，而不是可评审的产物；授权也会依赖某个 agent 会话的动作，而不是一个人的明确导入。

**在面板里逐条重打 issue。** 重打会丢掉验收标准与阻塞边，不产生幂等身份，也无法区分重复交接、部分交接与新计划。

**把本地 Markdown issue 文件当作队列。** 这些文件是设计侧的工作文档，没有固定的导入约定，因此没有东西校验字段、依赖或 worktree 名称，也不会拒绝偏离或部分的计划。

## 后果

- 交接产物与 spec 一同版本化、在同一变更中评审，因此计划变更会在评审设计的地方可见。
- Superagent 始终是唯一的执行权威；tracker 不会成为 Ticket 状态的第二个来源。
- 重复导入不会创建任何东西，偏离的清单被整体拒绝，因此一个人无法创建半份计划，也无法悄悄重排已导入的 feature。
- 代价是多了一次手工交接步骤，且 tracker 中没有执行状态。在 tracker 中工作的人看到的是设计计划，而不是进度；进度留在 Superagent 面板与 Ticket 线程中。
- 导入后改变计划需要新的 feature 标识或明确的人工处理，而不是就地编辑。
- 被阻塞的工作从设计上就会等待：frontier 由启动门执行，而不是靠 agent 自觉遵守阻塞边，因此空闲的执行器也无法提前领取被阻塞的工作。
- 固定的窄清单字段不携带优先级、经办人、估算或自由备注。之后的 tracker 集成仍可产出同一份清单，而不是取代它。
