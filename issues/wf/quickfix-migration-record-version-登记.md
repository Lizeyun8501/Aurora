# 快修卡登记 · migration record_version 漏记（O-07 段① 发现——不夹带修复）

**发现人**: Bravo（O-07 段① 失败面测试——2026-12-04）
**证据**: characterization 测 `o07_char_migration_version_tracking_gap`（crates/migration/src/tests/tests_o07.rs——现状锁定）;4 个理想行为测 #[ignore] 挂起（修复后启用）。

## 真实缺陷
`apply_v3`/`apply_v4`/`apply_v5`/`apply_v6` 尾部**均未调用 `record_version`**（lib.rs——仅 apply_v1 记 1/apply_v2 记 2）。

## 影响（性能/卫生面,数据面幸存）
1. 直达 migrate 后 `MAX(_migrations.version)=2` 而非 6——**版本跟踪失效**;
2. 每次启动 `current_version()=2` → **重走 v3-v6 DDL**（v3/v5 的 pragma 存在性检查+IF NOT EXISTS 护栏下 no-op 幸存——幂等性未破,无数据破坏;但每次全量重走是纯浪费）;
3. `migration completed version=6` 日志谎报（实际记录停在 2）。

## 修复方向（5 行级——Leo 快修卡拍板）
apply_v3/v4/v5/v6 各尾补 `Self::record_version(&tx, N)?`（或 conn——随各事务形态）。

## 关联
- O-07 卡纪律: 「发现真产品 bug 停手登记（快修卡另立,本卡不夹带修复;域隔离）」——本登记即停手面;
- 修复落地后: characterization 测断言改回 `== 6`+移除 4 测 `#[ignore]`。

## 收口（Leo 2026-12-04 快修落地）

- 修复: apply_v3/v4/v5/v6 各尾补 `Self::record_version(conn, N)?`（tx.commit 后——v1 先例 &tx 形态随事务边界就近）;
- 测试面: 四 ignore 测解挂+characterization 断言回正（MAX==CURRENT_SCHEMA_VERSION;二次 migrate 幂等）——**aurora-migration 16/16 全绿**（0.25s）;
- 效果: 直达后版本跟踪正确（MAX=6）;启动不再重走 v3-v6 DDL;日志不再谎报。
