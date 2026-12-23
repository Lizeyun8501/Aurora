# 回执 · V29-#1 AI 设置消费卡——段一/段二（Leo 兜底直做 · 2026-12-22）

**开工依据**: TA 12-21 17:52 拍板选项 2（Alpha 缺位 >44h——Leo 兜底段一→段二;
Bravo 开工令 789948a 迁移重发）。**范围**: crates 侧三件+装配（方案书 plan-V29-1）;
段三 3b 接线=Bravo（接点见末节）。

## 一、交付（feat 帧 + 接点帧）

| 段 | 实体 | 文件 |
|---|---|---|
| 1a | keyring Linux 后端 `linux-native`→`sync-secret-service`（+dbus 0.9.12/dbus-secret-service 4.1.0/libdbus-sys;−linux-keyutils） | aurora-security/Cargo.toml + Cargo.lock |
| 1b | `RoutedSecretSealer` 惰性探测+按需重 probe（R-β4①）: `KcState{Unknown,Available,Unavailable}`+`KcFactory` 注入 seam;构造零探测/首用才探;Unavailable **写径不重试**;**unseal kc 形失败径强制重 probe**（早启 dbus 竞态=会话内自愈,免重启）;`probe_or_vault` 签名跨 cfg 对齐 | keychain.rs |
| 1c | `SecretSealer::purge` 默认 no-op+`KeychainSecretSealer::purge`+Routed purge 派发;`save_secret_to` 清空分支: **有效 kc 形条目 purge**+**跨层清空**（防下层旧值复活）;purge Err=warn 不阻断 | system_settings.rs |
| 二 | `BootedApp.secret_sealer`（单实例长存,KcState 会话内一致）+**AI secret 设置 KV 持久视图**（`settings:ai.cloud_api_key.sealed/.seal_alg`——全仓此前**无生产级持久 SettingsStore**: 纯内存 HashMap,desktop 零实例;与 Bravo 侦察实况一致）: `hydrate_secret_settings`/`persist_secret_settings(_blocking)`;启动读回→provider 构造取真实 key（默认值径仅此键退役）+惰性迁移写回 | bootstrap lib.rs |

## 二、验证矩阵

- **clippy `--all-targets -D warnings`**: core 0 / security+bootstrap 0（security 本机走
  keyring `vendored` 源内编——**仅本机验证面,提交前移除,不入生产 feature**;CI 用
  系统 libdbus-1-dev）
- **fmt** 0 ×3 crate
- **security lib 132 passed**（S-03 既有 5 测零回归+新 3: lazy 首探后缓存/竞态
  自愈（首探失败→写径 vault 不重试→unseal kc 形重探 2 次败→后端就绪再读成功,
  无需重启）/purge 三径）
- **core lib**: 全量 564 passed + 新 2 测（全量跑时抓出新测自身断言红——见披露①,
  修后定向 2/2 过;全量终证交 CI Test(stable)）
- **bootstrap 往返测**（hydrate↔persist 跨「重启」读回+清空=空串持久+零明文
  不变量+非 UTF-8 视图 Err）: **本机不可链**（bootstrap 测二进制过大——盘红线）
  → **CI Test(stable) 终证**
- **CI**: 段一/二帧 6ace660+接点帧——查后回填

## 三、如实披露（四项）

1. **新测自身断言红（已修）**: 跨层清空首版把 `workspace_id=Some(ws)` 带进 User 层
   写——`SettingsStore` 非 Workspace 层键恒 `(Layer, None)`（`get_effective` 同形;
   带 ws 写=**不可见条目**）。修: 按 origin 层算 ws 分量;bootstrap 水合/回写同步
   去 workspace 参数（AI key=全局键）。**SettingsStore 既有 API 陷阱**（调用方传
   User 层+Some(ws) 即静默写丢）——未改 API（停手边界）,回执登记供后续卡评估。
2. **云 provider 默认仍关**: `cloud_configured()`=三元组门（base_url+key+model）——
   base_url/model **无持久源**（默认 None）,本卡仅 key 真消费;「AI 链路激活」=
   V30 #1（端点持久+门+provider key 运行时刷新——本卡 key 改后 provider 至重启
   才用新 key: 启动期单读）。
3. **运行时改 key 不热替换 provider**（同上——V30 #1）。
4. **mobile 侧零碰**（方案书停手边界——移动 AI 入口另卡）;`mobile-ffi` 不受
   `probe_or_vault` 签名影响（无调用点）。

## 四、清盘实录（SIGBUS 红线纪律）

盘余 308M 时起: registry 解包缓存 1.3G（可重建）/自产测试 exe×4/`/tmp` 陈旧件——
仍不足 → **家族留新 2 口径**清多哈希 rlib 122 文件 2.92G（仅 ≥6h、每家族保留最新
2 个哈希——多哈希=不同 `-p` 子集构建的合法 profile 产物,非孤儿;代价=对应 profile
重建时重编该 crate）。链接清单对账法**两度失效**（花括号组解析错→全员误判,已拦
未删;保守口径 0）——入案: rlib 孤儿判定无廉价可靠法,留新 N+时段为务实解。

## 五、3b 接点（Bravo 10min 闭环——落即通）

```rust
let booted = get_booted()?;                       // 既有（`secret_sealer()` 返 `&Arc<dyn>`——传 `&dyn` 处用 `.as_ref()`）
let store = booted.settings_store().await?;      // ① KV 水合（async 主版;Err=读取失败呈现）
let status = AISettings::load_secret_from(&store, None, booted.secret_sealer().as_ref()); // 惰性迁移在此触发
AISettings { cloud_api_key: (!key.is_empty()).then(|| key), ..AISettings::default() }
    .save_secret_to(&store, SettingsLayer::User, None, booted.secret_sealer().as_ref())?;  // 空=清（purge 在内）
booted.persist_secret_settings(&store).await?;   // ② 写回（Err 透 UI 勿吞）
```
- 掩码契约: `cloud_api_key` 取尾 4 位;`alg`=`store.get_effective(None, "ai.cloud_api_key.seal_alg")`
- 存储形三态驱动 AICloudKeyPanel: `keychain-v1`→系统钥匙串/`dek-v1`→本地保管库
  /未设;读取失败=load 降级 None 时**不可与未设同形**——命令内先判 sealed 非空
  再判 key None→`Err`（静默丢防线）。
- 真消费计数: 段二 `load_secret_from` 生产调用 1（bootstrap 门）+3b 命令 2 → ≥2 达标。

## 六、TA 三平台手测清单（段三 3b 落后随面板）

1. macOS: 面板存 key→`security find-generic-password -s aurora-note -a ai.cloud_api_key`
   可见;**重启应用**→面板仍「已存于系统钥匙串」
2. Windows: 凭据管理器→普通凭据→aurora-note 条目;重启同上
3. Linux 桌面（GNOME Keyring/Seahorse）: 同上;**无 secret-service 环境**（headless/
   SSH）→面板显「本地保管库（加密）」——重启 key 仍在（vault 形持久,非 R-β4② 静默丢）
4. 清除: 面板清除→系统钥匙串条目**消失**（purge 径）+面板回「未设」
5. 早启竞态（可选）: 登录即启应用（dbus 未就绪）→存 key→面板状态行;分钟级后
   重开面板应恢复（会话内自愈,免重启）

## 七、CI 红归因认注+修（12-22，Bravo f07d9e5→Leo a0947f3）

- **真因认**: `hydrate_secret_settings` 首版 sync 壳内建 runtime+`block_on`——
  **任意 runtime 上下文必 panic**（`#[tokio::test]`/tauri async 命令/`bootstrap()`
  在测内 runtime 上下文）；clippy 零征兆、我方本机未链 bootstrap 测=漏网面。
- **修**（Bravo 选项①+③）: **async 主版**（零 runtime 构造）+**线程形阻塞壳**
  （独立线程+临时 runtime,任意上下文零前提——仅启动装配位用）;`BootedApp::settings_store`
  → async。回归测补三（阻塞壳 async 上下文零 panic/三接点 async 真走/seal_alg 值域）。
- **教训**: 「本机不可链的测」= 未验证面——提交信息须标「运行面交 CI」且**首红优先
  自查本机复现**,勿归环境。

## 八、观察项（非本卡改动——顺带实锤,待立卡）

**netwatch vendoring 自 A-02 静默失效**: `[patch.crates-io]` 补丁的是 netwatch **0.19.1**
（relax `windows 0.62.2`/`wmi 0.18` pins——wmi 0.18.4 需 windows-core 0.61.x,ABI 断）;
iroh 1.7.0（A-02,12-13）需 netwatch **0.20.3（registry）**→ lock 现存
`[[patch.unused]] netwatch 0.19.1`——而 0.20.3 **仍 pin `windows = "0.62.2"`+`wmi = "0.18"`**
（源 Cargo.toml L212/L224 实读）→ **Windows 编译面原病回归**（Linux CI cfg 不编
=不触发,绿不影响）。建议 V30 候选: vendoring 重定 0.20.3（同款 relax 两 pin）+
Windows 交叉 check 实证（`cargo check --target x86_64-pc-windows-msvc`）。

## 九、待办移交

- **CI 终证**: 段一/二+接点帧 Test(stable)（含 bootstrap 往返测+core 全量 566）
- **段三 3b**: Bravo（接点已落）;**V30 #1「AI 链路激活」**: 端点持久+门+运行时 key 刷新
- **SettingsStore 层键陷阱**（披露①）: 评估卡——API 层加断言或 ws 归一
