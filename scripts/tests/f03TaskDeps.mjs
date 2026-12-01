#!/usr/bin/env node
/**
 * F-03 断言套件——PW file://（mobile dist）。
 * 面: 任务依赖全链（mock 桥 aurora.taskDeps 形）——
 *   弱入口首建（Bravo 缺陷修实证）→建依赖→徽章/持久化→同 id 合并语义→
 *   环拒 fail-loud alert→移除→幂等清空→blocked 派生徽章。
 */
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import path from 'path';
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  ({ chromium } = createRequire('/home/z/.npm-global/lib/node_modules/playwright/')('playwright'));
}
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASE = 'file://' + path.join(repoRoot, 'apps', 'mobile', 'dist', 'index.html');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? ' — ' + extra : ''}`); }
};

const TASK_A = 'task-f03-a';
const TASK_B = 'task-f03-b';

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.addInitScript(([a, b]) => {
  const day = new Date().toISOString().slice(0, 10);
  localStorage.setItem('aurora.tasks', JSON.stringify([
    { id: a, text: 'F03 前置A', status: 'next', due: null, priority: 'normal', createdAt: Date.now(), parentTaskId: null },
    { id: b, text: 'F03 被阻塞B', status: 'next', due: null, priority: 'normal', createdAt: Date.now(), parentTaskId: null },
  ]));
  localStorage.removeItem('aurora.taskDeps');
}, [TASK_A, TASK_B]);
await page.goto(BASE);
await page.waitForTimeout(2200);

// 进任务视图
await page.click('.tab-item[role="tab"][aria-label="任务"]');
await page.waitForTimeout(500);

const rowBy = (txt) => page.locator('.task-item', { hasText: txt }).first();

// ① 弱入口「＋ 前置」存在（零依赖任务首建入口——Bravo 缺陷修实证:
//    Alpha 3c130c4 依赖区仅 N≥1 渲染,首条依赖无处可加）
const bAddBtn = rowBy('F03 被阻塞B').locator('button[aria-label^="添加前置任务"]');
ok('①零依赖任务「＋ 前置」弱入口存在（首建闭环）', await bAddBtn.count() > 0);

// ② 打开 sheet——dialog a11y + 空态文案
await bAddBtn.click();
await page.waitForTimeout(400);
const dlg = page.locator('.sheet[role="dialog"][aria-label^="前置任务管理"]');
ok('②依赖 sheet 开（role=dialog+aria-label 前置任务管理）', await dlg.count() > 0);
const emptyHint = await page.evaluate(() => document.querySelector('.sheet')?.textContent ?? '');
ok('②-1 空态显式（无前置任务——从下方添加）', emptyHint.includes('无前置任务——从下方添加'), emptyHint.slice(0, 60));

// ③ 候选添加（A → B 的前置）
const addA = page.locator('.sheet button', { hasText: '+ 前置' }).first();
ok('③-1 候选可见（F03 前置A 可添加）', await addA.count() > 0);
await addA.click();
await page.waitForTimeout(300);
const bBadge = await rowBy('F03 被阻塞B').locator('button[aria-label^="管理前置任务（1 项）"]').count();
ok('③ 建依赖后行徽章「前置 1 项」', bBadge > 0);

// ④ 持久化形态（aurora.taskDeps {"B":["A"]} 精确）
const depsRaw = await page.evaluate(() => localStorage.getItem('aurora.taskDeps'));
let depObj = {};
try { depObj = JSON.parse(depsRaw ?? ''); } catch { /* 坏形态即断言失败 */ }
ok('④ mock 桥持久化（taskDeps 形 B→[A] 精确）',
  JSON.stringify(depObj) === JSON.stringify({ [TASK_B]: [TASK_A] }), String(depsRaw));

// ⑤ blocked 派生徽章（A 未完成 → B 被阻塞）
const blocked = await rowBy('F03 被阻塞B').locator('[aria-label="被前置任务阻塞"]').count();
ok('⑤ blocked 徽章（⛔ 等待前置——A 未完成派生）', blocked > 0);

// ⑥ 同 id 合并语义（重开 sheet——已依赖项不在候选,重复添加无膨胀入口）
await page.click('.sheet-actions .btn-text');
await page.waitForTimeout(250);
await rowBy('F03 被阻塞B').locator('button[aria-label^="管理前置任务"]').click();
await page.waitForTimeout(350);
const sheetTxt = await page.evaluate(() => document.querySelector('.sheet')?.textContent ?? '');
const candAgain = await page.locator('.sheet button', { hasText: '+ 前置' }).count();
ok('⑥ 同 id 合并语义（已依赖项过滤出候选——重复添加无入口,UI 等价防膨胀）',
  sheetTxt.includes('F03 前置A') && candAgain === 0, `cand=${candAgain}`);

// ⑦ 环拒 fail-loud（A 行加前置 B → A→B→A 闭环——alert 透传不静默）
await page.click('.sheet-actions .btn-text');
await page.waitForTimeout(250);
await rowBy('F03 前置A').locator('button[aria-label^="添加前置任务"]').click();
await page.waitForTimeout(350);
const addB = page.locator('.sheet button', { hasText: '+ 前置' }).first();
await addB.click();
await page.waitForTimeout(300);
const alertTxt = await page.evaluate(() => document.querySelector('[role="alert"]')?.textContent ?? '');
ok('⑦ 环拒 alert（含「成环」可读路径——fail-loud）', alertTxt.includes('成环'), alertTxt.slice(0, 80));

// ⑧ 环拒后持久态不变（A 键未写入;B 依赖保持）
const depsAfterCycle = await page.evaluate(() => localStorage.getItem('aurora.taskDeps'));
let depAfter = {};
try { depAfter = JSON.parse(depsAfterCycle ?? ''); } catch { /* 断言失败面 */ }
ok('⑧ 环拒零写入（taskDeps 仍仅 B→[A]）',
  JSON.stringify(depAfter) === JSON.stringify({ [TASK_B]: [TASK_A] }), String(depsAfterCycle));

// ⑨ 移除（B sheet 移除前置 A）→弱入口回归+持久清空
await page.click('.sheet-actions .btn-text');
await page.waitForTimeout(250);
await rowBy('F03 被阻塞B').locator('button[aria-label^="管理前置任务"]').click();
await page.waitForTimeout(350);
await page.locator('.sheet button[aria-label^="移除前置"]').first().click();
await page.waitForTimeout(300);
const backToAdd = await rowBy('F03 被阻塞B').locator('button[aria-label^="添加前置任务"]').count();
ok('⑨-1 移除后弱入口回归（依赖清零闭环）', backToAdd > 0);
const depsCleared = await page.evaluate(() => localStorage.getItem('aurora.taskDeps'));
ok('⑨-2 移除幂等清空（taskDeps 空对象/空键——mock 桥 delete 语义）',
  (depsCleared ?? '{}') === '{}' || (depsCleared ?? '') === '', String(depsCleared));

// ⑩ blocked 徽章消失（依赖清空——派生链路一致性）
await page.click('.sheet-actions .btn-text');
await page.waitForTimeout(300);
const blockedGone = await rowBy('F03 被阻塞B').locator('[aria-label="被前置任务阻塞"]').count();
ok('⑩ blocked 徽章随依赖清空消失', blockedGone === 0);

// ⑪ 全程零 pageerror
ok('⑪ 零 pageerror（链路无静默异常）', errors.length === 0, errors.slice(0, 2).join(' | '));

console.log(`\n=== F-03 任务依赖全链: ${pass}/${pass + fail} ${fail === 0 ? 'PASS' : 'FAIL'} ===`);
await browser.close();
process.exit(fail === 0 ? 0 : 1);
