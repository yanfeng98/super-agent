# Agent Note: 将 Three.js 游戏技能包并入 Game Studio 作为其 Web 技术层

Status: implemented

[English](2026-12-12-fuse-the-three-js-game-skills-pack-into-game-studio-as-its-web-craft-layer.md) | 中文

## 问题

`majidmanzarpour/threejs-game-skills` 只能通过按 runner 安装或 checkout 才能被 agent 使用。没有任何东西固定一次运行实际遵循的文本，用户要手工维护副本，离线机器无法依赖它。本仓库已经拥有做游戏的入口——Game Studio，一个包含十九个 workflow、项目与阶段模型、门禁和角色的可选 bundle——但它的 Web 引擎只有一个薄薄的 three.js 起始器，没有任何工艺指导。并入该包会带来三个冲突：包自带的 director 与 Game Studio 的路由重复；它的技能用 `../<skill>` 与 runner 安装根目录寻址同级技能；它面向 three.js ^0.184，而本仓库固定 0.186.1。请求人否决了做游戏的两条并列路线，要求融合后一加一大于二；`dsh-threejs` 是场景复用、技术研究与重建，不是游戏生产。

## 决策

技能包以固定、只读快照的形式并入 `@deepseek-ai/dsh-skill-game-studio`，由第二个 bundled provider 提供，并带自己的上游归属；现有 provider 保留工作室自己的上游。十个条目保留其发布名，并各自声明自己是 Game Studio 内的 Web 技术路线。Game Studio 拥有项目层：阶段、简报与设计文档、生产、评审、QA 计划与阶段门、发布、角色、artifact 与 checkpoint 工具、引擎设置与 Web 起始器。技能包拥有 Web 技术层：作为 Web 工作入口加载的 director、九个专家技能、脚手架、VFX kit、画布检查器与证据校验器。director 从总入口降为技术路线，并把自身阶段映射到工作室的 workflow。该 bundle 保持可选、默认关闭。

## 备选方案

- **由 Game Studio 路由的独立包。** 代价小地保留了包边界，但能力会有两个开关和跨包路由承诺：关掉第二行后，工作室仍会推荐已不存在的条目；而请求人要求的是一体化能力，不是被路由的一对。
- **并入 `dsh-threejs`。** 那条能力负责场景复用、技术研究与重建，没有项目阶段、门禁或角色；让它成为游戏生产入口会让本仓库出现两条游戏路线，并让 Game Studio 的 Web 引擎不知道自己已有的工艺层。
- **保持外部安装。** 改动最小，但没有任何东西固定实际遵循的文本，运行不携带归属，离线机器无法使用，而且重复了本仓库已对场景仓库与图生三维管线否决过的局面。
- **把十个技能合并为一个路由条目。** 一个目录条目而非十个，但会失去每个技能自己的发布名与描述路由，强迫一个过大的常驻正文（加载本应是审慎的上下文决定），并破坏技能包自身的同级引用。

## 后果

一个开关、一份目录、一个归属正确的家族、一个固定的 three.js 基线与一处证据位置；场景、构建与 QA 结论都由同一个启用的 bundle 承载，工作室与技术层不会对项目阶段各说各话。代价是 game studio 包现在承载两棵上游树和两个 provider，并要手工重同步一份随包副本；每次上游更新都要重放六项记录在案的适配；可选 bundle 关闭时技术层不可见；游戏工作与场景工作使用不同的 three.js 固定版本，人在两者间切换会遇到两个版本。
