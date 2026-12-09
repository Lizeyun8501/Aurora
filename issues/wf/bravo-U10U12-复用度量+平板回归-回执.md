# U-10/U-12 复用度量+平板回归回执 · Bravo（任务书 dispatch-U10U12-复用度量+平板回归-Bravo.md）

## 分工对账
- **U-10 段: Leo 直执行收口**（a1ed4ea——measure-ui-reuse.mjs+基线 0.417 入档+npm run ui:reuse）
- **U-12 段: Bravo 本回执主体**（0a50dd1）

## U-12 段交付
- **vitest** `shared/ui-components/src/__tests__/u12SplitPaneTablet.test.tsx` **6/6**:
  结构语义（separator aria-orientation=vertical）/storageKey 记忆（预置恢复+拖拽写回）/
  clamp 10-90（初始化路径——越界预置 5→10/95→90）/initialSize 默认 50/非法 storage 降级
- **E2E** `scripts/repro-u12-tablet.js` **9/9**（file:// dist 直开+PW 视口模拟——零新依赖）:
  ① 三档断点: 375 无 SplitPane/768 有/1024 有
  ② 旋转 1024×768→768×1024: SplitPane 不卸载+编辑器与内容保持（A-10 DoD）
  ③ tabletSelection 写入+reload 编辑上下文恢复
  ④ 折叠过渡带 767↔768 jitter×6 零崩溃
  ⑤ 全局零 pageerror

## 语义实测定谳（如实记录——非 bug 不修）
1. **SplitPane 渲染前提**= isWide+editing+notes 视图（MobileApp L565）——
   未选笔记时宽屏也是单栏列表（初版测断言错——对齐后绿）
2. **reload 恢复语义**: editing 上下文恢复优先→编辑器单栏全屏（view 非持久化——
   启动默认今日 tab→tabletSplit 条件 view==='notes' 不满足）。用户回到刚才笔记 ✓;
   双栏形态属视图态非持久化面——合理语义如实断言
3. jitter 期 tab-bar 隐藏=编辑器全屏态（767 单栏+editing）——合理;断言用 app-shell

## DoD 逐项
- [x] 平板三档视口+旋转+记忆面全测（vitest 6+E2E 9）
- [x] 折叠过渡带回归断言（jitter×6 零崩溃+零 pageerror）
- [x] tsc/vitest 全绿（154/154 全量零回归）;E2E 9/9 本机实跑
- [x] 度量零侵入（U-10 Leo 面）/组件源码零改（U-12 纯测试 ✓——A-10 冻结面）
- [x] E2E 视口模拟零新依赖（playwright 既有+file:// 直开）

## 验证矩阵
vitest 154/154（含新 6）· E2E 9/9 · tsc 0 红（测文件 tsx 面）· CI 见终态

## 停手边界
- 复用率阈值门禁化——未碰（另卡）
- 真机折叠屏——E2E 模拟面为准 ✓
