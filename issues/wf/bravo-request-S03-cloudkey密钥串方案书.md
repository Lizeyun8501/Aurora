# 方案书 · S-03 cloud_api_key→secret store（Bravo 侦察 · 2026-12-17）

**缘起**: 卡池 S-03 待任务书（「选型一并定」=方案书先行同 S-02 形态）——
窗口期侦察落盘。**执行面建议: crates 层=Alpha 领地**（security 实现+bootstrap
装配;S-02 Leo 重申「crates 层零碰」纪律——Bravo 仅侦察,不自己动 crates）。

## 一、卡面现况纠偏（起草时信息过时——三处）

| 卡面表述 | 实况（rg 实证） |
|---|---|
| 「system_settings.rs:720/817 过渡态**扁平存**」 | **DK-37 已落 sealed**（L816 起「secret store 语义」注释块: `ai.cloud_api_key.sealed`=vault DEK AES-GCM 密文 base64+`seal_alg`=算法标记+legacy `ai.cloud_api_key` 明文迁移读回退）——**主径已非明文**;L720 TODO 文案=DK-37 前历史遗留（应清） |
| 「→系统钥匙串」=从零建 secret store | **增量=vault DEK 密封 → OS keychain 密封**（安全模型升级——见二）;非从零 |
| 「过渡文案清」 | L720 TODO+L822 「dek-v1 为未来换算法留位」→补 keychain 层语义（DK-37 预留即此） |

## 二、安全模型分析（为何升 keychain）

| 层 | 现状（DK-37 vault） | 目标（keychain） |
|---|---|---|
| 静态加密 | ✓ AES-GCM | ✓ |
| 密钥保管 | **本地 keys 目录文件**（与密文同机同域——备份/目录拷走=密钥密文同泄） | **OS 保护**（macOS Keychain/Windows Credential Manager/Linux secret-service——系统级访问控制+可选硬件） |
| 威胁面 | 数据目录整体泄露→可解 | 数据目录泄露**不可解**（key 不在目录内） |

**结论**: 增量价值真实（数据目录泄露场景）——但**非紧急**（现状已非明文——
P2 合理）。

## 三、架构现成度（DK-37 预留=本卡设计已半成）

- `SecretSealer` trait（L827: seal/unseal——Send+Sync）——VaultSecretSealer 一实现
- `AISettings::load_secret_from(store, ws, sealer)`——sealer **注入式**
- `ai.cloud_api_key.seal_alg` 键=「为未来换算法留位」——**即迁移路由**:
  值 "dek-v1"→vault unseal;新增 "keychain-v1"→keychain unseal。
  **双形并存按 alg 路由**——零停机迁移设计已在。

## 四、选型（卡面要求一并定）

| 项 | tauri-plugin-keyring | keyring crate（建议✓） |
|---|---|---|
| 层 | Tauri 插件（前端/IPC 面） | 纯 Rust 库直依 |
| 后端 | 同 keyring 底层 | macOS/Windows/Linux secret-service |
| 适用面 | 仅桌面 Tauri | **bootstrap 层可用**（FFI/桌面共享装配点——mobile 条件编译降级） |
| 结论 | 若需前端 JS 侧读写再加 | **sealer 实现层选它**（SecretSealer 实现不涉 IPC——纯 Rust 最小面） |

**降级链（fail-closed 纪律——不静默明文）**: keychain 不可用（Linux headless
无 secret-service/Android 无后端/Err）→**降级=仍 sealed（vault 形,seal_alg=
dek-v1）**——安全等价现状;下次 keychain 可用时 load 径惰性升级迁移。
**绝不**降级明文。

## 五、迁移链（惰性——load_secret_from 内扩,DK-37 同型）

```
读径: seal_alg == "keychain-v1" → keychain.unseal（Err→显式 Crypto Err,不试明文）
      seal_alg == "dek-v1"     → vault.unseal → 若 keychain 可用: 重 seal 写回
                                   keychain 形+alg 改 keychain-v1（升级迁移）
      无 sealed 键（legacy 明文 ai.cloud_api_key）→ 读明文 → 直接写 keychain
                                   形（跳 vault 中间态）+清明文 legacy 键
      （现状 legacy→vault 迁移径改道 legacy→keychain）
写径（set_secret）: keychain 可用→keychain 形;否则 vault 形（seal_alg 同步）
```

## 六、边界预写死

- **执行面: crates 层（aurora-security KeychainSecretSealer+system_settings
  load 径扩+bootstrap sealer 装配选型）=Alpha 领地**——Bravo 不自执行;mobile
  ffi 零改（装配继承+条件编译降级）
- **seal_alg 新值 "keychain-v1"**（预留位启用——非新机制）
- vault 形**保留**（降级+迁移源——不删）;dek-v1 密文不批量重写（惰性）
- **绝不静默明文降级**（测试断言锁定）
- keyring 依赖: Cargo 三平台 cfg——**Linux 无 secret-service=运行时 Err→降级**
  （CI Linux runner 大概率降级径——mock sealer 测矩阵+TA 三平台手测兜底）

## 七、测面（mock sealer 矩阵——可链接 crate）
1. keychain-v1 落→keychain.unseal 读
2. dek-v1 落+keychain 可用→升级迁移到 keychain 形（alg 改写+值可读）
3. legacy 明文→keychain 形（vault 中间态跳过——无 sealed 写）
4. keychain Err→**降级 vault 形且无明文**（断言: 无 legacy 键写+seal_alg=dek-v1）
5. 现有 DK-37 测全族零回归（secret_sealer.rs 三测+system_settings 测）

## 八、预估
**1.5 人日**（依赖引入+sealer 实现 ~60 行+load 径扩 ~40 行+bootstrap 装配
~15 行+测 5+CI 三平台观察）——卡面估 2 人日相近（架构现成拉低）。

## 九、请求
Leo/Alpha 批方案+定执行人（建议 Alpha——crates 领地）;批复即派单零等待。
