## Summary

核查已合并的「移除来源许可可用性声明要求」（b294af395d）并修复附属许可参数在两条辅助脚本中的静默失效问题。

### Smallest view

- `threejs_3d_asset.py`：`write_asset_provenance` 在提供 `--asset-license-url`、`--asset-license-notes` 或 `--asset-license-verified` 却没有 `--asset-license` 时抛出 `TripoError("--asset-license is required when license metadata is supplied", "invalid_input")`，同时覆盖 `record` 与下载两条路径；不再静默丢弃显式提供的许可元数据。
- `probe_glb.py`：`_provenance_from_flags` 同样拒绝无 `--license` 的 `--license-url`、`--license-notes`、`--license-verified`，移除 `"name": args.license or ""` 空名称回退，并将 `args.license_verified` 纳入 provenance 标志集合；许可元数据本身仍完全可选。
- 文档与测试：对齐 3D 生成器 `SKILL.md`、GLB 路线 `grimoire/scripts.md` 与 `grimoire/build/python_threejs_render_bridge.md` 排版，更新中英 README 第 35 条并重录 `README.i18n.yaml`；新增 `test_asset_provenance.py`（1 个）与 `threejs-source-record.spec.ts`（1 个）回归测试，`test_suite_integrity.py` 最低收集数 1688 → 1689。

## Evidence

**Not applicable:** 仅修改 Python 脚本、Vitest 测试与 Markdown 技能文档，无客户端组件、路由、主题或渲染状态变更，Before/After 视觉对比不适用。

- 复现的集成缺陷：仅传 `--license-url` 时 `probe_glb.py` 返回 0 并写出 `license: {"name": "", "verified": false, "url": ...}`；仅传 `--asset-license-url`/`--asset-license-notes`/`--asset-license-verified` 时 `threejs_3d_asset.py record` 返回 0 且 sidecar 不含 `license`。修复后两者分别返回 2 与 1 并给出 `--license is required when license metadata is supplied` / `--asset-license is required when license metadata is supplied`。
- 从 `packages/skill/skill-threejs/assets/dsh-img2threejs` 运行：`PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s forge/tests` — `Ran 1652 tests in 100.453s`，`OK (skipped=63)`；发现阶段收集 1689 个测试且无导入失败。
- `vitest run` 运行 `packages/skill/skill-game-studio/tests/{threejs-source-record,threejs-craft,corrections,implementation-kit,skill-bodies}.spec.ts` — 5 个文件、33 个测试通过。
- `node packages/skill/skill-game-studio/scripts/generate-craft-record.mjs --check` 通过（10 vendored skills, 77 shipped files）；`verify-translation-pairing`（两个 README 对）、`verify-doc-budgets`、`verify-md-wrap`、`git diff --check` 与 pre-commit 钩子均通过；`verify-concrete-terms` 仅报告既有基线违规。

## Merge Danger

**Door:** two-way. 无运行时依赖、会话格式、wire protocol 或公开 API 变更；移除该提交即恢复附属许可参数的静默丢弃与空名称记录。

**Blast Radius:** 完全不带许可元数据的生成网格来源记录与交付 spec 仍按原样通过校验。显式传入 `--asset-license-url`、`--asset-license-notes`、`--asset-license-verified`（`probe_glb.py` 为 `--license-url`、`--license-notes`、`--license-verified`）的调用方现在必须同时给出 `--asset-license` / `--license`；此前这些参数会被静默忽略或写入 `name` 为空的 `license` 对象。已有含许可名称或不含许可的 sidecar 不受影响。
