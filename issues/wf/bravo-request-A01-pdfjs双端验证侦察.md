# 侦察报告 · A-01 pdfjs-dist 动态 chunk 双端验证（Bravo · 2026-12-17 · 窗口期）

## 一、现况（F-02 二段已落——A-01=验证卡非实现卡）

| 面 | 实况 |
|---|---|
| 懒加载 | `AttachmentPreview.tsx:108` dynamic `import('pdfjs-dist')`（~900KB gzip——仅首个 PDF 预览时装载;主 bundle 零增） |
| 渲染 | 首页+页码指示简版（多页滚动另卡——L96 注释明） |
| **降级面** | catch→setErr→`role="alert"` 错误 UI+PDF_BUDGET_NOTE（L124-135）——**canvas 2d 不可用（WebView 兼容）显式 throw**（L116） |
| 测面 | AttachmentPreview.test.tsx L141 pdf 路由用例（MIME 分派）——**无 pdf 失败降级断言、无 chunk 边界断言**（本侦察可落项） |
| worker | 未配 workerSrc→pdfjs fake worker（主线程解析——兼容优先;性能另议） |

## 二、验证矩阵（卡面三件——本机/CI 可落 vs TA 真机）

### ① 懒加载边界测（**本机/CI 可落**——vitest+build 产物）
- vitest: `vi.mock('pdfjs-dist', () => { throw ... })`（或 import 失败模拟）→
  断言 `role="alert"`+「PDF 渲染失败」文案+PDF_BUDGET_NOTE 显——**失败降级面
  断言**（卡面明列）;现有测零此用例=缺口
- chunk 分离: vite build（desktop/mobile 双端）→产物 grep `pdfjs`/chunk 名/大小
  ——主 bundle 不含 pdfjs 特征串+chunk ~900KB 级——落脚本（tools/）供 CI/TA

### ② 桌面 WebView2（TA 真机——Windows/macOS）
- 开应用→附件面板传 PDF→首开延迟感知（chunk 拉取）→首页渲染→页码切换
- 失败面: 断网/删 chunk（devtools block chunk URL）→降级 UI（非白屏）
- DevTools Network: 确认 pdfjs chunk **仅首 PDF 请求时**拉（首屏无）

### ③ Android WebView（TA 真机——E25 同机）
- 同上步骤（移动附件预览入口）+**低配/冷启观察**（fake worker 主线程解析
  大 PDF 卡顿边界——>10MB PDF 观察即可,不阻断）
- Android System WebView 版本记录（pdfjs 4.x 需 ES2020+——Android 10+
  WebView 100+ 预期;老设备=降级面验证机会）

## 三、边界
- 实现面零改（除非验证暴露问题——另卡）;Bravo 可落=①vitest 降级测+chunk
  脚本（shared/ui-components+tools——Bravo UI 领地 ✓）
- 真机结论 TA 回帖即 A-01 验收（PW 断言不替代真机——VIVO 第九纪律）

## 四、预估
①=0.3 人日（Bravo 直做——待 Leo 批「侦察结论执行」）;②③=TA 真机各 15min。
卡面估 2 人日（含实现假设——实现已落,实况=验证 0.3+真机 0.5）。

## 五、请求
Leo 批: Bravo 落①（vitest 降级测+chunk 边界脚本）+清单交 TA 真机②③——
批复即做（shared 域内零争议）。
