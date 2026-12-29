# bravo-note · AI 链四卡真机手测清单（Bravo → TA · 2026-12-29 20:30）

> **前提（置顶——不满足则「调用走云/新端点」验不出，易误判端点无效）**
- AI 路由=`OllamaProvider.is_available()` 瞬时读：**本地 11434 有 Ollama 在跑 → 永不走云**（LocalFirst 缺省，策略无 UI——V32 #1 候选）。
- **手测前关闭 Ollama**（或确认 `curl localhost:11434` 不通）→所有 AI 调用自动降级云端（`set_fallback` 热替换槽——bootstrap L800 实读）。
- desktop AI 调用入口=**AI 液化**（LiquifyReview——选中文本→AI 液化提案）；mobile 入口=**AgentView 发消息**（agent_chat FFI）。

## 四卡步骤（按序——每卡独立可断）
| # | 卡 | 步骤 | 预期 | 失败定性 |
|---|---|---|---|---|
| 1 | V29-#1 3b 密钥消费（三平台） | desktop 工具菜单「云 AI 密钥（设置）」→输 key 保存→关 app 重开→再开面板 | 行显「已激活 ••••abcd」（重启不丢——验收点 2）；全 key 不回显 | 「读取失败」=sealer/keyring 平台面；「未设置」=sealed KV 未落 |
| 2 | V30-#1 key 即开 | （接 #1 已存 key）关 Ollama→desktop 选文本→AI 液化提案 | 走云端缺省 `api.openai.com/v1`+`gpt-4o-mini`——有提案=云端真调用成功 | 无提案/Err=看 alert 原文（401=key 无效；连接=网络） |
| 3 | V30-#2 mobile key | mobile 设置→AI 模型→输 key 保存→杀进程重开 | 行「已激活 ••••abcd」；降级披露「未接入系统密钥库」（dek-v1 如实） | JSON err「core.setCloudApiKey 不存在」=FFI 未链（.so 旧） |
| 4 | V31-#1 端点双端 | **a)** desktop 菜单「云 AI 端点（设置）」→输自定义 `https://` 端点+模型→保存→「当前」行变（无「（缺省）」）→关 Ollama→AI 液化→**调用走新端点**（代理/网关日志可证）；**b)** mobile 设置「AI 端点」→同 a→AgentView 发消息走新端点；**c)** 回缺省→「（缺省）」复现→**重启 app 仍缺省**（清键跨重启——Leo unset 视图键+KV delete 语义）；**d)** 输 `ftp://x` 保存→alert「端点须以 http(s):// 开头」且未写 | a/b 调用仍走旧端点=热替换未生效（看 reload Err）；c 重启后旧值读回=清键回潮（Leo 三测含跨重启，理论已闭——实机证） |

## 跨卡注记
- 策略面无 UI（V32 #1 候选）——手测期唯一「走云」路=关 Ollama
- mobile 真机 `.so` 需重新构建（455bc28/edad339 两 FFI 入）——旧 .so 下 #3/#4b 必 JSON err（非代码 bug）
- #1 与 #2 共享 key——#2 不必重输；#4 改端点后 #2 的缺省端点调用即走新端点（同 provider 热替换）
