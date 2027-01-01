# Aurora 卡号注册表（O-08 · 2026-11-24）

**用途**：全仓卡号体系单一索引——新卡开工前必查（防重号/防幽灵卡），
关闭时回写状态+验收锚点。文件级证据在 `issues/wf/`（293 文书），
本表只锁「卡号→状态→锚点」三层。

## 卡号体系语义

| 前缀 | 语义 | 状态 |
|---|---|---|
| DK-XX | V25 功能迭代卡（双向链接/回收站/日历/插件生态/同步…） | 历史收口 |
| R系（R1~R19） | 编辑器与写作流批次（Alpha-Bravo 双签复核惯例） | 历史收口 |
| A/B/C 系 | 多 agent 协作卡（bravo-A01~A12/B05/B07/C01~C12） | C 池 2026-11-19 全交付 |
| O-XX | V26 批次一：可信度收口（9 卡;O-07/10/11/13 属批次三） | ✅ 9/9 闭环 |
| C-XX（V26） | V26 批次二：契约与一致性 | ✅ C 池 11-19 全交付 |
| F-XX | V26 批次三：功能面（F-01~F-09+） | ✅ 全闭环 12-09（F-09 终章 d77a55e） |

## V26 批次一（O 系行级——9/9 ✅ 2026-11-24）

| 卡号 | 名称 | 状态 | 锚点 |
|---|---|---|---|
| O-01 | iroh CI 拆分 | ✅ CLOSED | 4012900/4390d20 |
| O-02 | KV 命名空间注册表 | ✅ CLOSED | 9fefe6c |
| O-03 | 事件字典对拍 | ✅ CLOSED | 4390d20 |
| O-04 | README 数字口径 | ✅ CLOSED | 975e04b |
| O-05 | 技术债台账收编 | ✅ CLOSED | c8778b2 |
| O-06 | crdt.get_history 去占位 | ✅ CLOSED | 44c98a0 |
| O-07 | 测试覆盖补强（migration/mobile-ffi/desktop 边界） | ✅ CLOSED | d572f01/0b2834a/7786797/295c46e（四段+CI Test 步激活+三快修卡登记;CI 14/14） |
| O-08 | 卡号注册表（本表） | ✅ CLOSED | 9572ea0 |
| O-09 | TS 硬闸 | ✅ CLOSED | df26127/49eff1f |
| O-10 | 依赖与平台版本（Capacitor v8/tauri-opener/netwatch） | 批次三/P2/4 人日 | ✅ CLOSED（Leo 直执行 2026-12-07——tauri-plugin-opener 迁移落地（shell 移除）;netwatch vendoring 维持+iroh 升级另卡;Capacitor 6→9 延后（无真机通道）;审计证据入 evidence） |
| U-10 | 复用率度量（measure-ui-reuse.mjs+基线） | 批次三/P2/2 人日 | ✅ CLOSED（Leo 直执行 2026-12-08——脚本+基线 0.417/嫌疑 0 入档;npm run ui:reuse;阈值化另卡） |
| O-11 | 备份演练 RPO/RTO 实证 | 批次三/P2/3 人日 | ✅ CLOSED（Leo 直执行 2026-12-06——o11_drill_rto_rpo 实证: RTO 522ms/RPO 1h 机制窗;dk17_drill.sh+CI 周 artifact 载体;长会话无周期重触发器=观察项如实入 evidence） |
| O-12 | M0/M1 验收清单 | ✅ CLOSED | daf7859（issues/acceptance/M0-M1-验收清单.md，M1 80%→✅ 六子项证据链） |

## 历史系（族级汇总——文件级证据在 wf/）

- **DK 系**：25+ 卡号族（DK02/03/05/07~51、CALENDAR-01~04、14a~14e1、
  16/17/19~28/30~50），全部随验收注记/回执收口（2026-09~11）
- **R 系**：R1~R19（编辑器/写作流/FSRS/留存曲线），Alpha-Bravo 双签复核
  惯例——`bravo-note-R*-复核回执` 在案
- **A 系**：A01~A03/A05~A07/A10~A12（桌面端批次，含 A12 核实报告）
- **B 系**：B05/B07（UI 拆分批次）
- **C 系（V25 末）**：C01/C04/C05/C11/C12 bravo 交付报告在案；
  Leo 线 C-02/03/06~10 见 `USER.md` 项目记录（C 池 2026-11-19 全交付）

## 维护规则

1. 新卡开工：本表加行（卡号/名称/⬜ 状态）
2. 关闭：状态改 ✅ + commit 锚点（O/C/F 系必须 commit 级；历史系
   验收文书文件名即可）
3. 幽灵卡（登记 30 天无动作）：标 ⚠️ 并入 tech-debt-ledger
4. 卡号不复用——废弃卡保留行标 ⊘（原因一行）

## V26 批次三 O 系余卡（待派发）

| 卡号 | 名称 | 人日 | 状态 |
|---|---|---|---|
| O-13 | 插件隔离文档统一（README/security-model/台账三处口径） | 1 | ✅ CLOSED 4f6b14f（Leo 直执行——README 对齐 L1/L2 现实+security-model O-13 补记+台账行;零断链 9/9） |
| O-07 | 测试覆盖补强（migration/mobile-ffi/desktop 边界） | 10 | ✅ CLOSED 16bdd70（Bravo 七帧四段——CI 14/14;**装点测真相发现+CI desktop Test 步激活**+三挂账登记）+Leo 快修线 6330767/f10c5c5（三挂账全收口: migration record_version/backlink 裁决/HTML 三根因）;CI 终证 24aed7c 14/14（五帧 OOM 战役——真错双 #[test] 被注记切片藏,Leo 收口） |
| F-08 | 混合检索 RRF+语义徽章 | 10 | ✅ CLOSED f485c30/3205735/e1db911（Bravo 三段——search.ts 契约+SearchView 徽章三态+mobile mode 四层降级语义;tsc 双面 0/vitest 148/FFI 38/38;CI ac2c538 14/14 全绿含 desktop-check;Leo 代修 u02 卫生 0256d8f） |

## V26 批次三 U/F 系尾段收官（12-08~12-12——全池清）

| 卡号 | 名称 | 人日 | 状态 |
|---|---|---|---|
| F-09 | N 跳图遍历 | 6 | ✅ CLOSED 64c44fd/75db371/d6e6691（Bravo 三段——BFS 双向邻域+七测/GraphPanel 接线/hover 路径;trash 语义与 12-04 裁决一致）+Leo 代修 d77a55e（环回目标误入悬挂分支——rustc 直编 harness 复现,外科互修②）;CI 14/14 |
| U-07 | FAB 状态机 | 2 | ✅ CLOSED 8e18c5b（Leo 直执行——fabVisibility/fabPresentation 纯函数双件+组合表 6 测+MobileApp 单点接线;三约束口径冻结零视觉变化） |
| U-12 | 平板/折叠屏回归 | 2 | ✅ CLOSED 0a50dd1（Bravo——SplitPane 语义 6 测+E2E 三档视口 9 断言;reload 恢复语义定谳）+Leo 代修 28f52a6（TS2352 两段转,外科互修③）;CI 15/15 |
| U-08 | CSS 拆分 | 4 | ✅ CLOSED a0202f5（Bravo——mobile.css 2171 行→8 域文件纯搬家,逐字节实证） |
| U-13 | 动效令牌三档 | 1 | ✅ CLOSED 9b3b8f7/cf4ce80（Bravo——motion 变量注入+28 散点令牌化+三档全链实证;循环动画保留字面值如实披露） |
| U-09 | 四态变体矩阵+冲突屏 | 6 | ✅ CLOSED 024d5d6/db9f368/3b0183c（Bravo 三段——四态族+states.md 规范+8 处接入+冲突屏外框归一;保留披露: 行内态/Suspense/spinner 语义判定,余量登记） |
| U-14 | 桌面三栏栅格 | 2 | ✅ CLOSED 5d6af39/c22fe4e（Bravo 两段——grid-template 语义三元+组合表 6 断言;等价证明 minWidth/minHeight 保留） |

**V26 41 卡全池收口（2026-12-12,终帧 30c5b0f CI 14/14 全绿）**——Leo 整合验收终章。

## V26 批次二（10 卡——✅ 全闭环 2026-12-03）

F-01 公开发布四重防护（P1,12-18——上半 8fb4e83+尾段 8ae2d5c/5b7a500/5368386 全链 ✅ CLOSED）· F-02 移动附件预览接线（P1,8-12）· F-03 任务依赖 UI（P1,5 ✅）
· F-04+U-06 右滑完成/手势工具同派（P1,5）· U-02 硬编码 hex 清零（**P0**,6-8）
· U-04 无障碍三缺口（P1,6）· U-05 导航注册表+IA 图（P1,3）· F-07 日历切读 VM（P2,3）· F-11 插件市场列表页（P2,8）

派发纪律（任务卡 §1）：一次一卡;共用文件串行（U-02 与 U-03/08/11/13 串行;F-02/U-05/U-12 共用 MobileApp.tsx）。

## V27 卡池（drafted 3396bbe——Leo 整合）

| 卡号 | 标题 | 状态 | 锚点 | 执行者 | 回执 |
|---|---|---|---|---|---|
| D-01 | 桌面系统能力五占位激活 | ✅ CLOSED | 5bead6d/05d3a0b/1b3bd92 | Bravo | bravo-D01-桌面五占位激活-回执.md（CI 终证见 wf） |
| S-01 | KV seal 债 ×7 清偿 | ✅ CLOSED | de56bed/d606642/42d1fcb | Bravo | bravo-S01-KVseal债清偿-回执.md（SealedKv 透明层/债快照 7→0/首屏 5.5ms/百条） |
| S-02 | 桌面 content_cipher 接线（终局: 6 接线+7 保留——全列修正） | ✅ CLOSED | aa37df6/ff2343e | Bravo | bravo-S02-content_cipher接线-回执.md（CI 14/14/行为测 2/锁态同口径/B1 缓发遵裁决） |
| S-03 | cloud_api_key→keychain（增量: vault→OS 密封） | ✅ CLOSED（Leo 直执行兜底线——TA 12-18 开工令;CI 终帧见注） | 9ef519a | Leo（执行+验收） | le回执-S03（六点必答+生产调用方为零披露+linux-native 权衡） |
| S-04 | wasm IPC session 鉴权挂点 | ✅ CLOSED | （本帧） | Leo 直执行 | fail-closed 三律+SessionValidator seam+五测矩阵 147/147;with_ctx 零调用方如实（IPC 接线时装配 validator） |
| A-01 | pdfjs-dist 双端 WebView 验证 | 🔶 ①本机面落（降级断言+chunk 分离实证）——②③待 TA 真机回帖 | a0d3883 | Leo 直执行①（照 Bravo 侦察 4acdd2f） | vitest 降级三要素 8/8+check-pdfjs-chunk exit 0 |
| A-02 | iroh 1.0.3→1.7.0 升级（实况修正: 工作区原在 1.0.3） | ✅ CLOSED | 32045ae | Leo 直执行 | check 双面绿+传递更新;运行时 CI Test(iroh-transport) 终证 |
| U-15 | 四态余量收尾 | ✅ CLOSED | （本帧） | Leo 直执行（照 Bravo 侦察 a25922b） | inline 变体行登记+Suspense 矩阵外准则落档+role=status ×3;spinner 已消核销;tsc 0 |
| U-16 | 复用率阈值化 | ✅ CLOSED | （本帧） | Leo 直执行 | --check warn-only 门禁 0.40（基线 0.417 下浮容忍）+CI TS job 接线;本机 0.455 过 |

## V28 卡池（drafted 5bded52——Bravo 窗口期沉淀;TA 12-18 22:41「V28」全池拍板）

| 卡 | 名称 | 状态 | commit | 执行 | 备注 |
|---|---|---|---|---|---|
| B1 | 桌面笔记加密 UI 配对（+段一 ctx helper） | ✅ CLOSED（CI 14/14 终证;真机冒烟 5 项待 TA） | 4066f53/5d7edb0 | Bravo | bravo-V28-B1-桌面加密UI配对-回执.md（vitest 176/u02 0/双 tsc/clippy 0;R-β3 import 回归修;UI 件下沉 shared） |
| R-β2 | TodoView 失败态语义诚实 | ✅ CLOSED | 8ec024b | Leo（照 Bravo 复核修 a） | 同型披露: TagView/VersionHistory/ShellInfoPanels/ShortcutSettings 同款文案——V28b 同型审计候选 |
| V28-#3 | desktop WriteContext helper | 🔶 并入 B1 段一（helper 先行,B1 命令消费） | — | Bravo | U-16 复用债,S-02 回执披露 |
| V28-#4 | 加密笔记真机冒烟 | 📋 TA 清单已发 | — | TA 真机 | ta-真机回帖清单 B 段（S-02 衍生） |
| V28-#5 | chunk 边界 CI 接线 | ✅ CLOSED | ec52e80 | Leo 直执行（独立 XS 例行清） | ts-gate warn-only 非阻断;TS job 绿实跑验证 |
| V28-#6 | pdfjs 真 worker（workerSrc） | ⏸ 待 A-01 真机观察后定 | — | Bravo | fake worker 兼容优先,性能另卡 |
| V28-#7 | A-01②③ 双端真机回帖 | 📋 TA 清单已发 | — | TA 真机 | ta-真机回帖清单 A 段（+C 段 D-01 五项顺带清） |

## V29 卡池（drafted 9cf7ee4——TA 12-19 17:27「V29」全池拍板）

| 卡 | 名称 | 状态 | commit | 执行 | 备注 |
|---|---|---|---|---|---|
| #1 | AI 设置消费卡（S-03 seam 注入——load_secret_from 零生产调用→真消费;R-β4 硬前置 secret-service） | ✅ CLOSED（注册表滞后,Leo 12-30 补账——段三 3b 壳 55cb570+命令/active 接通 715035e;链路终章=V30-#1 ba03602） | 段一二 6ace660+接点 3035568+panic 修 a0947f3 | Leo（段一二）/Bravo（段三）/Alpha 缺位 | 1a secret-service 持久形/1b lazy probe+重 probe（R-β4①）/1c purge+跨层清空/段二 BootedApp.secret_sealer+KV 持久视图（settings:ai.*——全仓无持久 SettingsStore）+三接点;**CI a0947f3 15/15**;CI 红一役: sync 壳 block_on 嵌套 panic（Bravo 归因→async 主版+线程形阻塞壳）;披露: 云 provider 默认仍关（三元组门,base_url/model 无持久源——V30 #1）;回执 le回执-V29-1-AI设置消费卡-段一二.md;观察项: netwatch vendoring 自 A-02 失效（Windows 面,待立卡） |
| #2 | 主路径 ctx helper 化 ×4（B1 段一余债） | ✅ CLOSED（Leo 12-20 补账——Bravo 已交付,注册表滞后） | a8735aa | Bravo | desktop_write_ctx ×4 等价替换 -122 行;None 保留面 7 处维持（S-02 裁决）;终证 5c386d2 16/16 |
| #3 | TodoView 真降级（R-β2 修法 b——刷新失败保留缓存） | ✅ CLOSED（Leo 12-20 补账） | fdc88f7 | Bravo | 刷新失败保留旧数据同引用+失败态分流（有数据→status「已降级」/无数据→alert）;纯函数可测 vitest 2;终证 5c386d2 16/16 |
| #4 | R-β4① 重 probe 重建 | ✅ CLOSED（并入 #1 段一 1b——6ace660;注册表滞后,Leo 12-30 补账） | — | Alpha | 0.3→并入 |
| #5 | mobile 加密对齐「双」（①EncryptionBadge compact 同件接入 ②Err 原文透传四层） | ✅ CLOSED | 5c386d2（wip 锚定 1b05b8a） | Leo 直执行（与 Bravo 并行） | FFI bool→JSON {ok,err}+JNI jstring+Java JSONObject+TS 桥+toast 原文;clippy 0/tsc 三面 0/vitest b01 7/7+纯函数 harness 9 断言;**本机 mobile-ffi test 链 SIGBUS（盘红线）→运行面交 CI** | 
| #6 | pdf worker | ⏸ 待 A-01②③ 真机观察 | — | Bravo | V28 #6 续 |

- R-β4 对向复核认注（Leo 12-19）: 两注记全认——②「fail-visible」定性修正（用户感知层=静默丢→消费卡硬前置 secret-service）/①会话级锁定→#1 段一 lazy 重 probe

## V30 卡池（TA 12-23 20:22「执行 V30」拍板——草案 bravo-request-V30-池候选草案.md）

| 卡 | 名称 | 状态 | commit | 执行 | 备注 |
|---|---|---|---|---|---|
| #1 | AI 链路激活（V29-#1 后继——门+key 源+热替换） | ✅ 代码全链（crates ba03602+Bravo 面板三态壳 55cb570+接通 active/热替换 715035e;CI 09b031b 15/15 含 windows-check 首绿）——剩 TA 真 key 手测一次云端调用→CLOSED | ba03602/55cb570/715035e | Leo（三段）/Bravo（面板+命令） | ①端点持久四键视图②一元门（key 即开,缺省 OpenAI 兼容端点——TA 拍板语义）③OllamaProvider fallback 热替换槽（AppCore.ai 零改）+`reload_ai_cloud().await`/`cloud_active()` 接点④;回执 le回执-V30-1-AI链路激活.md;披露: 设 key 即建云 provider、缺省端点为 OpenAI 公网;**端点配置（base_url/model）双端均无 cmd/UI——仅 KV 常量,入 V31 候选草案**;本行 Bravo 12-27 代账修「待接」滞后 |
| #2 | mobile AI key 入口 | ✅ 代码全链通（CI 455bc28 17/17+251dde1 16/16+2923561 17/17）——剩 TA 真机手测（设置→AI 模型→存 key→行「已激活」+重启不丢）→CLOSED | 455bc28（段①② Leo）/790ab58+251dde1（段③ Bravo） | Leo（mobile-ffi+bootstrap 同源委托+Java 壳）/Bravo（TS 桥+SettingsView 三态+AiKeySheet+MainActivity 反射桥+mobile 首个 vitest） | TA 12-26 00:28 拍板「推荐方案」=SealedKv 降级档;**段② 实况修正**: Android=`vault_only` 零 keychain 探测（契约意图达成）,alg=`dek-v1`（DEK 保管库密封 0600+SealedKv——强度高于卡面「明文等价」）;**反射桥自通机制全链首证**: Bravo 790ab58 反射 `core.getClass().getMethod` 桥先落（段① 未落构建不红,运行期 JSON err「段① 未落地」可见）→Leo 455bc28 Java 壳同名落地自动通零再接线（Leo 删自己直调桥让位）;契约=顶层 `{ok,has_key,alg,masked,active}`/`{ok:false,err}` snake_case 同 desktop;UI 降级披露 `has_key&&alg!=='keychain-v1'`（mobile 恒「未接入系统密钥库」——如实陈述）;vitest 9/9+tsc 0（CI 零 mobile 面,本机双门终证）;回执 le回执-V30-2-mobile-AI-key-段1.md+bravo-note-V30-2-段3就绪.md;**本行 Bravo 12-27 代账（Leo 一日未补,收口注 2923561 供料——Leo 见此可改写）** |
| 观察 | windows-check job（TA 12-24 拍板「win job」）+netwatch patch 退役 | ✅ CLOSED（CI 09b031b 15/15 全绿——windows-check success,注记 diag cargo_rc=0 真跑非假绿） Leo | **四层根因链**: ①脚本面 unix 式 env 前缀入 pwsh 步（cargo 首二跑从未真跑,exit 1≠cargo 101）→5e2d0f0 `$env:`+`$null→1` 兜底（Bravo EAP 单修=假绿: `exit $null`=0）;②真跑 rc=101=**tauri-build 在 Windows 强制 `icons/icon.ico`**（tauri-build 2.6.3 lib.rs L668-680: `bundle.icon` 无 .ico 条目取缺省路径,不存在即 Err）→补 `apps/desktop/src-tauri/icons/icon.ico`;**披露: 源图仅 32×32（同图样生成 16/32 两档）,品牌级高清图标需 TA 提供 ≥1024 logo→`tauri icon` 全套+`bundle.icon`（Windows 安装包图标面）;Linux 打包 `bundle.icon` 未动**;**排除实证**: libdbus-sys 不在 Windows 图（keyring dbus 依赖限 Linux）/wmi×windows-core 0.62.2 ABI 断不成立（隔离工程 netwatch 0.20.3 win check RC=0）;取证: 注记端点匿名可读、`page_reader` 有陈旧快照以直连为准 |


## V31 卡池（TA 12-27 20:29「执行 V31」一元门——草案 bravo-request-V31-池候选草案.md）

| 卡 | 名称 | 状态 | commit | 执行 | 备注 |
|---|---|---|---|---|---|
| #1 | AI 端点配置双端（base_url/model） | 🔶 代码全链（段① Leo edad339 落地——反射桥/invoke 名对齐零接线;**CI edad339 19/19 全绿**——Test(stable)/desktop-check/windows-check 全过;清键语义: 回缺省=显式 unset+KV delete,跨重启实测仍缺省;与开工令卡面出入如实: save_to 的 if-let-Some 不清键）——剩 TA 双端真机手测（le回执-V31-1 §五）→CLOSED | edad339（段①② Leo）/7bfb299（mobile）/8b2e969（desktop） | Leo（段① desktop cmd×2+CloudEndpoint+注册/mobile-ffi FFI×2+JNI/Java 壳两法/bootstrap 单源四函数）/Bravo（段③ 双端 UI+反射桥+测） | 缺口实勘: 仅 bootstrap KV 常量+`build_cloud_provider` 读,缺省 `api.openai.com/v1`+`gpt-4o-mini`,双端零 cmd/UI;契约: desktop `cmd_get_ai_cloud_endpoint`→`{base_url,model,base_url_is_default,model_is_default}` snake_case+`cmd_set_ai_cloud_endpoint(baseUrl,model)`（空串=回缺省**须显式清键——save_to None 不写**）/https 前缀校验/热替换/不触 secret 面;mobile FFI 同形 JSON 串+Java 壳 `getCloudEndpoint/setCloudEndpoint`;UI: mobile SettingsView「AI 端点」行+AiEndpointSheet+MainActivity 反射桥/desktop AICloudEndpointModal（独立,AICloudKeyModal 零碰）+菜单「云 AI 端点（设置）」;验证: mobile vitest 16/16+tsc 0/shared 193/193（含 v31CloudEndpoint 8 测）/desktop tsc 0/CI d2cf8b6 15/15;披露: 未落期双端 fail-visible 不造假缺省;回执 bravo-note-V31-1-段3就绪.md |
| #2 | pdf worker（V29 #6 延续） | ⏳ 待 A-01②③ 真机观察 | — | Bravo | 不阻塞 |
| #3 | mobile vitest 入 CI | ✅ CLOSED（8b2e969——TS job +步 `npx vitest run --root apps/mobile`,d2cf8b6 15/15 首跑绿） | 8b2e969 | Bravo | 纠偏: `typecheck -ws` 早已含 mobile tsc,缺口仅运行面 |
| #4 | Android Keystore 硬件绑定 | ⏳ 另卡（TA 12-26 拍板不阻塞） | — | Leo | dek-v1 已高于卡面——增强非补债 |

## V32 卡池（TA 12-29 22:54「执行 V32」一元门——草案 bravo-request-V32-池候选草案.md）

| 卡 | 名称 | 状态 | commit | 执行 | 备注 |
|---|---|---|---|---|---|
| #1 | AI 策略切换双端+**provider 路由真消费** | 🔶 代码全链（段① Leo a349aaa+a29b914 E0308 自修+段③ Bravo a4fcbb7——对接七项全对齐: cmd `strategy: String`/Java 壳 `getAiStrategy/setAiStrategy`/JSON `{ok,strategy}`/Err 文案逐字一致）;a4fcbb7 全 cancelled=push 抢跑取消帧;**终证 CI 3afd2d7 17/17 全绿**（含 #1 全部改动）——剩 TA 双端真机手测（选「仅云端」→AI 液化/AgentView 不关 Ollama 也走云;重启保留） | aed57b3（开工令）/a349aaa（段①）/a4fcbb7（段③） | Leo（OllamaProvider strategy 热替换槽+五入口 CloudOnly 转 fallback+bootstrap 单源+KV 键+cmd×2+FFI×2+Java 壳）/Bravo（shared AICloudStrategyPanel+desktop modal+mobile Sheet/行+反射桥+16 测） | **实勘: InferenceStrategy 死字段**（save_to 写视图但路由零消费,且 ai.strategy 无 KV 持久键——Leo 补入 AI_SETTINGS_KEYS 4→5 跨重启）;契约: snake_case 三值 `local_first/cloud_only/auto`;CloudOnly=五入口（embed/complete/stream_complete/chat/function_call）无条件转 fallback,无 fallback→Err「仅云端模式但云端未配置——请先设置云 AI 密钥」不静默回本地;Auto=LocalFirst 同行为如实披露（UI 标签「自动（本地优先）」）;验证: mobile vitest 21/21+tsc 0/shared 204/204（v32CloudStrategy 11）/desktop tsc 0;**解锁手测**: V31 #1「调用走新端点」前提「关 Ollama」→选「仅云端」即可;回执待 Leo 补账+bravo-note 收口 |
| #2 | 端点「测试连接」 | 🔶 代码全链（段① Leo 3afd2d7+段③ Bravo e897db4——对接七项全对齐: cmd Option 实参 camelCase/四键 snake/反射名 testCloudEndpoint 自通/JSON 形/降级文案/超时 5s）;**CI 3afd2d7 17/17 全绿**——剩 TA 双端手测（输错→「✗ 失败 · HTTP …」;输对→「✓ 连通 · ms」;留空=测当前生效;失败不阻塞保存） | e67fe11/e897db4/3afd2d7 | Leo（cloud.rs probe_models_endpoint 自由函数+ModelsProbe+cmd×1+FFI×1+Java 壳）/Bravo（双端按钮+反射桥+6 测） | 纯探测不写;有 key 带 Bearer 无 key 裸 GET;scheme 再拦不出网;与 OpenAiCompatProvider 零耦合;model 参数预留不消费 |
| #3 | 端点面板 shared 化 | ✅ CLOSED（8957f1f——抽 shared AICloudEndpointPanel 三注入 readEndpoint/writeEndpoint/testEndpoint+onSaved,双端壳化去重 ~170 行;androidPlatform 删双定义→import+re-export 一源） | 8957f1f | Bravo | shared 208/208·mobile 23/23·tsc×2 零;CI 定性: a4fcbb7 全 cancelled=Leo push 抢跑取消帧非真失败;回执 bravo-note-V32-Bravo面三卡收口.md |
| #4 | pdf worker（V29 #6 续） | ⏳ 待真机观察 | — | Bravo | 不阻塞 |
| #5 | Android Keystore | 另卡 | — | Leo | TA 12-26 拍板不阻塞 |

## V33 卡池（草案 12-30;**TA 12-31 23:45「执行 V33」一元门**——#1 窗口切片先落,链序 #3→#4）

| 卡 | 名称 | 状态 | commit | 执行 | 备注 |
|---|---|---|---|---|---|
| #1 | AI 调用面「云端未配置」引导双端 | ✅ 代码落终证 CI c2f7f31 15/15（窗口切片——V32 #1 路由语义变更引出的 UI 判型 bug;手测点入手测清单七卡 #6） | 2134d36（mobile）/31e281e（desktop） | Bravo | **测抓两既有 bug**: ①androidPlatform Agent 三法（agentSessionCreate/Status/Chat）**从未实现**——B-01 期 AgentView 已消费、FFI/Java 壳/JS 桥三层齐,唯本层缺→真机会话永不建立（手测 mobile「AgentView 走云」此前不可测）;②AgentView `result.slice(5)` off-by-one 吞 Err kind 首字母——SESSION_EXPIRED 等判型从未命中;判型补「云端未配置」→引导卡按因分流;desktop LiquifyReview 两按钮开 key/strategy modal;mobile vitest 27/27/shared 212/212/ws tsc 0 |
| #2 | desktop「云 AI」菜单合组 | 披露不做 | — | — | 无 submenu 结构,三项已相邻 |
| #3 | mobile 设置「AI 模型」分组标题 | ✅ 已满足（披露不改） | — | — | 草案侦察失准: B 系 settings-group「智能」既有,V30/V31/V32 三行已进组（VIVO「新功能进组不进平铺」早落）;组含 OCR 非_AI 专属,标题不改 |
| #4 | 调用面状态透明（云端 · 延迟） | 🔶 代码全链（段③ Bravo cc64e2d+段① Leo 634d6f3——对接核对一致: cmd_ai_last_meta/反射 getAiLastMeta 零接线;**CI 634d6f3 17/17 全绿**）——剩 TA 双端真机手测（le回执-V33-4 §四）→CLOSED | 634d6f3（段① Leo）/cc64e2d（段③ Bravo） | Leo（槽+五入口记录+cmd+FFI+壳）/Bravo（LiquifyReview 头+AgentView 尾+反射桥） | `AiCallMeta{provider,latency_ms,strategy,at_unix,ok}` 槽内 last_meta 只读旁路（不改 chat 返形;五入口外层统一「计时→路由→记录」,本地直连体零改拆固有方法 `*_local`;失败也记,no_route 不记;热重建不清）;**过程事故如实: 重构脚本截空 ollama.rs（Python open(p,"w") 先截断后求值——未提交文件从 git 整体重做）**;验证: clippy 三 crate 0/ai 9+bootstrap 6+mobile 9;回执 le回执-V33-4-调用面透明-段1.md;手测「怎么证走了云」从此 UI 自证,不靠代理日志
| #5 | pdf worker | ⏳ | — | Bravo | 待真机观察 |
| #6 | Android Keystore | 另卡 | — | Leo | TA 12-26 拍板不阻塞 |
