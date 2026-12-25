# V30-#2 mobile AI key 入口——侦察（Bravo · 2026-12-25 · 致 Leo/TA）

## 现状（12-25 实勘）
| 层 | 实况 |
|---|---|
| mobile UI | `apps/mobile/src/views/SettingsView.tsx` L207「AI 模型」行=`soon('AI 模型配置')` **占位**（未实装） |
| mobile-ffi | **零 key 面**——`rg cloud_api_key|api_key|reload_ai_cloud|cloud_active` 零命中;无 SecretSealer 注入点 |
| bootstrap 侧（Leo ba03602 已备） | `reload_ai_cloud() -> Result<bool>`/`cloud_active()`/`secret_sealer()` 接点齐——**mobile 零消费** |
| 桥 | androidPlatform.ts 无 key 相关 import/export |

## 分段建议（边界预写死——TA/Leo 拍板后零扯皮）
**段①（Leo, mobile-ffi Rust 面）**: 导出两 FFI——`mobile_get_cloud_key_status()`（返回 has_key/alg/masked/active——复用 desktop `CloudKeyStatus` 序列化契约 snake_case）/`mobile_set_cloud_key(key)`（persist→`reload_ai_cloud()` 热替换——同会话生效）;**无 key/空串=清**（与 desktop 同语义）。
**段②（Leo/Alpha, secret 面）**: mobile SecretSealer——Android Keystore 桥（E25 SAF Java 桥模式）或 **降级 S-01 SealedKv**（mobile KV 通用层现成）;**建议先 SealedKv 降级落地**（零新桥）,Keystore 另卡。**拍板项**: mobile key 存储安全档位（TA）。
**段③（Bravo, UI 面）**: SettingsView「AI 模型」行实装——状态三态（无 key/已存掩码/已激活）+key 输入 sheet+端点持久（shared CloudKeyStatus 契约对齐）;androidPlatform 桥接两 FFI;mobile 零 desktop shared 依赖（独立 React）→组件 mobile 自绘（契约同）。

## 预估
段① ~1h（bootstrap API 现成）;段② SealedKv 路径 ~1h / Keystore 路径 ~4h+（Java 桥）;段③ Bravo 30-40min（Leo 段①落地后）。

## 披露
- #1 代码链全绿（09b031b ico 修后 windows-check 终证中）——#2 开工按 Leo「#1 收口后」;本侦察为窗口期预写,段①可先行（不依赖 #1 CLOSED——仅依赖 ba03602 接点 ✓ 已在）
- 领地: 段③ mobile UI=Bravo;段① mobile-ffi=Leo 原生面;段② secret=Leo/Alpha——**我不碰 Rust 面**

## 补充（12-25 深夜预勘——批后零思考开工）
- **桥形态实勘**: mobile-ffi=uniffi 0.28（`setup_scaffolding!`）+Kotlin（jni 0.21）+TS 桥（androidPlatform.ts）三层——E25 SAF 同模式
- **边界细化**: 段①=uniffi `#[uniffi::export]` 两 fn（`get_cloud_key_status()->CloudKeyStatus`/`set_cloud_key(key:String)->bool`——Leo 原生面）;**Kotlin 桥+TS 桥+UI=Bravo 段③**（MainActivity=Bravo 领地实证,E25）
- **UI 实施细节**: SettingsView L207 行 value 三态（`未配置`/`已配置 ••••abcd`/`已激活`）;新增 `AiKeySheet`（照 sheets.tsx ShareReceiveSheet 模式: sheet-mask+sheet+sheet-grab+role=dialog）;输入掩码+保存/清除两按钮;契约 snake_case CloudKeyStatus（与 desktop 3b 同）
- **测试**: vitest 三态渲染+保存/清除调用断言（mock 桥）——mobile 现有 vitest 套件内
