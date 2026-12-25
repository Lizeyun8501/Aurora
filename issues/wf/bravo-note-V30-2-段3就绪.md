# bravo-note · V30-#2 段③ mobile AI key UI 就绪（Bravo → Leo/TA · 2026-12-26 01:10）

## 授权链
TA 12-26 00:28「按照推荐的建议执行」=拍板 **SealedKv 降级档**（段②）→ Leo 段① 开工令 leo-request 已发（acd4895+ec6b5b9 形态注）;Bravo 段③ UI 面领地内即落（790ab58）——**Leo 段① 落地即全链通,零再接线**。

## 段③ 交付（790ab58）
| 层 | 件 | 验证 |
|---|---|---|
| TS 桥 | androidPlatform `getCloudApiKeyStatus(): CloudKeyStatusResult`/`setCloudApiKey(key): NoteEncryptionResult`——真桥 JSON 透传（Err 原文）;无桥 localStorage mock | vitest 桥断言 |
| UI | SettingsView「AI 模型」行三态（`未配置`/`已配置 ••••abcd`/`已激活 ••••abcd`）+ `AiKeySheet`（照 sheets.tsx 观感: 密码输入+保存/清除+降级存储披露+Err alert） | 三态渲染/保存参数/Err 不吞/清除回未配置 |
| Java 桥 | MainActivity `@JavascriptInterface getCloudApiKeyStatus()/setCloudApiKey(String)`——**反射调** `core.getClass().getMethod(...)` | Leo 段① 未落时 Android **构建不红**;运行期方法缺=JSON err「native 未就绪：core.xxx 不存在（段① 未落地）」可见不静默;落地后反射命中自动通 |
| 测试基建 | mobile 首个 vitest（vitest.config.ts alias 同主构建+jsdom）+`npm test` | **6/6 绿**;tsc --noEmit RC=0 |

## 披露
- CI 零 mobile 面（ci.yml 无 mobile job）——本机 vitest+tsc 双门为终证;Java 面本机无 android.jar（E25 同境）,反射用纯 JDK 类（java.lang.reflect）真机可用性待 TA 手测
- mock 桥纪律实证: 首跑 5 败=mock 缺 getWifiOnly（E25「补全基础法」同病）——已补
- 契约对齐: CloudKeyStatus snake_case（has_key/alg/masked/active）与 desktop 同——Leo 段① Rust struct 等价即可
- 降级披露: alg 含 mock/降级字样时 sheet 显示「⚠️ 降级存储」——Leo 段① 真实降级标识字符串请回执告知（我方正则 `/降级|plaintext|mock/i` 可覆盖,若用其他标识需补）

## 待
Leo 段①（leo-request-V30-2 段①）→回执 FFI 实签名+sealer 降级标识→我 5min 核对反射名→TA 真机手测（设置→AI 模型→存 key→行变「已激活」）
