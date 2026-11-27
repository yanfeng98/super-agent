# 00137 — 内置 Superagent 交接技能（eng-to-superagent）

- **日期**：2026-11-28
- **背景**：eng 流程（`eng-to-spec` → `eng-to-tickets`）产出的 spec 与工单需要交给 Superagent 建单执行。按已确认的集成方案做切片 1：新增独立的内置技能 provider，只定义交接清单格式与技能正文；解析器、导入建单与后续流程留给后续切片。设计决策来自工单逐条问答：不并入 `skill-engineering` 的 vendored assets，避免上游同步冲突；技能 user-invocable 且 disable-model-invocation；vendored `eng-*` 零改动。
- **范围**：`packages/skill/skill-superagent/`（新包，含技能正文、locale、README 与 provider 用例）、`packages/bundle/base/{package.json,cordis.patch.yml,tests/base.spec.ts}`、`scripts/{check-workspace-constraints.ts,verify-package-readme-model-experience.ts}`、`tsconfig.base.json`、`tsconfig.host.json`、`pnpm-lock.yaml`、`packages/skill/{README.md,README.zh.md,README.i18n.yaml}`、`docs/subsystems/skills*`、生成物（config catalog、module graph、插件包清单）、根 `README.md`、`evidence/` 的前后截图与抓图脚本、`logs/`。

## 1. 变更

| 位置 | 变更 |
|---|---|
| `packages/skill/skill-superagent/`（新） | `@deepseek-ai/dsh-skill-superagent`：随包提供技能 `eng-to-superagent`，provider 名 `dsh-superagent`，bundled 层级 600 并声明 `shipped`；`strictSkillParser` 校验 frontmatter，沿用共享 provider 的发现、加载与失败约定。 |
| `assets/eng-to-superagent/SKILL.md`（新） | 技能正文：收集已确认的 spec 与工单，原样重述，为每张工单分配 `key` 与 `worktree_name`，按固定 YAML 写入 `docs/specs/<feature>/superagent.yml`。清单字段为 `feature`、`spec`、`tickets[]`（`key`、`title`、`worktree_name`、`depends_on[]`、`acceptance[]`）；正文明确不实现工单、不创建工作树、不导入清单。frontmatter 声明 `disable-model-invocation: true` 与 `user-invocable: true`。 |
| `packages/bundle/base/` | 新增依赖与 `skill-superagent` 行，挂在 `skill-engineering` 之后，因此四个 base profile（web/headless/acp/sdk）都自带该技能；装配测试断言依赖、行名与未禁用。 |
| `packages/skill/skill-superagent/tests/` | provider 目录、用户专属调用策略、正文加载与释放；四个 base profile 的完整目录；真实 `cordis.yml` 组合加载迁移 assets；相对 `assetRoot` 拒绝；同名项目副本抢占 bundled 条目与加载正文。 |
| locale / README | 8 种语言的插件元数据；中英 README 记录挂载、目录内容、模型体验、限制与维护约定；语言配对记录重新生成。 |
| 生成物与门禁清单 | `gen-config-catalog`、`gen-module-graph`、`gen-plugin-packages`、`gen-tsconfig-paths` 重新生成；`check-workspace-constraints` 为 `assets` 增加例外；`verify-package-readme-model-experience` 增加间接分类；Host 工程引用手工补一行。 |
| 根 README 与子系统页 | 根 README 的 `/` 菜单说明与内置能力表补充该技能；技能子系统页的随包 provider 列表加入新包。 |

## 2. 关键决定

- **为什么不并入 `skill-engineering`**：后者的 assets 来自 `mattpocock/skills`，按上游同步流程整体替换；产品自有技能混入会在下次同步时冲突，也无法从 provider 名区分归属。
- **为什么只进 `/` 菜单**：交接清单的生成需要人先确认 spec 与工单，属于用户显式发起的动作；`disable-model-invocation` 让模型目录与请求前缀不因它增加一行，符合技能只在使用点加载的既有策略。
- **为什么固定在 `docs/specs/<feature>/superagent.yml`**：按已确认的 Q13，spec 与交接清单都进版本库，统一放在 `docs/specs/<feature>/`；`.scratch` 只放临时草稿，不能承载需要评审与追溯的清单。清单与 spec 同级，便于后续切片按 feature 解析与导入。清单字段只保留导入所需信息，`depends_on` 用清单内 key 表达，不依赖 tracker 的编号或原生边。
- **为什么 `worktree_name` 在正文里就约束**：Superagent 的 `WorktreeNameSchema` 要求 1–4 个英文小写词、至多 32 字符；在交接阶段一次性生成合法名称，避免导入时逐张工单返工。

## 3. 行为

| 场景 | 结果 |
|---|---|
| 四个 base profile | 完整技能目录（`ctx.skills.snapshot().complete === true`）都包含 `eng-to-superagent`，`invocation = { modelInvocable: false, userInvocable: true }`，provider 为 `dsh-superagent`、source 为 `bundled`。 |
| Web `/` 菜单 | 输入 `/eng-to-` 时出现 `eng-to-superagent`，描述前带「user-only」标记；模型技能目录不出现该技能。 |
| 同名个人副本 | 项目 `.agents/skills/eng-to-superagent/SKILL.md` 抢占 bundled 条目与正文（source 变为 `project-agents`，provider 变为 `filesystem`），沿用既有的「更近层胜出、同层按 rank」规则。 |
| 缺文件或坏元数据 | 技能从完整目录中省略、只 warn 一次；加载返回 `undefined` 并失效目录；其他读取错误保持发现不完整并重试。 |
| 后续切片 | 本切片不解析清单、不建单、不建工作树；正文与 README 都写明这些属于后续能力。 |

## 4. 校验

| 命令 | 结果 |
|---|---|
| `pnpm exec vitest run packages/skill/skill-superagent packages/bundle/base` | 2 个文件、10 个用例通过 |
| `pnpm run typecheck` | 5/5 通过 |
| `pnpm run build:artifacts` | 14/14 通过 |
| `pnpm run build:check` | 2/2 通过 |
| `pnpm run lint` | 0 warning / 0 error（7,805 个文件） |
| `pnpm run test:docs` | 19 通过、2 失败；两项都是基线问题：`verify-concrete-terms` 指向 `ui-chat` 的既有措辞，`verify-repository-references` 指向既有 log 与 `preview.zh.svg` 的 commit-hash。已在实现 checkout 的 HEAD 上复现同样输出。 |
| `pnpm exec vitest run packages/skill/skill-superagent --coverage.enabled --coverage.include='packages/skill/skill-superagent/src/**'` | 8 个用例通过，语句/分支/函数/行均 100% |
| 四个 profile 组合校验脚本（临时） | web/headless/acp/sdk 的完整目录均含该技能且为仅用户：`modelInvocable:false`、`userInvocable:true` |
| `pnpm dsh --profile <p> --dump-config` | 四个 profile 的 composed tree 均含 `skill-superagent` 行 |
| 前后截图 | `evidence/before-superagent-skill-menu.png`（基线 9621269）与 `evidence/after-superagent-skill-menu.png`（本分支）；同一 1680×1000 视口、en-US、占位模型、`/eng-to-` 查询；基线没有该行，改后出现并带 user-only 标记。清单路径只在技能正文与文档中，不改变 `/` 菜单渲染，因此截图无需重拍；正文中的路径由新增的回归用例断言。 |

## 5. 已知限制与后续

- 本切片只有清单格式与技能正文；读取清单、导入建单与依赖门在切片 2/3。
- 正文把清单固定写到 `docs/specs/<feature>/superagent.yml`；尚未提供路径配置。
- 清单字段的校验由后续解析器实现；当前由技能正文约束，provider 只校验 SKILL.md 自身的 frontmatter。
- 技能正文仅英文；本地化需求通过本地同名副本覆盖。

## 6. 复查记录

- 提交前自审：`git diff --cached --check`、只提交本工单预期文件；vendored `eng-*` 无改动；用户专属策略由 provider 用例、四个 profile 组合脚本与 Web 实机截图三处交叉验证。
- 截图取自真实应用：改前从实现 checkout（HEAD 9621269）启动 Web，改后从本工单 worktree 启动 Web；两边都用 `--patch` 关闭启动片头、设置同一占位模型键与同一临时工作区，保证场景一致。

## 7. 复查后修正（Q13 路径）

- 复审指出清单路径与已确认的 Q13 不符：Q13 要求 spec 与交接清单都进版本库，放在 `docs/specs/<feature>/`；`.scratch` 只放临时草稿。原实现把清单写到 `.scratch/<feature>/superagent.yml`。
- 已修正：技能正文的写入路径、`feature` 说明与示例 `spec` 路径改为 `docs/specs/...`，并在 Boundaries 明确“不要把清单写到 `.scratch`”；中英 README 的目录说明与“固定位置”限制同步更新；新增回归用例断言正文写入 `docs/specs/<feature>/superagent.yml` 且不再指导写到 `.scratch`。
- 证据同步：`/` 菜单截图只渲染技能名与描述，不包含清单路径，修正后重跑同一抓图流程得到相同画面（sha256 与修正前一致），因此保留原前后截图；路径正确性由新增用例与提交后的技能正文校验。
