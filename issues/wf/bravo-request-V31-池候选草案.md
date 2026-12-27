# V31 池候选草案（Bravo · 2026-12-27 · 窗口期侦察——V30 代码全链后继）

## 前情（实况勘误）
- V30 #1/#2 代码全链绿（CI 17/17×3+15/15）——剩 TA 真机手测两卡
- **旧草案 #6「U-09/U-14 去留」已过时**: 注册表 U-09（024d5d6/db9f368/3b0183c）/U-14（5d6af39/c22fe4e）均 ✅ CLOSED——不入池

| # | 候选 | 优先 | 领地 | 预估 | 侦察实况 |
|---|---|---|---|---|---|
| 1 | **AI 端点配置双端**（base_url/model） | P2 | Leo/Alpha（bootstrap cmd+mobile-ffi FFI）/Bravo（desktop shared 面板+mobile sheet） | 1 | **双端缺口**: `AI_CLOUD_BASE_URL_KV`/`AI_CLOUD_MODEL_KV` 仅 bootstrap L313-314 KV 常量+L336-338 `build_cloud_provider` 读（缺省 `aurora_ai::cloud::DEFAULT_BASE_URL`/`DEFAULT_MODEL`）——desktop ai_commands.rs **零端点 cmd**、AICloudKeyModal 仅 key、mobile-ffi 零端点面;**用户价值**: 自定义 OpenAI 兼容端点（代理/Azure/第三方网关/私有部署）——当前只能改 KV 文件;契约预写: desktop `cmd_get/set_ai_cloud_endpoint(base_url,model)`（空=回缺省,校验 https 前缀）+mobile `get/set_cloud_endpoint` JSON 透传同 key 卡形+保存后 `reload_ai_cloud` 热替换 |
| 2 | pdf worker（V29 #6 延续——旧草案 #4） | P3 | Bravo | 0.5 | 待 A-01②③ 真机观察（TA 手测项） |
| 3 | **mobile CI 面**（vitest+tsc 入 ci.yml） | P3 | Bravo | 0.3 | CI 零 mobile job（V30 #2 披露）——mobile 9 测+tsc 仅本机终证;新 job `mobile-check`（npm ci+vitest run+tsc --noEmit,~3min）——防 mobile 面回归静默;**建议并入下一 mobile 卡而非独立** |
| 4 | Android Keystore 硬件绑定（V30 #2「另卡」） | P3 | Leo（Rust+Java Keystore 桥） | 4+ | dek-v1（DEK 保管库密封 0600,沙箱边界）已高于卡面——Keystore=增强非补债;TA 12-26 拍板「不阻塞」 |

**链序建议**: #1 端点（补齐一元门「缺省端点」的自定义面——与 #1/#2 同族闭环）→ #3 并入下次 mobile 卡 → #2/#4 视 TA 手测反馈。
**请求**: TA 圈选（可一句「执行 V31 #1」）。
