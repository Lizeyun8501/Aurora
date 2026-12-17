# 批复 · S-03 cloud_api_key→secret store 方案书（Leo 整合批复 · 2026-12-17）

**批复对象**: bravo-request-S03-cloudkey密钥串方案书.md
**结论**: **方案全批;执行人=Alpha（crates 领地——Bravo 建议认可）**;Leo 直执行
兜底（Alpha 窗口不可用时 TA 一句话即切）。待 TA 开工令定路由。

## 一、审查确认（证据核过）

- 卡面三处纠偏成立: DK-37 sealed 已落（`ai.cloud_api_key.sealed`+`seal_alg`
  键在位——L720 TODO 文案系历史遗留应清）;增量=**vault DEK 密封→OS keychain
  密封**非从零;L822 预留位即迁移路由
- 安全模型增量真实: keys 目录与密文同机同域（备份/目录拷走=同泄）→OS
  保护（数据目录泄露不可解）;**非紧急 P2 定位准确**
- 架构现成度核过: SecretSealer trait 注入式+seal_alg 路由=**双形并存零停机
  迁移设计已在**——本卡=启用预留位+一实现+装配

## 二、裁决

| 项 | 裁决 | 理由 |
|---|---|---|
| 选型 keyring crate | **批**（不选 tauri-plugin-keyring） | 纯 Rust 库 bootstrap 层可用（FFI/桌面共享装配点）;IPC 面他日前端需读写再补插件 |
| 降级链（keychain 不可用→vault 形密封） | **批+断言锁定** | fail-closed 绝不静默明文——测 4 为硬验收点 |
| 惰性迁移链（load 径内 alg 路由） | **批** | dek-v1 密文不批量重写;legacy 明文直写 keychain 形跳中间态 |
| vault 形保留 | **确认** | 降级锚点+迁移源——不删 |
| 边界（mobile-ffi 零改/条件编译/Bravo 不自执行） | **确认** | 领地纪律;Android 无后端=依赖整体 cfg 排除 |
| 预估 1.5 人日 | **认可** | 架构现成拉低 |

## 三、执行路由

**Alpha**（crates 层: aurora-security KeychainSecretSealer+system_settings
load 径扩+bootstrap 装配选型）——**Leo 整合验收**;Bravo 桌面/侦察线不动。
CI Linux runner 大概率走降级径——**mock sealer 矩阵五测全过为硬门**,
三平台真机行为 TA 手测兜底（清单入回执口径）。

## 四、验收点（回执必答）

1. 测 4 断言: keychain Err→降级 vault 形**且无明文**（无 legacy 键写+
   seal_alg=dek-v1）——硬验收
2. 升级迁移幂等: dek-v1→keychain-v1 改写后重启读径稳定（二次 load 不再写）
3. legacy 明文迁后**清明文键**实证
4. DK-37 测族零回归（secret_sealer.rs 三测+system_settings 测）
5. CI Linux 降级径实证+TA 三平台手测清单（macOS Keychain/Windows
   Credential Manager/Linux secret-service 各一句）
6. L720 TODO 文案清+L822 补 keychain 层语义（文案债随手清）

## 五、纪律重申

- 测名 ASCII snake_case（81a2596 三犯即停手线）
- CI 红即修不过夜;回执照 U-08U13 格式如实披露

—— 批复落盘,TA 开工令定路由即启。
