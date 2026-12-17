#!/usr/bin/env node
// A-01①（V27）chunk 分离验证脚本——pdfjs-dist 动态 chunk 边界断言。
// 用法: node tools/check-pdfjs-chunk.mjs [dist-dir]
//   dist-dir 缺省 apps/desktop/dist（vite build 产物）。
// 断言: ①主入口 chunk 零 pdfjs 特征串（懒加载成立——主 bundle 不背 900KB）
//       ②存在独立 chunk 含 pdfjs 特征串且体积在预算带（~300KB–1.5MB，
//         gzip ~900KB 级的非压缩带——过小=可疑裁剪,过大=预算超）
// 退出码: 全过 0;任一失败 1（CI/TA 手测口径;U-16 同形 warn-only 不设——
// 本脚本为验证工具非门禁,CI 接线另议）。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dist = process.argv[2] ?? 'apps/desktop/dist';
const assetsDir = join(dist, 'assets');
// pdfjs 特有特征串（不用泛名 getDocument——主包含 mermaid/DOM 同名串假阳性实证）
const SIGS = ['GlobalWorkerOptions', 'pdfjs'];

const files = readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
// 入口以 index.html 引用为准（dist 可含多 index-*.js——引用者唯一）
let entry;
try {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const m = html.match(/src="\/assets\/(index-[^"]+\.js)"/);
  entry = m ? [m[1]] : [];
} catch { entry = []; }
if (!entry.length) entry = files.filter((f) => /^index-.*\.js$/.test(f));
if (!entry.length) { console.error(`✗ ${assetsDir} 无 index-*.js 入口 chunk`); process.exit(1); }

const read = (f) => readFileSync(join(assetsDir, f), 'utf8');
const hits = (s) => SIGS.filter((k) => s.includes(k));

let fail = 0;
// ① 主入口零 pdfjs 特征
for (const f of entry) {
  const h = hits(read(f));
  if (h.length) { console.error(`✗ 主入口 ${f} 含 pdfjs 特征串 ${JSON.stringify(h)}——懒加载失效`); fail = 1; }
  else console.log(`✓ 主入口 ${f} 零 pdfjs 特征串`);
}
// ② 独立 chunk 含特征+体积带
const pdfChunks = files.filter((f) => hits(read(f)).length > 0);
if (!pdfChunks.length) { console.error('✗ 无含 pdfjs 特征的独立 chunk（build 可能未含 PDF 面或特征串漂移）'); process.exit(1); }
for (const f of pdfChunks) {
  const kb = (statSync(join(assetsDir, f)).size / 1024).toFixed(0);
  const ok = statSync(join(assetsDir, f)).size > 300 * 1024 && statSync(join(assetsDir, f)).size < 1.5 * 1024 * 1024;
  console.log(`${ok ? '✓' : '✗'} pdfjs chunk ${f}（${kb}KB——预算带 300KB–1.5MB）`);
  if (!ok) fail = 1;
}
process.exit(fail);
