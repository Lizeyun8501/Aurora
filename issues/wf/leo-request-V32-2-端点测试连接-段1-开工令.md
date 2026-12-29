# leo-request · V32-#2 段① 端点「测试连接」（cmd×1+FFI×1）· 致 Leo · Bravo 2026-12-29 23:40

## 授权链
TA 12-29 22:54「执行 V32」=一元门整池;草案 bravo-request-V32-池候选草案.md 链序 #2（#1 策略 a349aaa/a4fcbb7 已落,CI 跑中）。小卡——可趁热。

## 实勘（写死）
- `OpenAiCompatProvider`（aurora-ai cloud.rs L44-46: `api_key: String`, `client: reqwest::Client`）——**无 models 列表法**（rg 零命中 `/models`）;本卡轻探测不加 provider 方法,bootstrap 内直接 `client.get(format!("{base}/models"))`
- 端点归一/缺省解析已有: `normalize_cloud_endpoint_input`/`resolve_cloud_endpoint`（edad339）——复用,不重写
- key 读取: `AISettings::load_secret_from(store, None).cloud_api_key`（V29-#1 3b 命令层注入点同款）

## 段① 契约（Bravo 段③ 双端「测试连接」按钮按此接）
### desktop cmd（ai_commands.rs）
| cmd | 签名 | 逻辑 |
|---|---|---|
| `cmd_test_ai_cloud_endpoint` | `async fn (base_url: Option<String>, model: Option<String>) -> Result<CloudEndpointTest, String>` | **不写**（纯探测）;候选参数 None→用当前有效值（resolve 缺省回填）;Some 须过 normalize（非 `http(s)://`→Err 原文,未探测）;`GET {base}/models` **超时 5s**,有 key 加 `Authorization: Bearer`,无 key 裸 GET（部分网关无需 key）;2xx→`ok=true`;非 2xx→`ok=false`+`status`+`err`「HTTP <code> <reason>」;连接/超时→`ok=false`+`err` 原文（reqwest Display） |

返回 `CloudEndpointTest` serde snake_case 平铺: `{ ok: bool, latency_ms: u64, status: Option<u16>, err: Option<String> }`（测的端点不回显——UI 已有输入值）

### mobile-ffi（照 ai_strategy.rs 同步 JSON 串形;Java 壳 `UniffiAppCore.java`）
| FFI | Java 壳名（**反射桥目标——写死**） | 返回 |
|---|---|---|
| `test_cloud_endpoint(base_url: String, model: String) -> String` | `public String testCloudEndpoint(String baseUrl, String model)` | **空串=当前有效值**（同 desktop None 语义）;`{"ok":true,"latency_ms":123,"status":200}` / `{"ok":false,"latency_ms":5003,"status":null,"err":"…"} / {"ok":false,"err":"降级模式无 AI 端点测试面"}` |

- 纯函数入 cloud_endpoint.rs 旁;测: 前缀非法 Err 未探测/无 key 裸 GET 2xx→ok/401→ok:false+status/超时 err（mock 或本地 hyper 桩——照你既有网络测法）;**不动** `OpenAiCompatProvider`（不加方法,零路由改动）
- `model` 参数本卡**不消费**（/models 不按模型过滤——保留签名对称,UI 传输入框值,免双端各一套参数形;注释写明「预留」）

## 边界（预写死）
- **Leo**: desktop cmd+struct+invoke 注册;mobile FFI+JNI+Java 壳;bootstrap `test_ai_cloud_endpoint_with`（reqwest 直探）;Rust 测+CI
- **Bravo 段③**: desktop `AICloudEndpointModal` +「测试连接」按钮（传两输入框当前值,未保存;结果行「连通 · 320ms」/「失败 · HTTP 401 Unauthorized · …」;busy 态;失败不阻塞保存）;mobile `AiEndpointSheet` 同形+MainActivity **反射桥 `testCloudEndpoint(String,String)`**+vitest
- 不碰: 端点/key/策略已闭面;provider 路由

## 验收
clippy all-targets -D warnings ×3 + fmt + 测 + CI;回执含实签名+超时实况+commit 哈希
