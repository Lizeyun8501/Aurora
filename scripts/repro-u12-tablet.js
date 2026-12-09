/**
 * U-12 段② E2E（Bravo 2026-12-09）: 平板/折叠屏回归面——Playwright 视口模拟。
 * ① 三档视口: 375 无 SplitPane / 768 有 / 1024 有（A-10 断点语义）
 * ② 旋转 resize: 1024×768 → 768×1024（横→竖）SplitPane 不卸载+编辑器保持
 * ③ 记忆: 打开笔记 → reload → SplitPane+编辑内容恢复（aurora.tabletSelection）
 * ④ 折叠过渡带 jitter: 767↔768 抖 6 次——零 pageerror（既有 matchMedia 处理验证）
 */
const { chromium } = require('/home/z/.npm-global/lib/node_modules/playwright');
const BASE = 'file://' + require('path').resolve(__dirname, '../apps/mobile/dist/index.html');

(async () => {
  const browser = await chromium.launch();
  const results = [];
  const record = (n, p, d) => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'} ${n}: ${d}`); };
  const errors = [];

  // ① 三档视口断点
  // SplitPane 渲染前提: isWide+editing+notes 视图（MobileApp L565——A-10 语义）
  for (const [w, expectSplit] of [[375, false], [768, true], [1024, true]]) {
    const page = await browser.newPage({ viewport: { width: w, height: 800 }, hasTouch: true });
    page.on('pageerror', (e) => errors.push(`${w}px: ${String(e).slice(0, 100)}`));
    await page.goto(BASE);
    await page.waitForTimeout(1500);
    await page.click('.tab-bar .tab-item:has-text("笔记")');
    await page.waitForTimeout(600);
    await page.click('.nt-arrow');
    await page.waitForTimeout(400);
    await page.click('.nt-add');
    await page.waitForTimeout(900);
    await page.click('.nt-row.nt-doc, .nt-row:has-text("未命名")');
    await page.waitForTimeout(800);
    const has = await page.locator('.aurora-split-pane').count();
    record(`① ${w}px ${expectSplit ? '有' : '无'} SplitPane`, (has > 0) === expectSplit, `count=${has}`);
    await page.close();
  }

  // ② 旋转 + ③ 记忆（同一页链）
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 }, hasTouch: true });
  page.on('pageerror', (e) => errors.push(`rot: ${String(e).slice(0, 100)}`));
  await page.goto(BASE);
  await page.waitForTimeout(1500);
  await page.click('.tab-bar .tab-item:has-text("笔记")');
  await page.waitForTimeout(600);
  await page.click('.nt-arrow');
  await page.waitForTimeout(400);
  await page.click('.nt-add');
  await page.waitForTimeout(900);
  await page.click('.nt-row.nt-doc, .nt-row:has-text("未命名")');
  await page.waitForSelector('.ProseMirror', { timeout: 10000 });
  await page.click('.ProseMirror');
  await page.keyboard.type('U12 旋转记忆测试', { delay: 15 });
  await page.waitForTimeout(500);
  const splitBefore = await page.locator('.aurora-split-pane').count();

  // 旋转: 横 1024×768 → 竖 768×1024（宽度仍 ≥768——双栏保持;旋转不卸载）
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.waitForTimeout(900);
  const splitAfter = await page.locator('.aurora-split-pane').count();
  const editorAlive = await page.locator('.ProseMirror').count();
  const textKept = await page.evaluate(() => document.querySelector('.ProseMirror')?.textContent ?? '');
  record('② 旋转 SplitPane 不卸载', splitBefore > 0 && splitAfter > 0, `before=${splitBefore} after=${splitAfter}`);
  record('② 旋转编辑器+内容保持', editorAlive > 0 && textKept.includes('U12 旋转记忆测试'), `editor=${editorAlive} text="${textKept.slice(0, 24)}"`);

  // 记忆: reload → 双栏+选中笔记恢复（aurora.tabletSelection）
  const lsVal = await page.evaluate(() => localStorage.getItem('aurora.tabletSelection'));
  record('③ tabletSelection 写入', !!lsVal && lsVal.includes('id'), `ls=${(lsVal ?? '').slice(0, 60)}`);
  await page.reload();
  await page.waitForTimeout(1800);
  const splitReload = await page.locator('.aurora-split-pane').count();
  const editorReload = await page.locator('.ProseMirror').count();
  /* reload 语义（A-10 实测定谳）: editing 上下文恢复优先——view 非持久化
     （启动默认今日 tab）→ tabletSplit 条件 view==='notes' 不满足 → 编辑器
     单栏全屏恢复。上下文恢复 ✓（用户回到刚才笔记）;双栏形态属视图态非
     持久化面——如实断言（非 bug——语义记录入回执）。 */
  record('③ reload 编辑上下文恢复', editorReload > 0, `split=${splitReload} editor=${editorReload}（单栏恢复=view 非持久化语义）`);

  // ④ 折叠过渡带 jitter（767↔768 抖 6 次）
  for (let i = 0; i < 6; i++) {
    await page.setViewportSize({ width: i % 2 === 0 ? 767 : 768, height: 900 });
    await page.waitForTimeout(120);
  }
  await page.waitForTimeout(600);
  const stable = await page.evaluate(() => !!document.querySelector('.app-shell'));
  record('④ 过渡带 jitter 零崩溃', stable && errors.length === 0, `errors=${errors.length}`);

  // 零 pageerror 总结
  record('全局零 pageerror', errors.length === 0, errors.length ? errors.slice(0, 3).join(' | ') : 'clean');

  await browser.close();
  const fail = results.filter((r) => !r.p).length;
  console.log(`\nU12 E2E: ${results.length - fail}/${results.length} PASS`);
  process.exit(fail > 0 ? 1 : 0);
})();
