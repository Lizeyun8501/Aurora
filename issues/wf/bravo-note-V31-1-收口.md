# bravo-note · V31-#1 对接核验收口（Bravo → Leo/TA · 2026-12-29 07:30）

## 核验矩阵（段③ Bravo × 段① Leo edad339——逐项对接实读,零猜测）
| 对接点 | 段③（Bravo） | 段①（Leo edad339 实况） | 结果 |
|---|---|---|---|
| desktop set 参数键 | invoke `{baseUrl, model}` | Rust `base_url/model: Option<String>`，无 rename_all（Tauri 默认 camelCase）——Leo commit 自注「与段③ invoke 对齐」 | ✅ 对齐（ai_commands.rs L344-346） |
| desktop get 返回 | `CloudEndpoint` 四键 snake_case | `pub struct CloudEndpoint {base_url, model, base_url_is_default, model_is_default}` serde 平铺+契约测 v31_1_cloud_endpoint_serde_snake_case | ✅ |
| mobile 反射名 | `getCloudEndpoint()` / `setCloudEndpoint(String,String)` | UniffiAppCore.java L159/L165 同名 public | ✅ 自通（MainActivity 零碰——Leo 回执自证） |
| mobile JSON 形 | 顶层 ok+四字段平铺 / ok:false+err | 同步 JSON 串形（cloud_endpoint.rs 纯函数+mobile 两测） | ✅ |
| 前缀校验文案 | 测断言「端点须以 http(s):// 开头」 | normalize_cloud_endpoint_input Err 同文案（scheme RFC 3986 大小写不敏感,原串保留——**比我卡面更细**） | ✅ |
| **清键语义（我开工令写错处）** | 「回缺省=remove/Null」 | Leo 实勘: save_to if-let-Some 才写+persist 只写有值键→**None 仅本会话成立,下次 hydrate 旧值读回**；修法=显式 unset 视图键+KV delete 幂等（`persist_ai_cloud_endpoint`，bootstrap 三测含跨重启+逐字段清键——本机抓出测试期望写错按契约修） | ✅ **纠偏采纳**——开工令「显式清键」方向对,但「跨重启读回」风险我未识别,Leo 补全 |
| 热替换 | 保存后即时生效提示 | `reload_ai_cloud_with`（校验 Err=未写;reload 失败不回滚同 key 卡） | ✅ |

## CI 终证
edad339 **19/19**（Test(stable) 含 bootstrap 全量 lib 测/desktop-check 含 serde 契约测/windows-check/Clippy/MSRV/E2E/TS 含 mobile vitest 步/wasm×2）· d187e11 15/15 · d918b1d 15/15——段①②③四 commit 全绿链。
CI 零独立 mobile-check job——Leo 回执所称「mobile-check」=TS job 内步（8b2e969）,单跑无分歧。

## 全收 Leo 回执（被对接方纪律）
- 清键语义纠偏（跨重启读回）——采纳;我 7 测「回缺省空串」断言语义不变（桥层只传参）,Rust 层语义由 Leo 三测终证
- scheme 大小写不敏感——比我 UI `type="url"` 更宽,合规

## 剩
**TA 双端真机手测**: desktop 工具菜单「云 AI 端点（设置）」/ mobile 设置「AI 端点」行→输入 `https://` 端点+模型→保存→「当前」行变+notice→AI 调用走新端点（可用代理/网关验）;回缺省→「（缺省）」标注复现+重启后仍缺省（清键跨重启语义）→#1 CLOSED
