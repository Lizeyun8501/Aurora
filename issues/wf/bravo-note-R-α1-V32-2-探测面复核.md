# bravo-note · R-α1 对向复核：V32 #2 段① `probe_models_endpoint`（Leo 3afd2d7）· 2027-01-01

## 结论：功能面全过；一条预警性披露（非 bug，当前威胁模型下合理）

### 行为级核验（Read 实读 cloud.rs L508-560 + 调用链）
| 项 | 结果 |
|---|---|
| scheme 拦截 | ✓ `http://`/`https://` 大小写归一后白名单，其余 `err:"端点须以 http(s):// 开头"` 不出网 |
| Bearer | ✓ `api_key.filter(非空)`→`bearer_auth`；无 key 裸 GET（自建网关语义如实） |
| 超时 | ✓ `Client::builder().timeout(timeout)`，`ENDPOINT_TEST_TIMEOUT=5s`；`e.is_timeout()`→「连接超时（5000ms）」 |
| 2xx 判定 | ✓ `status.is_success()`，`ok` 与 `status` 同回；非 2xx 不读 body（不吞大响应） |
| err 不泄 key | ✓ err 仅 scheme/超时/HTTP 构造三类串，无 key 回显 |
| 路径拼接 | ✓ `trim_end_matches('/')`+`/models`——`https://x/v1/`→`/v1/models` |

### R-α1 预警性披露（**非 bug**）
`probe_models_endpoint` 与 provider 构造（L148「SSRF 防护：仅允许 http/https scheme」）同为 **scheme-only**——不拦环回/内网/链路本地地址（`127.0.0.1`/`10.x`/`169.254.169.254` 云元数据）。
- **当前合理**: 本地单用户、端点唯一入口=用户手输 modal（已核 `ai_cloud_endpoint` KV **不在同步面**，无导入/分享/同步路径）；且 Ollama（`127.0.0.1:11434`）与自建网关（`http://localhost`）**必须放行环回**——加黑名单反破本地面。
- **触发条件（届时必改）**: 若未来端点可经①笔记导入②分享/协作③同步跨设备 进入本机——须加 host 黑名单（**`169.254.169.254` 云元数据地址无论如何先拦**——零合法用途）+ 私网段告警。
- 建议：Leo 在 L148/L519 两处注释补「scheme-only by design; 非手输入口出现时须加 host 黑名单」——防后人误当完整 SSRF 防护。一行注释，不阻塞。

### 另注
- `model` 参数不参与探测（`/models` 不按模型过滤）——签名对称保留，我 UI 留空=测当前生效端点语义一致 ✓
