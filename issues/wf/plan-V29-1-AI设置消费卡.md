# 方案书 · V29-#1 AI 设置消费卡（S-03 seam 注入——存储层升级的价值兑现点）

**开工令**: TA 2026-12-19 17:27「V29」全池拍板——本方案书即开工依据
（段一→段二 Alpha 连做,段三 Bravo;回执照六项必答格式如实披露）。

**性质**: 跨领地（Alpha=crates 装配 / Bravo=desktop UI+命令）——三前置写死,
段序串行 段一→段二→段三。**预估**: 1.5 人日（0.4/0.3/0.8——草案 1 修正:
新增段一 purge+重 probe 两实体）。**开工**: 待 TA 拍板 V29 后发令。

## 零、前提实况（勘察已核——开工不重核）

- `AISettings::load_secret_from/save_secret_to` 生产调用方=**0**（仅测试面）;
  bootstrap L601 `SystemSettings::new()`=默认值 → `cloud_configured()` 恒 false,
  **云 AI 链路整条未激活**——本卡=唯一兑现点（S-03/R-β4 共识）
- `RoutedSecretSealer::probe_or_vault(vault, service, account)` 装配 seam 现成
  （keychain.rs）;core 惰性迁移机器现成（dek-v1→keychain-v1 就地改写幂等）
- 现无 keychain 条目删除径: save_secret_to 显式清空=sealed 写空串,**keychain
  条目残留**（S-03 遗漏——本卡段一补 `purge`）
- keyring 现配 `linux-native`（会话级——R-β4②: 用户感知层=重启静默丢 key）

## 段一 · security+core 三件（Alpha · crates 领地）

### 1a. keyring Linux 后端切 secret-service（R-β4② 硬前置）
- `features = ["apple-native","windows-native","sync-secret-service"]`（去
  linux-native）——GNOME Keyring/KWallet 持久形,重启不丢
- **构建面核**: sync-secret-service 拉 `dbus` 系——CI ubuntu runner 带
  libdbus-1-dev（既有口径）;本机无 -dev（sudo 不可用）→ 执行者核 **dbus
  vendored feature 可行性**（workspace 声明 `dbus = { features=["vendored"] }
  统一_feature 化,源内编 libdbus 仅需 C 编译器）;不可行则 **CI 终证+如实
  披露**,禁止为过本机面回退 linux-native
- Android cfg 排除零变

### 1b. probe 惰性化+按需重 probe（R-β4①）
- `RoutedSecretSealer` 现 probe=装配期一次→会话级锁定;改 **lazy**（首用探测）
  + **unseal 失败且 kc 形→重 probe 重建后端再试一次**（早启 dbus 竞态自愈;
  再败=Err 直透,文档注记「重启恢复」兜底）
- 结构: keychain `Option` 改 interior mutability（RwLock/OnceLock+generation）,
  `seal_alg()` 随之动态（**注意**: core 迁移触发器读 seal_alg——写径 alg 必须
  与实际写入形一致;seal 失败直透不换形不变）
- 测: mock backend 首探失败→unseal 失败触发重探→第二次成功（竞态自愈断言）

### 1c. purge 径（S-03 遗漏）
- core `SecretSealer` trait 加 `fn purge(&self, sealed: &[u8]) -> Result<(), String>`
  默认 no-op（vault 形无外部条目）;`save_secret_to` 显式清空分支: 旧 sealed
  为 kc 形→purge 后再写空串;`RoutedSecretSealer` 覆写: kc 形→keychain.delete
- 测: 清 key 后 mock 条目无残留+sealed 空串+alg 键清除

## 段二 · bootstrap 装配（Alpha · crates 领地）

- `CoreServices` 增 `secret_sealer: Arc<dyn SecretSealer>`（vault+crypto 现成
  装配位 L614 同源——`probe_or_vault` 或 1b lazy 形）
- AI provider 构造前: `AISettings::load_secret_from(&settings_store, None, sealer)`
  取**真实** cloud 配置（SystemSettings::new() 默认值径退役——**仅 AI 段**,
  其余 settings 读径零碰）;store 来源=既有 settings store（CoreServices 现有）
- 迁移副作用如实: 首启即可能就地改写 sealed（dek-v1→kc/legacy 直迁）——S-03
  机器既有,回执记实测

## 段三 · 命令+UI（Bravo · desktop 领地——D-01 纪律消费方）

### 命令（src-tauri）
- `cmd_get_cloud_api_key_status() -> { has_key: bool, alg: String, masked: Option<String> }`
  （**掩码尾 4 位**——全 key 永不回显前端）
- `cmd_set_cloud_api_key(key: String)`（空串=清;走 `save_secret_to`——
  Err 直透 UI 可感: vault 锁定/keychain Err 文案原文）
- 读 status 走 `load_secret_from`（触发惰性迁移——UI 即见 alg 变化）

### UI（AI 设置面板——现无 AI 设置面: 增量面板）
- key 输入（type=password+显隐切换）+保存/清除;状态行: 「已存于**系统钥匙串**」/
  「已存于本地保管库（加密）——系统钥匙串不可用」(**存储形用户可见,不静默**;
  alg 读回驱动三态: kc/vault/未设)
- 无障碍: 状态 role=status;保存失败 role=alert;键盘全程可达
- u02 颜色门禁 0;states.md 合规;vitest 三态+掩码断言（响应含 masked 不含全 key）

## 验收点（回执必答六项）

1. **真消费成立**: `load_secret_from`/`save_secret_to` 生产调用 rg ≥2
   （命令层——S-03 价值兑现,零调用方披露闭环）
2. **持久性三平台（TA 真机）**: macOS/Windows/Linux(secret-service 桌面)
   存 key→**重启应用**→key 仍在;CI headless=vault 降级形（UI 状态行如实显
   「本地保管库」）
3. **R-β4① 自愈**: 单测过（首探失败→重 probe 成功）+启动竞态场景文档注记
4. **purge**: 清 key 后 keychain 条目无残留（三平台 TA 顺带核: macOS
   `security find-generic-password` 查无）
5. **安全不变量**: store 内零明文子串（core 测）;前端响应零全 key（vitest
   掩码断言）;锁态/keychain Err 可感非静默
6. CI 14/14+desktop-check;mobile 侧 AI key 入口**不在本卡**（另卡——如实披露）

## 停手边界（五条）

- seal 算法/alg 值域/迁移机器零改（S-03 既有即用）
- mobile-ffi/mobile UI 零碰（移动 AI 入口另卡）
- 非 AI 段 settings 读径零碰（SystemSettings::new() 退役仅 AI 段）
- 不做 keychain 条目迁移/导出工具;不做多 key 槽位
- 布局重设计禁（AI 面板为增量;U 系视觉零变口径）

## 领地与串行

段一→段二 Alpha（crates）;段三 Bravo（desktop）——段三依赖段二 exposed
sealer+trait purge;段一段二可同人连做。Leo 整合验收（CI+六项必答核对）。
