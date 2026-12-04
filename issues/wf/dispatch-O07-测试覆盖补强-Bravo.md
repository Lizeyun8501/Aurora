# 派单任务书 · O-07——测试覆盖补强（migration/mobile-ffi/desktop 边界）（Bravo）

**派单**: Leo · 2026-12-04 · **卡号**: O-07（41 卡总表 L61;注册表批次三 P1/10 人日;依赖 O-01 ✅ CLOSED 4012900/4390d20）
**推进序**: ①dk02_s2 ✅→②F-01 尾段 ✅（8b6b838 注册表 CLOSED）→**③ O-07（本卡,批次三首卡）**

---

## 1. 前置对账（开工令第一步——必做）

1. `git fetch origin && git log --oneline HEAD..origin/main`——基线帧链
   5368386→8b6b838→**cd6daa0**（Leo dk02_s2-audit CI 终证补记）;回执注明基线帧 hash。
2. CI 口径: **14/14 全绿已常态化**（dk02_s2 基线红口径作废——**Test 再红即真回归**,
   不得挂基线账,立即停手报 Leo 联查）。
3. 测试纪律（案录教训）: 种子动态 today;结构体夹具用 `..Default::default()` 或
   全字段显式——**E0063 rebase 撞车三例实证**（NoteRecord 增 workspace 字段撞
   字面构造;auto-merge 成功≠语义无损）;blocks sqlite 夹具须
   `apply_blocks_schema_for_tests(&conn)`。

## 2. 现状盘点（Leo 已核,2026-12-04）

| 域 | 现状 | 缺口方向 |
|---|---|---|
| **migration** | 8 测（v1×1+tests_v2×7: schema 存在性/默认值/回填/索引/v5/v6） | **失败注入/回滚边界零覆盖**（MigrationError/Exec 路径）;跨版本升级链 v1→v6 全程路径 |
| **mobile-ffi** | 31 测（trash 5 段/发布 4 命令/c13 附件 4 测/today 统计链较厚） | 函数面审计后补——错误码透传/降级模式（blocks=None 内存降级）/list/filter 边界;**不预断言,先审计再补** |
| **desktop** | 23 命令文件,**13 个零测**: ai/attachment/backup/block_ref/calendar/collection/import/lib/main/palette/plugin/sync/wiki;~10 文件带测（todo/tag/export/share/backlink 等） | 零测 13 文件的**纯函数段**优先（命令薄壳+纯逻辑拆分测试——照 todo_commands 数据链模式）;避免测 GTK/UI 面 |
| **coverage** | coverage.yml 周基线 llvm-cov,门禁 enforce 未启用（B-05 待数字稳定+评审） | 本卡首跑基线落数字;enforce 启用与否**交裁决,不擅自启用** |

## 3. 任务分段（建议四段 commit）

- **段① migration 失败面**: 失败注入（坏 SQL/权限/坏库）→ MigrationError 传播;
  跨版本链 v1→v6 直达路径;v1→v2 增量路径回归。
- **段② desktop 零测 13 文件**: 纯函数段补测优先级=命令暴露面广者先行
  （calendar/collection/import/backup/attachment 五件先）;lib/main 薄壳可豁免
  （登记不测理由）;wiki/palette/plugin/sync/ai/block_ref 随后。
- **段③ mobile-ffi 审计+补厚**: 先函数面→测试矩阵 diff 落档,再补缺口
  （错误码透传/降级模式边界优先）。
- **段④ coverage 基线落档**: 手动 workflow_dispatch 或 CI artifact 取数;
  三域行级数字表入回执+enforce 建议（不启用）。

## 4. DoD

- 三域新测全绿;**CI 14/14 保持全绿**;
- 覆盖率数字首落档（migration/mobile-ffi/desktop 三域）;
- **纯测试新增,零产品行为改动**——发现真产品 bug **停手登记**（快修卡另立,
  本卡不夹带修复;域隔离纪律）。

## 5. 护栏与禁区

- **禁区**: 核心写路径/事件字典 41 冻结面/trash 面语义（dk02_s2+audit 刚收口,
  trash:**/软删链**零触碰）;测试辅助函数放 `#[cfg(test)]` 模块内;
- F-01 尾段新落面（share_commands publish 四命令/workspace KV）——测可加,
  **实现零改动**;
- 长命令 <250s/轮分段跑（504 教训）;504/断连→立即 commit 锚定;
  push 前查 `git config core.sshCommand`。

## 6. 停手边界

- coverage 门禁 enforce 启用——数字+评审交裁决（Leo/用户拍板）;
- E2E UI 链/竞品实测——不在本卡;
- 真产品 bug——登记快修卡,不夹带。

## 7. 回执要求

`issues/wf/bravo-O07-测试覆盖-回执.md`:四段 commit 锚+DoD 逐项+**三域覆盖率
数字表**+CI 终态（check-runs 结论）;CARD-REGISTRY O-07 行 CLOSED 回写。
