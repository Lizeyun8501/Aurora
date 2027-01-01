# bravo-note · AI 链**七卡**真机手测清单（Bravo → TA · 2027-01-01 更新——12-29 四卡→12-30 六卡（V32）→01-01 七卡（V33 #1 #4））

> **前提（12-30 减负: V32 #1 已落——desktop 菜单「云 AI 策略（设置）」/mobile 设置「AI 策略」选「仅云端」后,不必关 Ollama 以下所有「走云」验证即可做;若策略留「本地优先/自动」则仍须关 Ollama）**
- AI 路由=`OllamaProvider.is_available()` 瞬时读 → 不可用 `set_fallback(cloud)`（bootstrap L800）;**CloudOnly=五入口无条件转云**（a349aaa）,无 key 时 Err「仅云端模式但云端未配置——请先设置云 AI 密钥」（不静默回本地）
- desktop AI 调用入口=**AI 液化**（LiquifyReview）;mobile 入口=**AgentView 发消息**

## 七卡步骤（按序——每卡独立可断）
| # | 卡 | 步骤 | 预期 | 失败定性 |
|---|---|---|---|---|
| 0 | **V32-#1 策略** | desktop「云 AI 策略」→点「仅云端」 | 「当前：仅云端」+「已切换 · 即时生效」;Ollama 开着→AI 液化仍走云端缺省端点;**重启**仍「仅云端」（Leo 补 KV 键）;无 key 时点「仅云端」可保存但调用 Err「云端未配置」 | 「读取失败」=cmd 未链（旧二进制）;重启回「本地优先」=KV 键未落（Leo 跨重启测已闭,实机证） |
| 0' | V32-#1 mobile | 设置「AI 策略」行→Sheet 点「仅云端」 | 行变「仅云端」;AgentView 走云;重启保留 | 同上;`.so` 需重建（a349aaa 两 FFI） |
| 1 | V29-#1 3b 密钥消费（三平台） | desktop 工具菜单「云 AI 密钥（设置）」→输 key 保存→关 app 重开→再开面板 | 行显「已激活 ••••abcd」（重启不丢——验收点 2）；全 key 不回显 | 「读取失败」=sealer/keyring 平台面；「未设置」=sealed KV 未落 |
| 2 | V30-#1 key 即开 | （接 #1 已存 key）关 Ollama→desktop 选文本→AI 液化提案 | 走云端缺省 `api.openai.com/v1`+`gpt-4o-mini`——有提案=云端真调用成功 | 无提案/Err=看 alert 原文（401=key 无效；连接=网络） |
| 3 | V30-#2 mobile key | mobile 设置→AI 模型→输 key 保存→杀进程重开 | 行「已激活 ••••abcd」；降级披露「未接入系统密钥库」（dek-v1 如实） | JSON err「core.setCloudApiKey 不存在」=FFI 未链（.so 旧） |
| 4 | V31-#1 端点双端 | **a)** desktop 菜单「云 AI 端点（设置）」→输自定义 `https://` 端点+模型→保存→「当前」行变（无「（缺省）」）→关 Ollama→AI 液化→**调用走新端点**（代理/网关日志可证）；**b)** mobile 设置「AI 端点」→同 a→AgentView 发消息走新端点；**c)** 回缺省→「（缺省）」复现→**重启 app 仍缺省**（清键跨重启——Leo unset 视图键+KV delete 语义）；**d)** 输 `ftp://x` 保存→alert「端点须以 http(s):// 开头」且未写 | a/b 调用仍走旧端点=热替换未生效（看 reload Err）；c 重启后旧值读回=清键回潮（Leo 三测含跨重启，理论已闭——实机证） |
| 5 | **V32-#2 测试连接** | （接 #4a 已改端点）modal/Sheet 内**不保存**直接点「测试连接」;再把端点改成 `https://不存在的域名/v1` 点测试;再清空两框点测试 | ①「✓ 连通 · NNNms」（带当前 key 的 `GET {端点}/models` 2xx）;②「✗ 失败 · 无响应 · 连接超时（5000ms）」或 HTTP 404/401 原文;③留空=测当前**生效**端点（非输入框）;任何结果**不影响保存**（纯探测不写,「当前」行不变） | 一直「测试中…」=超时未落（旧二进制,Leo 5s）;2xx 端点报失败=网关不兼容 `/models`（披露面,非 bug） |
| 6 | **V33-#1 云端未配置引导** | **清空 key**（密钥面板清空）+策略「仅云端」→**a)** desktop 选文本→AI 液化;**b)** mobile AgentView 发消息（需 `.so` 重建——2134d36 Agent 三法接线修前会话永不建） | **a)** 液化面板 Err 原文「仅云端模式但云端未配置…」+引导行两按钮「设置云 AI 密钥」「切换策略」——点开对应 modal;**b)** 引导卡「云端 AI 未配置——…切回本地优先」+「前往设置」（非「推理失败——可重试」）;切回「本地优先」→同一会话恢复正常 | a 无引导行=旧前端;b 落「推理失败（ESSION_…）」或会话永不建=`.so`/WebView 未刷新;b「推理失败（云端未配置…）」=判型未生效（2134d36 后） |
| 7 | **V33-#4 调用面自证（元数据小字）** | 任一 AI 调用后（接 #2/#4b）看**a)** desktop 液化面板铁律行下方小字;**b)** mobile AgentView 消息区上方小字 | 首次调用前「尚无 AI 调用」灰字;调用后「上次 AI 调用 · 云端 · 1.2s」（仅云端策略加「· 仅云端」缀;本地则「本地」）;失败调用显旧值或「尚无」（no_route 不记） | 永远「尚无」=Leo 段① 未落（cmd_ai_last_meta/FFI get_ai_last_meta——**待 Leo**;当前二进制必如此,非 bug）或 `.so` 未重建;显「本地」但期待云端=策略未生效（看 #0） |

## 跨卡注记
- **R-β 披露（12-31）**: l3_domain `AIProviderRouter`（strategy 分流 select_provider）**零实例化=死代码**——与 Leo V32 OllamaProvider strategy 槽语义重叠;无功能冲突（死类不执行）;建议 Alpha/Leo 删或 `#[allow(dead_code)]` 标注,免后人误接双轨
- **12-31 断链修（2134d36）**: mobile AgentView 此前**会话永不建立**（androidPlatform Agent 三法从未实现——B-01 期起）——V30 #1/V31 #1/V32 #1 的 mobile「AgentView 发消息走云」验收点**修前不可测**;`.so` 需重建（Agent FFI 早存在,仅 JS 层接线）+WebView 刷新后测;另修 Err kind 首字母被吞（「推理失败（ESSION_EXPIRED）」）
- 策略面已落（V32 #1）——手测期可选「仅云端」替代关 Ollama;切回「本地优先」同一会话立即恢复本地回答;「自动」现阶段同「本地优先」
- mobile 真机 `.so` 需重新构建（455bc28/edad339/a349aaa/3afd2d7 四批 FFI）——旧 .so 下 #3/#4b/#0'/#5 必 JSON err「core.xxx 不存在」（非代码 bug）
- #1 与 #2 共享 key——#2 不必重输；#4 改端点后 #2 的缺省端点调用即走新端点（同 provider 热替换）
