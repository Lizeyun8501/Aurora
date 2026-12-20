# V30 池候选草案（Bravo · 2026-12-21 · 窗口期侦察——V29 #1 后继链）

| # | 候选 | 优先 | 领地 | 预估 | 侦察实况 |
|---|---|---|---|---|---|
| 1 | **AI 链路激活**（云 AI 真消费 key——V29-#1 后继） | P1 | Alpha（bootstrap+aurora-ai）+Bravo（AI 面板接线消费） | 1 | bootstrap L639 门读 `SystemSettings.ai.cloud_configured()`+provider 构造用 `settings.cloud_api_key`（**明文 settings 源**）——激活=门+key 源改 secret store（`AISettings::load_secret_from`——有 key=true;provider key 从 sealer unseal 取——settings 明文字段退役）。**硬依赖 V29-#1 段一/二**（sealer+purge）——#1 落前不可开 |
| 2 | mobile AI key 入口（方案书「另卡」） | P2 | Alpha/Leo（移动面） | 0.5 | 移动端零 AI key 入口;AICloudKeyPanel 已 shared（3a）——移动壳+桥+FFI 命令（sealer 注入） |
| 3 | desktop AI 面板挂载收尾（V29-#1 3b——在途卡内,非 V30） | — | Bravo | — | 列此仅示链完整——不重复入池 |
| 4 | pdf worker（V29 #6 延续） | P3 | Bravo | 0.5 | 待 A-01②③ 真机观察 |
| 5 | cloud_configured 语义测试族（secret-aware 后） | P3 | Alpha | 0.3 | 并入 #1 |
| 6 | U-09/U-14（V26 余池位——U 系视觉） | P3 | Bravo | 0.5 | 池位久悬——建议 TA 明确去留 |

**链序**: V29-#1（段一→二→3b）→ V30 #1（激活）→ #2（移动）。
**请求**: TA 圈选;#1 与 V29-#1 催办（dff1ae0）同裁——Alpha 线恢复/Leo 兜底/Bravo 代做三选项。
