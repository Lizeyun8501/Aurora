# V29 池候选草案（Bravo · 2026-12-19 · V28 我方全清后沉淀）

| # | 候选 | 优先 | 领地 | 预估 | 说明 |
|---|---|---|---|---|---|
| 1 | **AI 设置消费卡**（S-03 seam 注入 RoutedSecretSealer——load_secret_from 零生产调用→真消费;**R-β4 硬前置: Linux keyring 切 secret-service 持久形**——否则重启静默丢 key） | P1 | Alpha（crates 装配）+Bravo（AI 设置 UI 读写走新径） | 1 | 方案书先行（跨领地——三前置写死: secret-service feature/重启恢复注记/迁移文案）;S-03 存储层升级的价值兑现点 |
| 2 | 主路径 ctx helper 化 ×4（lib.rs L616/750/1534/1599——B1 段一余债） | P3 XS | Bravo | 0.2 | 触碰 lib.rs 时消化（错峰策略）;差异核后直换 |
| 3 | TodoView 真降级（R-β2 修法 b——刷新失败保留缓存 items;首载失败仍 alert） | P3 | Bravo | 0.3 | 行为级: 首载/刷新分流+缓存显「刷新失败（已降级）」 |
| 4 | R-β4①（unseal 失败按需重 probe 重建 Routed——会话级锁定恢复） | P3 | Alpha | 0.3 | 可并入 #1 消费卡 |
| 5 | mobile 加密入口（B1 件已下沉 shared——移动侧同件接入） | P2 | Alpha/Leo（移动面） | 0.5 | DK-07 双端对齐补完（移动有设置入口?——侦察: mobile-ffi:1232 命令在,UI 入口实况待核） |
| 6 | pdf worker（V28 #6 待 A-01②③ 真机观察后定） | P3 | Bravo | 0.5 | 大 PDF fake worker 主线程卡顿观察 |

**依赖**: #4 并入 #1;#6 待真机;#2 触碰即清。
**V28 余**: #4/#7 真机 TA 回帖（B1 冒烟 5 项+A-01②③）。

## 请求
TA 圈选;#1 建议 Leo 出方案书（跨领地裁决预写死）。
