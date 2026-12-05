# F-08 混合检索 RRF+语义徽章回执 · Bravo（任务书 issues/wf/dispatch-F08-混合检索RRF+语义徽章-Bravo.md）

## 前置对账
基线帧链 16bdd70（O-07 收口）→6f20b1f（Leo 快修线+CI 对策）;开工帧 origin/main=24aed7c
（Leo dtest 裁决测收口+注记通道修复）。desktop-check 基建红口径=Leo 战役在途（卡面授权
不挂本卡账;本卡主面=Test stable+Clippy+fmt）。

## 三段 commit 锚
- **f485c30** 段①②: TS 契约对齐+SearchView 组件（shared/types/search.ts 新建+ai.ts 值域修正+DesktopShell 四点接线）
- **3205735** 段③: mobile hybrid 降级语义（advanced_search mode 四层同步——FFI/JNI/Java 双载/TS 可选参）
- 0256d8f（Leo 帮修）: SearchView 三处 border 行 u02-allow 补挂（基建卫生——谢收口）

## DoD 逐项
- [x] 段① HitSource+RRF 分透出: cmd_search_advanced 链本已透（match_source/rrf_score/
  semantic_hint——A-09 真实存量重估,数据链缺口实为**契约层**）: search.ts mirror 契约新建
  （AdvancedHit/AdvancedSearchResult/warnings/elapsed_ms）+ai.ts matched_by 值域修正
  （'fulltext'|'hybrid'→'bm25'|'vector'|'both'——真实 HitSource serde 值域;无产品消费者
  依赖旧值）+useAI mock 同帧对齐+index.ts 导出
- [x] 段② SearchView: 全局搜索真页面（MainView +'search'+aurora:search-jump 监听
  预填+palette builtins 正向入口「全局搜索」）;双模式切换（关键词/语义混合 aria-pressed
  切换即重查）;徽章三态（vector 紫软底「语义相关」/both 天蓝软底「精确+语义」——
  CommandPalette 同源文案色语义+title aria——U-04 非纯色纪律）;semantic_hint+RRF 分展示
  +耗时 ms;**降级态**: hybrid 不可达→琥珀横幅「已自动回退关键词检索」+BM25 重查
  （禁静默假语义）;空态建议面（语义切换提示/高级语法 tag:/due:/-排除）;warnings 禁静默
- [x] 段③ mobile hybrid: advanced_search_json(query, mode)——mode=hybrid 移动侧无向量
  建置（停手边界）→**降级 BM25+warnings 显式提示**（同桌面降级语义）;四层同步
  （JNI mode jstring null 天然 None;Java 双载旧签名保留;TS 可选参）;
  测 f08 深挖三面（None 零警告/hybrid 降级警告+BM25 命中仍在/fallback 空串）1/1
- [x] vitest/tsc 面 0 红: tsc desktop 0+mobile 0+vitest 148/148（ui-components 全量零回归）
- [x] **Test (stable)+Clippy+fmt 全绿**: FFI 38/38 RC=0+clippy workspace 同 CI 口径 RC=0
  +fmt 0（本机实证;CI Test/Clippy/fmt 三门同帧确认——见 CI 终态）
- [x] core hybrid_search.rs 已绿测试零改动（trait 底零动——纯接线面 ✓）;零真 bug 发现

## 现状断点消化
| 卡面断点 | 实况 |
|---|---|
| 徽章 UI 未消费 | ✅ SearchView 落地+CommandPalette 既有徽章双入口 |
| 无 SearchView | ✅ 新组件+jump 预填+正向命令入口 |
| 移动无 hybrid | ✅ mode 参数四层+降级语义显式化 |
| TS 契约 | ✅ search.ts 新建+ai.ts 值域修正（存量错位实测——本卡增量发现） |

## 验证矩阵
tsc desktop/mobile 0 红 · vitest 148/148 · FFI 38/38 · clippy 同口径 RC=0 · fmt 0 ·
javac 桩签名面 RC=0（E25 惯例——org.json 桩 sourcepath 编译实证 UniffiAppCore 双载
与 native 三参一致）· **CI 终态: 见下方收尾补记（14 门主面全绿口径）**

## 停手边界
- 移动向量建置（nomic 本地模型移动侧加载）——不在本卡（段③仅降级语义 ✓）
- F-09 图遍历——另卡
- desktop-check 若红=Leo 基建线在途（O-07 案注记口径）
