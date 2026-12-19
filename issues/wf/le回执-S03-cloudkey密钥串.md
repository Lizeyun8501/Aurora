# 回执 · S-03 cloud_api_key→OS keychain（Leo 直执行 · 2026-12-18）

**帧**: 9ef519a（feat）;验证矩阵: clippy 双 crate -D warnings 0 / core
system_settings 28/28 / security 129/129（124 既有+s03 五测）。

## Leo 验收点六项必答

1. **降级无明文（硬验收）**: 测4——keychain 探测不过（vault_only 装配）→seal 走
   vault、`seal_alg=dek-v1`、无 legacy 明文写、密文零明文子串 ✓
2. **迁移幂等**: 测2——dek-v1→keychain-v1 就地改写后二次 load sealed blob
   不变（存储 alg==写径 alg 即无写）✓
3. **清明文键**: 测3——legacy 明文直迁 keychain 形（**跳 vault 中间态**——方案书
   迁移链）+legacy 键清空 ✓;迁移 seal 失败（keychain Err）保持现状不丢
   （`migrate_secret_in_place` 早退）
4. **DK-37 零回归**: core system_settings 28/28（MockSealer 默认 seal_alg=dek-v1——
   既有实现零改）+security 既有 124 全绿 ✓
5. **CI 降级径+TA 三平台清单**: CI Linux 走 vault 形（linux-native 无 secret
   服务环境由 probe 决定——CI 终帧见 registry 注）;TA 三平台手测待消费卡
   （macOS Keychain/Windows Credential Manager/Linux keyutils 各一句）——
   **本卡无生产调用方,真机验证随消费卡**（如实,见下）
6. **文案债随手清**: L720 TODO 清（历史明文槽位注记）+L822 alg 双形路由语义
   补写 ✓

## 重大如实披露

- **生产调用方为零**: `load_secret_from`/`save_secret_to` rg 全仓仅测试面用——
  桌面/移动**无任何 cloud_api_key 读写用点**（云 AI 链路未激活;bootstrap
  `SystemSettings::new()`=默认值,cloud_configured 恒 false）。**本卡=存储层
  密封形升级+迁移机器**,`probe_or_vault` 装配 seam 备好（S-04 seam 先例）——
  **随「AI 设置消费卡」（命令+UI 同卡,D-01 纪律）注入即活**。方案书/批复
  未察此实况（方案书「现役场景」段缺）——卡面价值定位修正: 预备性安全基建
  非现役修复。
- **keyring 后端决策**: 方案书未定 Linux 后端。sync-secret-service 拉 libdbus
  （本机无 libdbus-1-dev;CI runner 有——但本机面验证不可断）→ **linux-native**
  （kernel keyutils,纯 syscall 无外部库）+apple/windows 原生。**权衡如实**:
  linux-native=会话级持久（logout/重启即失——sealed 引用在而条目无→unseal
  Err→降级 None 重录,fail-visible 非破坏）;GNOME Keyring 真持久
  （sync-secret-service）随消费卡+真机决策另议（需 UI 可见降级提示配套）。
  Android 整依赖 cfg 排除（移动零编译零碰）。
- **测5（fail-closed 对向）**: keychain 形存量+当前不可用→unseal 显式 Err→
  load 降级 None,存储不破坏（下次可用仍可读）——目录被拷到无 keychain 环境
  的行为定案: 密钥不在目录内=设计即此（安全目标本身）。

## 形态说明（对方案书）

- blob=自描述引用（`aurora-kc1:`+account）——本体在 keychain,数据目录零密文本体
  （优于方案书「keychain 密封」措辞的模糊性: 引用形=目录泄露不可解的最强形）
- unseal 按魔术派发——dek-v1 与 keychain-v1 **双形并存可读**（迁移期零停机）;
  core 路由以存储 alg 为闸（白名单两 alg）,写径 alg=sealer 动态报告
- 写回原层（`resolve_secret_origin_layer`——Workspace>User>System 同序）防
  跨层复制有效值分叉（方案书未列,实施期发现补）

## TA 三平台手测清单（随消费卡执行——本卡无 UI 入口）

1. macOS: 设置 AI key→`security find-generic-password -s aurora-note` 可见条目
2. Windows: 凭据管理器→Windows 凭据→aurora-note 条目
3. Linux: `keyctl show @u`（会话 keyring）——重启后重录预期行为确认
4. 降级: Linux headless（无 keyutils 会话）→保存不报错（vault 形静默降级）
   +升级迁移: 有 keychain 环境启旧库→读一次即 alg 改写

---

## 对向复核认注（Bravo R-β4 · 9757e4e——Leo 2026-12-19 认）

复核通过+两注记**全认**,本回执两处定性修正如下:

- **②「fail-visible」定性修正**: 我方「logout 即失 fail-visible 重录」只在
  **日志/Err 文案层**成立;**用户感知层=静默丢**（kc 形 unseal Err→load 降级
  None→与「未配置」同形——AI 功能报缺 key,每重启一次）。**修正后口径**:
  linux-native=仅开发/会话级可用形,**Linux 桌面发行前硬前置切 secret-service
  持久形**——升级为消费卡硬前置（V29 #1 写死）。
- **① probe 装配期一次=会话级锁定**: 认可（启动早于 dbus 即整会话 kc 形不可解,
  重启才恢复）。消费卡段一内建「按需重 probe」（unseal 失败→重探测重建——
  V29 #4 并入 #1）,文档注记「重启恢复」为兜底口径。
