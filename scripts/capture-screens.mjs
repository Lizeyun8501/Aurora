#!/usr/bin/env node
/**
 * F-14: 界面设计资产入仓——截图自动化（Playwright + vite preview）。
 *
 * 链路: `npm --prefix apps/desktop run build` → `vite preview`（browser-mock
 * 态——bootstrap 判无 tauri APIs 即 mock 数据面）→ Playwright 逐视图截图
 * → docs/design/screens/<view>.png + manifest.json（视图元数据索引）。
 *
 * 视图清单（与 MainView 枚举对齐——DesktopShell 视图路由面）:
 * today / notes / tasks / calendar / canvas / graph / tag / review / plugins
 *
 * 用法: node scripts/capture-screens.mjs [--views today,notes] [--full]
 *   --full    全视图（默认核心四视图）
 * 产物: docs/design/screens/*.png + manifest.json
 * 门禁: 截图非零字节+manifest 更新——CI 可后续挂（artifact 归档）。
 */
import { mkdirSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'docs/design/screens');

const VIEWS = {
  today:    { nav: 'today',    zh: '今日视图', caption: '今日视图（收件箱/今日/后续三区+红徽标逾期）' },
  notes:    { nav: 'notes',    zh: '全部笔记', caption: '笔记列表（树形侧栏+列表+编辑器三栏）' },
  tasks:    { nav: 'tasks',    zh: '待办',    caption: '任务视图（TodoView——F-03 依赖 UI 宿主）' },
  calendar: { nav: 'calendar', zh: '日历',    caption: '日历面板（A-08 双端对称——周格）' },
  canvas:   { nav: 'canvas',   zh: '画布',    caption: '画布视图（CanvasView 节点/面板）' },
  graph:    { nav: 'graph',    zh: '图谱',    caption: '图谱视图（GraphPanel 十色）' },
  tag:      { nav: 'tag',      zh: '标签',    caption: '标签视图' },
  review:   { nav: 'review',   zh: '复习',    caption: '复习视图（FSRS 统计面板 R17）' },
  plugins:  { nav: 'plugins',  zh: '插件',    caption: '插件视图（PluginsView 软底钮）' },
};

const argv = process.argv.slice(2);
const full = argv.includes('--full');
const viewsIdx = argv.indexOf('--views');
const wantList = viewsIdx >= 0 ? argv[viewsIdx + 1].split(',') : null;
const targets = wantList
  ? Object.fromEntries(wantList.map((k) => [k, VIEWS[k]]).filter(([, v]) => v))
  : full ? VIEWS : { today: VIEWS.today, notes: VIEWS.notes, tasks: VIEWS.tasks, calendar: VIEWS.calendar };

mkdirSync(OUT, { recursive: true });

async function main() {
  const { chromium } = await import('playwright');
  // 1. preview 服务器
  const preview = spawn('npx', ['vite', 'preview', '--port', '4399', '--strictPort'], {
    cwd: join(root, 'apps/desktop'),
    stdio: 'pipe',
  });
  await new Promise((res) => {
    preview.stdout.on('data', (d) => { if (String(d).includes('Local')) res(); });
    setTimeout(res, 5000);
  });

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const manifest = [];
  const stamp = new Date().toISOString().slice(0, 10);

  try {
    for (const [key, meta] of Object.entries(targets)) {
      await page.goto('http://localhost:4399/', { waitUntil: 'networkidle' });
      await page.waitForTimeout(600); // mock 数据渲染
      // 视图导航: 侧栏中文导航词（ShellSidebar 118 三元惯例）+data-view 双路
      const clicked = await page.evaluate((zh) => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes(zh))
          || document.querySelector('[data-view]');
        if (btn) { btn.click(); return true; }
        return false;
      }, meta.zh);
      await page.waitForTimeout(400);
      const file = `${key}.png`;
      await page.screenshot({ path: join(OUT, file), fullPage: false });
      const size = existsSync(join(OUT, file)) ? statSync(join(OUT, file)).size : 0;
      manifest.push({ view: key, file, bytes: size, viewport: '1440x900', caption: meta.caption, date: stamp, nav_ok: clicked });
      console.log(`${size > 0 ? '✓' : '✗'} ${file} ${size}B nav=${clicked}`);
    }
  } finally {
    await browser.close();
    preview.kill('SIGTERM');
  }

  const manifestFile = join(OUT, 'manifest.json');
  let history = [];
  if (existsSync(manifestFile)) {
    history = JSON.parse(await (await import('node:fs')).readFileSync(manifestFile, 'utf8')).history || [];
  }
  writeFileSync(manifestFile, JSON.stringify({ generated: stamp, views: manifest, history: [...history.slice(-19), { date: stamp, count: manifest.length }] }, null, 2));
  const bad = manifest.filter((m) => m.bytes <= 0 || !m.nav_ok);
  console.log(`\nF-14 截图: ${manifest.length} 视图 · 失败 ${bad.length}${bad.length ? '（' + bad.map((b) => b.view).join(',') + '）' : ''}`);
  if (bad.length) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
