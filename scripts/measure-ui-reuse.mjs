#!/usr/bin/env node
// U-10 复用率度量（2026-12-08 Leo 直执行）——纯静态扫描,零侵入零依赖。
//
// 口径（docs/evidence/ui-reuse-baseline.md 同步记载）:
//   - 组件 JSX 用点: `<Ident` 出现处;Ident 分类=shared（import 自
//     @aurora/ui-components/@aurora/shared-types 等共享包）/local（应用域定义）。
//   - 复用率 = shared 用点 / (shared + local 用点)——按 app 分列+合计。
//   - 重复实现嗅探: 组件 className 签名（组件内 JSX class 字符串集）Jaccard ≥0.6
//     的 local↔shared 对列为嫌疑（启发式,人工复核后裁决——非门禁）。
// 用法: node scripts/measure-ui-reuse.mjs [--json out.json]
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SHARED_PKG = /@aurora\/(ui-components|shared-types|ai-gateway)/;

/** 递归收 .tsx/.ts 源文件（跳测试/构建产物）。 */
function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === '__tests__' || e.name === 'node_modules' || e.name === 'dist') continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(tsx|ts)$/.test(e.name)) out.push(p);
  }
  return out;
}

/** 组件 className 签名: 文本中 className="..." / class:`...` 字符串集。 */
function classSignature(src) {
  const sig = new Set();
  for (const m of src.matchAll(/className=["'`]([^"'`]+)["'`]/g)) {
    for (const c of m[1].split(/\s+/)) if (c && !c.includes('${')) sig.add(c);
  }
  return sig;
}

/** 文件级解析: import 的共享标识符 + 本文件定义的组件名 + JSX 用点。 */
function scanFile(path) {
  const src = readFileSync(path, 'utf8');
  const sharedIds = new Set();
  for (const m of src.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"](@aurora\/[a-z-]+)['"]/g)) {
    if (SHARED_PKG.test(m[2])) for (const id of m[1].split(',')) {
      const n = id.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim();
      if (n) sharedIds.add(n);
    }
  }
  // 本文件组件定义（组件=顶层 function/const 生成 JSX——启发式）
  const localDefs = new Set();
  for (const m of src.matchAll(/^(?:export\s+)?(?:function|const)\s+([A-Z][A-Za-z0-9]*)\s*[=(]/gm)) {
    localDefs.add(m[1]);
  }
  // JSX 用点
  const jsxUses = [];
  for (const m of src.matchAll(/<([A-Z][A-Za-z0-9]*)[\s/>]/g)) jsxUses.push(m[1]);
  return { path, src, sharedIds, localDefs, jsxUses, sig: classSignature(src) };
}

// ── 扫描三域 ──
const domains = [
  { name: 'desktop', files: walk(join(ROOT, 'apps/desktop/src')) },
  { name: 'mobile', files: walk(join(ROOT, 'apps/mobile/src')) },
];
const sharedFiles = walk(join(ROOT, 'shared/ui-components/src'));

const appScans = domains.map(d => ({ ...d, scans: d.files.map(scanFile) }));
const sharedScans = sharedFiles.map(scanFile);

// 共享组件导出面（共享域本地定义的并集）
const sharedExported = new Set();
for (const s of sharedScans) for (const n of s.localDefs) sharedExported.add(n);
// 应用域定义并集（跨文件复用的 local 组件池）
const appLocal = new Map(); // name -> {apps:Set, sig:Set, defSites:[]}
for (const d of appScans) for (const s of d.scans) {
  for (const n of s.localDefs) {
    if (!appLocal.has(n)) appLocal.set(n, { apps: new Set(), sig: new Set(), defSites: [] });
    const r = appLocal.get(n);
    r.apps.add(d.name); r.defSites.push(relative(ROOT, s.path));
    for (const c of s.sig) r.sig.add(c);
  }
}

// ── 度量 ──
const perApp = {};
let totalShared = 0, totalLocal = 0;
for (const d of appScans) {
  let sharedUses = 0, localUses = 0;
  const localIdents = new Set();
  for (const s of d.scans) for (const n of s.localDefs) localIdents.add(n);
  for (const s of d.scans) for (const u of s.jsxUses) {
    if (s.sharedIds.has(u) || sharedExported.has(u)) sharedUses++;
    else if (localIdents.has(u)) localUses++;
    // 既非 shared 也非 local——多为 HTML/三方的 DOM 标签大写组件罕见,不计
  }
  perApp[d.name] = { files: d.files.length, sharedUses, localUses,
    reuseRate: (sharedUses + localUses) ? +(sharedUses / (sharedUses + localUses)).toFixed(3) : null };
  totalShared += sharedUses; totalLocal += localUses;
}

// 重复实现嫌疑: local 组件签名 vs 共享组件签名 Jaccard ≥0.6（双向比对共享导出面）
const suspects = [];
for (const [lname, l] of appLocal) {
  if (l.sig.size < 4) continue; // 签名太薄不判
  let best = null;
  for (const s of sharedScans) for (const sname of s.localDefs) {
    const ssig = s.sig;
    if (ssig.size < 4) continue;
    const inter = [...l.sig].filter(c => ssig.has(c)).length;
    const union = new Set([...l.sig, ...ssig]).size;
    const j = inter / union;
    if (j >= 0.6 && (!best || j > best.j)) best = { name: sname, j: +j.toFixed(2) };
  }
  if (best) suspects.push({ local: lname, defSites: l.defSites.slice(0, 2), sharedMatch: best.name, jaccard: best.j });
}

// ── 输出 ──
const report = {
  generatedAt: new Date().toISOString(),
  scope: ['apps/desktop/src', 'apps/mobile/src', 'shared/ui-components/src'],
  sharedExportedComponents: sharedExported.size,
  perApp,
  overall: { sharedUses: totalShared, localUses: totalLocal,
    reuseRate: (totalShared + totalLocal) ? +(totalShared / (totalShared + totalLocal)).toFixed(3) : null },
  duplicationSuspects: suspects,
  method: 'JSX 用点分类（shared import/导出面 vs 应用域定义）;className 签名 Jaccard≥0.6 启发式嫌疑——人工复核裁决,非门禁',
};

const jsonArg = process.argv.indexOf('--json');
if (jsonArg > 0) writeFileSync(process.argv[jsonArg + 1], JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
console.log(`\n[ui:reuse] overall reuse=${report.overall.reuseRate} shared=${totalShared} local=${totalLocal} suspects=${suspects.length}（复用率=shared 用点/全部组件用点;嫌疑为启发式非裁决）`);

// ── U-16 阈值门禁（warn-only 起步——度量先行→CI 观测→再议阻断） ──
// 基线 0.417（U-10 a1ed4ea 入档,2026-12-08）;阈值=下浮容忍 0.40。
// 跌破=告警可见（CI 日志+本地）;--strict 时 exit 1（本期不启用——阈值化成熟另裁决）。
const THRESHOLD = 0.40;
const checkIdx = process.argv.indexOf('--check');
const strictIdx = process.argv.indexOf('--strict');
if (checkIdx > 0 || strictIdx > 0) {
  const r = report.overall.reuseRate;
  if (r !== null && r < THRESHOLD) {
    console.error(`⚠️ [ui:reuse] 复用率 ${r} 低于阈值 ${THRESHOLD}（基线 0.417——趋势下滑,人工复核 shared 化机会）`);
    if (strictIdx > 0) process.exit(1);
  } else {
    console.log(`✅ [ui:reuse] 阈值检查过（${r} ≥ ${THRESHOLD}）`);
  }
}
