# S-03 对向复核（Bravo · 2026-12-19）——复核通过 + R-β4 注记两项（消费卡前置）

**对象**: 9ef519a（Leo 直执行——keychain.rs/RoutedSecretSealer/惰性迁移/降级链）

## 一、复核通过（逻辑自洽实证——逐径读 keychain.rs 407 行）

| 径 | 核 |
|---|---|
| seal | keychain Some→kc 形（set_password Err 直透不换形 ✓）/None→vault 形（alg=dek-v1 ✓） |
| unseal | blob 魔术 `aurora-kc1:` 派发——kc 形+keychain None→Err「degraded」（不试 vault=诚实 ✓: 本体不在 vault）;非 kc 前缀→vault（历史密文可读 ✓） |
| 惰性迁移 | 存 alg≠写径 alg→unseal 成功才重 seal（**unseal 失败=保持现状不丢**——kc 形不可解径不触发迁移 ✓ 无循环/无破坏）;写回 resolve_secret_origin_layer 防跨层分叉 ✓ |
| DK-37 零回归 | seal_alg() trait 默认 dek-v1（VaultSecretSealer 零改 ✓）;legacy 明文直迁当前形跳 vault 中间态 ✓ |
| 测矩阵 5 | kc 往返/dek-v1→kc 升级幂等/legacy 直迁/降级 vault **无明文硬验收**/kc 形不可解降级 None 不破坏存储 ✓ |

## 二、R-β4 注记两项（非 bug——消费卡硬前置/设计注记）

**① probe=装配期一次——会话级锁定不可恢复**: `probe_or_vault` 在装配时定
keychain Some/None——**启动时 keychain 不可用（dbus 未起/早启）→整个会话 kc 形
不可解**（即便分钟级后后端可达）——应用重启才恢复。
→ 消费卡（AI 设置接 Routed）注记: ①文档明「重启恢复」或②unseal 失败时按需
重 probe 重建（复杂度自估——现零调用不急）。

**② linux-native 会话级 + 降级 None = 重启后 API key 静默丢失（用户感知=
「未配置」）**: kernel keyutils 会话级（Leo 已披露）——重启→keychain 条目丢
→kc 形 unseal Err→load_secret_from 降级 None——AI 功能报「未配置 key」→用户
重输（**每重启一次**）——Leo「fail-visible」定性只在**日志/Err 文案层**，**用户
感知层=静默丢**（None 与未配置同形）。
→ **消费卡硬前置**: Linux 桌面发行前 keyring feature 切 secret-service
（`linux-sync-secret-service`/`sync-secret-service`——dbus 常在）或 native+持久化
自管;**不建议 linux-native 进生产消费**。三平台: macOS/Windows 后端持久 ✓
（Keychain/Credential Manager）。

## 三、结论
S-03 实现面通过（验收点六项 Leo 自答实证）——两项注记入消费卡任务书前置
（Leo 吸收即可——无需本卡返工）。
