---
kind: upgrade-guide
description: "@deepseek-ai/dsh-skill-img2threejs 包被移除；它的 dsh-img2threejs 条目改由 @deepseek-ai/dsh-skill-threejs 提供。"
---

# `@deepseek-ai/dsh-skill-img2threejs` 改为 `@deepseek-ai/dsh-skill-threejs` 的 `dsh-img2threejs` 条目

[English](guide.md) | 中文

## 变更

在 0.2.3-alpha.3 中，图片转 3D 重建技能由 `@deepseek-ai/dsh-skill-img2threejs` 提供，以 `skill-img2threejs` 行挂载，并从该包的 `assets/` 目录读取资产。该包已被移除：同一份技能目录现在随 [`@deepseek-ai/dsh-skill-threejs`](../../../../packages/skill/skill-threejs/README.zh.md) 放在 `assets/dsh-img2threejs/`，Web bundle 改挂该包的 `skill-threejs` 行。目录条目 `dsh-img2threejs`、它的描述、`img2threejs/img2threejs` 归属，以及随包管线、插件 home、GLB 路线与套件都不变。

受影响：点名 `@deepseek-ai/dsh-skill-img2threejs` 或修改 `skill-img2threejs` 行的 `cordis.yml`、profile patch、overlay、agent preset 与 `package.json`／import，升级后都不再解析。

## 迁移

1. 在每个 `cordis.yml`、`cordis.patch.yml`、overlay 与 `package.json`（包括 `$DSH_HOME/profiles/<profile>/cordis.patch.yml`）中替换包名：

   ```yaml
   - id: skill-threejs
     name: '@deepseek-ai/dsh-skill-threejs'
   ```

2. 把原先针对 `id: skill-img2threejs` 的补丁行改为 `id: skill-threejs`。该行同时发布 `dsh-threejs` 路由、随包场景与 `dsh-img2threejs`，因此 `disabled: true` 撤下的是整个 three.js 能力，而不只是重建。
3. 配置了 `assetRoot` 的，把它指向新包的 `assets/` 目录，即包含 `dsh-threejs` 与 `dsh-img2threejs` 的那一个。
4. 用 `dsh --profile <profile> --dump-config` 确认出现 `skill-threejs` 行、没有任何行点名 `@deepseek-ai/dsh-skill-img2threejs`，再在新会话里加载 `/dsh-img2threejs`，确认正文给出的基目录位于 `packages/skill/skill-threejs/assets/` 内。
