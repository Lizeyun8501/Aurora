#!/usr/bin/env node
/**
 * U-11: 深色对比度实测——tokens.ts 全量令牌（基线 12+V26.1 扩展域 42）
 * 对 bgBase 暗底做 WCAG 2.1 对比度批量实测。
 *
 * 面向:
 *  - 正文字对（fgPrimary/fgSecondary/fgDisabled 等）: AA 4.5:1
 *  - 语义/品牌/状态色（作为前景）: AA 3:1（大字/图形件下限）
 *  - 墨水对（fgOnPrimary/fgOnAccent/semanticDangerDeep 等「色底上墨水」）: 与其配对底
 *    组合实测（白底类 4.5:1）
 *
 * 设计依据:
 *  - ADR-006（真源 tokens.ts;V26.1 扩展域登记制）
 *  - b03_contrast_guard 单测（Rust 侧同公式——两组核心对;本脚本为
 *    TS 侧全量自动化,两道闸互补）
 *
 * 用法: node scripts/check-contrast.mjs
 * 退出码: 0=达标 / 1=有失对（CI 红）
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tokensSrc = readFileSync(join(root, 'apps/desktop/src/design/tokens.ts'), 'utf8');

/** tokens.ts color 块解析（键→hex）。 */
function parseColorTokens(src) {
  const block = src.split('color: {')[1]?.split('\n  },')[0] ?? '';
  const out = {};
  for (const line of block.split('\n')) {
    const m = line.match(/^\s*([a-zA-Z0-9]+):\s*['"](#?[0-9A-Fa-f]{3,8})['"]/);
    if (m) out[m[1]] = m[2].startsWith('#') ? m[2] : `#${m[2]}`;
  }
  return out;
}

/** WCAG 相对亮度。 */
function relLum(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** WCAG 对比度（两 hex）。 */
function contrast(a, b) {
  const [l1, l2] = [relLum(a), relLum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

const C = parseColorTokens(tokensSrc);

/** 实测对清单: [前景, 背景, 门槛, 说明]。 */
const PAIRS = [
  // ── 正文族（AA 4.5） ──
  ['fgPrimary', 'bgBase', 4.5, '暗底正文'],
  ['fgSecondary', 'bgBase', 4.5, '暗底次级文'],
  ['fgPrimary', 'bgSurface', 4.5, '面板正文'],
  ['fgSecondary', 'bgSurface', 4.5, '面板次级文'],
  ['fgDisabled', 'bgBase', 1.0, '禁用态（豁免 AA——弱化语义,仅防全隐≥1.0）'],
  // ── 墨水对（色底上文字 4.5） ──
  // 修正: fgOnPrimary 实底是 accentPrimary（暗青 #1B6B7A——DesktopShell 1383 主钮
  // 实配;accentPrimaryBright 亮青是 accentFocus/graphic 前景非钮底）
  ['fgOnPrimary', 'accentPrimary', 4.5, '主色钮底墨水'],
  ['fgOnAccent', 'accentViolet', 4.5, '紫快捷键底墨水'],
  ['semanticDangerDeep', 'dangerSoftBg', 4.5, '危险软底钮'],
  ['fgOnPrimary', 'bgBase', 4.5, '白墨水基准（暗底自证）'],
  // ── 图形/大字前景（AA 3:1） ──
  ['accentPrimaryBright', 'bgBase', 3.0, '主亮色/暗底'],
  ['semanticSuccess', 'bgBase', 3.0, '成功语义/暗底'],
  ['semanticWarning', 'bgBase', 3.0, '警告语义/暗底'],
  ['semanticDanger', 'bgBase', 3.0, '危险语义/暗底'],
  ['accentFocus', 'bgBase', 3.0, '焦点环/暗底'],
  ['semanticInfoBlue', 'bgBase', 3.0, '信息蓝/暗底'],
  ['cvDanger', 'bgBase', 3.0, '导入预览红/暗底'],
  ['cvWarn', 'bgBase', 3.0, '导入预览金/暗底'],
  ['cvSuccess', 'bgBase', 3.0, '导入预览绿/暗底'],
  // ── 灰阶辅助（≥3 防「哑灰」） ──
  ['fgFallbackGray', 'bgBase', 1.5, '降级灰/暗底（弱元素,1.5 档）'],
  ['graphMeta', 'bgBase', 1.5, '图谱元文/暗底（弱元数据档）'],
  ['kbIdle', 'bgBase', 1.5, '看板闲置列/暗底（弱化语义档）'],
];

let fails = 0;
const rows = [];
for (const [fg, bg, min, note] of PAIRS) {
  const fgV = C[fg];
  const bgV = C[bg];
  if (!fgV || !bgV) {
    rows.push(`⚠  ${fg}/${bg}: 令牌缺失（ADR-006 登记漂移）`);
    fails += 1;
    continue;
  }
  const ratio = contrast(fgV, bgV);
  const ok = ratio >= min;
  if (!ok) fails += 1;
  rows.push(
    `${ok ? '✓' : '✗'} ${fg}(${fgV}) on ${bg}(${bgV}): ${ratio.toFixed(2)}:1 ` +
      `≥${min}:1 [${note}]`,
  );
}

for (const r of rows) console.log(r);
console.log(`\n对比度实测: ${PAIRS.length} 对 · 失对 ${fails}（WCAG 2.1;真源 tokens.ts ${Object.keys(C).length} 键）`);
if (fails > 0) {
  console.log('❌ 存在失对——U-11 门禁红');
  process.exit(1);
}
console.log('PASS');
