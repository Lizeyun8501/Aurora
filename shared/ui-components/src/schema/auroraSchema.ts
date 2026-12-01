/**
 * Aurora ProseMirror Schema — V19 §35 · DK-0F 合并版
 *
 * 2026-09-25（editor-uplift 卡）：共享层设计版（334 行，TipTap re-export，
 * 双端零使用）与 mobile 实战版（168 行，真机编辑器绑定）合并。
 * 合并基线：**mobile 实战语义优先**（RichEditor/auroraEditor 的 loro 绑定
 * 硬约束），共享层增量（table 系 / ai_suggestion / highlight mark / 类型
 * 与常量导出面）原样并入。
 *
 * 冲突裁决（与 RichEditor toolbar / dk05mv 数据链一致）：
 * - code_block（带 language）取代设计版 code
 * - task_block attrs = { checked, task_id }（GTD 双向绑定 tasks 容器）
 * - embed attrs = { embed_type, url, title }（draggable）
 * - marks 用 strong/em 命名 + underline/strikethrough 全量
 * - 列表经 addListNodes 注入（bullet_list/ordered_list/list_item）
 * - horizontal_rule 取代 divider（AURORA_BLOCK_TYPES.DIVIDER 保留键名）
 *
 * import 为原生 prosemirror-model —— TipTap 已随 DK-0F 移除（ADR-005 D2）。
 */

import tokens from '@aurora/design-tokens';
import { Schema, type NodeSpec, type MarkSpec, type Node as ProseNode, type Mark } from 'prosemirror-model';
import type { DOMOutputSpec } from 'prosemirror-model';
import OrderedMap from 'orderedmap';
import { addListNodes } from 'prosemirror-schema-list';

// ── Aurora 自定义属性类型 ─────────────────────────────────────

export interface TaskBlockAttrs {
  /** 勾选状态（与 GTD tasks 容器双向绑定） */
  checked: boolean;
  /** 关联的 GTD 任务 ID */
  task_id: string | null;
}

export interface EmbedAttrs {
  /** 嵌入类型：link | image | file | map | web | video | audio（E24 扩媒体三系） */
  embed_type: 'link' | 'image' | 'file' | 'map' | 'web' | 'video' | 'audio';
  /** 嵌入资源 URL */
  url: string;
  /** 显示标题 */
  title: string;
}

export interface AISuggestionAttrs {
  /** 建议类型：grammar | rewrite | continue | summarize */
  suggestionType: 'grammar' | 'rewrite' | 'continue' | 'summarize';
  /** 建议来源模型 */
  model: string;
  /** 是否已接受 */
  accepted: boolean;
}

// ── 节点定义（mobile 实战版 + 共享层增量） ─────────────────────

const baseNodes: Record<string, NodeSpec> = {
  doc: { content: 'block+' },

  paragraph: {
    group: 'block',
    content: 'inline*',
    toDOM: () => ['p', 0],
    parseDOM: [{ tag: 'p' }],
  },

  heading: {
    group: 'block',
    content: 'inline*',
    attrs: { level: { default: 1, validate: 'integer' } },
    toDOM: (node: ProseNode) => [`h${node.attrs.level}`, 0],
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
      tag: `h${level}`,
      getAttrs: () => ({ level }),
    })),
  },

  // 代码块（带语言标注；取代设计版 code —— RichEditor toolbar 绑定）
  code_block: {
    group: 'block',
    content: 'text*',
    marks: '',
    code: true,
    attrs: { language: { default: 'plaintext' } },
    toDOM: (node: ProseNode) => [
      'pre',
      { 'data-language': node.attrs.language },
      ['code', 0],
    ],
    parseDOM: [
      {
        tag: 'pre',
        getAttrs: (dom: HTMLElement) => ({
          language: dom.getAttribute('data-language') || 'plaintext',
        }),
      },
    ],
  },

  // V19 §35.1 任务块 — GTD 集成（勾选状态双向绑定 tasks 容器）
  task_block: {
    group: 'block',
    content: 'inline*',
    attrs: {
      checked: { default: false, validate: 'boolean' },
      task_id: { default: null },
    },
    toDOM: (node: ProseNode) => [
      'div',
      {
        class: 'task-block',
        'data-checked': String(node.attrs.checked),
        'data-task-id': node.attrs.task_id || '',
      },
      0,
    ],
    parseDOM: [
      {
        tag: 'div.task-block',
        getAttrs: (dom: HTMLElement) => ({
          checked: dom.getAttribute('data-checked') === 'true',
          task_id: dom.getAttribute('data-task-id') || null,
        }),
      },
    ],
  },

  // V19 §35.1 嵌入块 — 外部资源（图片/附件/地图/网页卡片）
  embed: {
    group: 'block',
    attrs: {
      // E24（TA 22:13）: 扩 video | audio——图/视/音链接媒体三系
      embed_type: { default: 'link' }, // link | image | file | map | web | video | audio
      url: { default: '' },
      title: { default: '' },
    },
    draggable: true,
    // E24: embed_type 分支真渲染（img/video/audio/file 卡）;contenteditable 假体防光标入
    toDOM: (node: ProseNode) => {
      const t = String(node.attrs.embed_type ?? 'link');
      const url = String(node.attrs.url ?? '');
      const common = { class: 'embed-block', 'data-embed-type': t, 'data-url': url, contenteditable: 'false' };
      if (t === 'image' && url) return ['div', common, ['img', { class: 'embed-media', src: url, alt: node.attrs.title || '图片' }]];
      if (t === 'video' && url) return ['div', common, ['video', { class: 'embed-media', src: url, controls: 'controls', preload: 'metadata' }]];
      if (t === 'audio' && url) return ['div', common, ['audio', { class: 'embed-media', src: url, controls: 'controls', preload: 'metadata' }]];
      if (t === 'file') return ['div', common, ['span', { class: 'embed-file-tag' }, '📎'], ['span', { class: 'embed-file-name' }, node.attrs.title || url || '附件']];
      return ['div', common, node.attrs.title || url];
    },
    parseDOM: [
      {
        tag: 'div.embed-block',
        getAttrs: (dom: HTMLElement) => ({
          embed_type: dom.getAttribute('data-embed-type') || 'link',
          url: dom.getAttribute('data-url') || '',
          title: dom.textContent || '',
        }),
      },
    ],
  },

  blockquote: {
    group: 'block',
    content: 'block+',
    toDOM: () => ['blockquote', 0],
    parseDOM: [{ tag: 'blockquote' }],
  },

  // ===== E24（TA 22:13）: 容器块三系——提示块/超级块/页签块 =====
  /** 提示块（思源 callout 五系+图1 VLM: Note/Tip/Important/Warning/Caution）*/
  callout: {
    group: 'block',
    content: 'block+',
    attrs: { style: { default: 'note' } }, // note|tip|important|warning|caution
    toDOM: (node: ProseNode) => ['div', { class: 'callout-block', 'data-callout': node.attrs.style }, 0],
    parseDOM: [{
      tag: 'div.callout-block',
      getAttrs: (dom: HTMLElement) => ({ style: dom.getAttribute('data-callout') || 'note' }),
    }],
  },
  /** 超级块横/纵（VIVO 布局容器——横 flex/纵堆叠） */
  super_block: {
    group: 'block',
    content: 'block+',
    attrs: { dir: { default: 'v' } }, // v|h
    toDOM: (node: ProseNode) => ['div', { class: `super-block super-${node.attrs.dir}`, 'data-dir': node.attrs.dir }, 0],
    parseDOM: [{
      tag: 'div.super-block',
      getAttrs: (dom: HTMLElement) => ({ dir: dom.getAttribute('data-dir') === 'h' ? 'h' : 'v' }),
    }],
  },
  /** 页签块（VIVO tabs 容器——单页内容组;tab 切换由 attrs.active） */
  tabs_block: {
    group: 'block',
    content: 'block+',
    attrs: { labels: { default: '[]' }, active: { default: 0 } }, // labels=JSON 名单
    toDOM: (node: ProseNode) => {
      let labels: string[] = [];
      try { labels = JSON.parse(String(node.attrs.labels)) as string[]; } catch { labels = []; }
      return ['div', { class: 'tabs-block', 'data-labels': node.attrs.labels, 'data-active': String(node.attrs.active) },
        ['div', { class: 'tabs-block-nav', contenteditable: 'false' },
          ...labels.map((l, i) => ['button', { class: `tabs-block-tab ${i === node.attrs.active ? 'on' : ''}`, 'data-tab': String(i) }, l]),
        ],
        ['div', { class: 'tabs-block-body' }, 0],
      ] as unknown as DOMOutputSpec;
    },
    parseDOM: [{
      tag: 'div.tabs-block',
      getAttrs: (dom: HTMLElement) => ({
        labels: dom.getAttribute('data-labels') || '[]',
        active: Number(dom.getAttribute('data-active') || 0),
      }),
    }],
  },

  // ── 表格节点（共享层增量，DK-05 后续切片接入编辑 UI） ──
  // DK-2.7 切片四：table.content 改 group 表达（rowish+）——存量文档全
  // table_row 依然合法（零破坏），新文档首行可 table_header（th 语义）。
  table: {
    group: 'block',
    content: 'rowish+',
    toDOM: () => ['table', ['tbody', 0]],
    parseDOM: [{ tag: 'table' }],
  },

  table_row: {
    group: 'rowish',
    content: 'table_cell+',
    toDOM: () => ['tr', 0],
    parseDOM: [{ tag: 'tr' }],
  },

  // 表头行（v1 语义：GFM 首行——th DOM 浏览器默认粗体零 CSS；与
  // table_row 同 group 可混排/互换——mdToNodes 首行产出本类型）
  table_header: {
    group: 'rowish',
    content: 'table_cell+',
    toDOM: () => ['thead', ['tr', 0]],
    parseDOM: [{ tag: 'thead' }, { tag: 'tr', getAttrs: () => ({}) }],
  },

  table_cell: {
    content: 'block+',
    attrs: {
      colspan: { default: 1 },
      rowspan: { default: 1 },
    },
    toDOM: (node: ProseNode) => [
      'td',
      { colspan: node.attrs.colspan, rowspan: node.attrs.rowspan },
      0,
    ],
    parseDOM: [{ tag: 'td' }],
  },

  // 分割线（实战命名 horizontal_rule；设计版 divider 键名保留于常量表）
  horizontal_rule: {
    group: 'block',
    toDOM: () => ['hr'],
    parseDOM: [{ tag: 'hr' }],
  },

  // A-05: 块引用（transclusion）——((noteId)) / ((noteId#anchor)) 只读嵌入卡
  //（渲染面走 BlockRefNodeView——异步解析+失效/锁定三态;anchor=heading 文本）
  block_ref: {
    group: 'block',
    atom: true,
    attrs: {
      noteId: { default: '' },
      anchor: { default: null as string | null },
    },
    toDOM: (node: ProseNode) => [
      'div',
      {
        class: 'aurora-block-ref',
        'data-note-id': node.attrs.noteId,
        'data-anchor': node.attrs.anchor ?? '',
        role: 'blockquote',
      },
      `((${node.attrs.noteId}${node.attrs.anchor ? '#' + node.attrs.anchor : ''}))`,
    ],
    parseDOM: [
      {
        tag: 'div.aurora-block-ref',
        getAttrs: (dom: HTMLElement) => ({
          noteId: dom.getAttribute('data-note-id') || '',
          anchor: dom.getAttribute('data-anchor') || null,
        }),
      },
    ],
  },

  // AI 建议块（共享层增量 — DK-10 AI 网关钩子）
  ai_suggestion: {
    group: 'block',
    content: 'inline*',
    attrs: {
      suggestionType: { default: 'continue' },
      model: { default: 'unknown' },
      accepted: { default: false },
    },
    toDOM: (node: ProseNode) => [
      'div',
      {
        class: 'ai-suggestion',
        'data-suggestion-type': node.attrs.suggestionType,
        'data-model': node.attrs.model,
        'data-accepted': node.attrs.accepted,
      },
      0,
    ],
    parseDOM: [
      {
        tag: 'div.ai-suggestion',
        getAttrs: (dom: HTMLElement) => ({
          suggestionType: dom.getAttribute('data-suggestion-type') || 'continue',
          model: dom.getAttribute('data-model') || 'unknown',
          accepted: dom.getAttribute('data-accepted') === 'true',
        }),
      },
    ],
  },

  text: { group: 'inline', inline: true },

  // ── DK-2.7 切片五：公式（KaTeX WYSIWYG 面板渲染，光标进入显源码） ──
  // 行内公式（$...$）——atom 铁原子：源码作 textContent，渲染由 NodeView
  // 接管（typora 式：非聚焦渲染、聚焦编辑）。Loro 同步只看 attrs/textContent。
  math_inline: {
    group: 'inline',
    inline: true,
    atom: true,
    attrs: { latex: { default: '' } },
    toDOM: (n) => ['span', { class: 'aurora-math-inline', 'data-latex': n.attrs.latex }],
    parseDOM: [
      {
        tag: 'span.aurora-math-inline',
        getAttrs: (d) => ({ latex: (d as HTMLElement).dataset.latex ?? '' }),
      },
    ],
  },

  // 块级公式（$$...$$）——block atom，同渲染策略。
  math_block: {
    group: 'block',
    atom: true,
    attrs: { latex: { default: '' } },
    toDOM: (n) => ['div', { class: 'aurora-math-block', 'data-latex': n.attrs.latex }],
    parseDOM: [
      {
        tag: 'div.aurora-math-block',
        getAttrs: (d) => ({ latex: (d as HTMLElement).dataset.latex ?? '' }),
      },
    ],
  },
};

const baseMarks: Record<string, MarkSpec> = {
  strong: {
    toDOM: () => ['strong', 0],
    parseDOM: [
      { tag: 'strong' },
      { tag: 'b' },
      {
        style: 'font-weight',
        getAttrs: (v: string) => (/^(bold(er)?|[5-9]\d{2,})$/.test(v) ? null : false),
      },
    ],
  },
  em: {
    toDOM: () => ['em', 0],
    parseDOM: [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }],
  },
  underline: {
    toDOM: () => ['u', 0],
    parseDOM: [{ tag: 'u' }, { style: 'text-decoration=underline' }],
  },
  strikethrough: {
    toDOM: () => ['del', 0],
    parseDOM: [{ tag: 'del' }, { tag: 's' }, { tag: 'strike' }],
  },
  code: {
    toDOM: () => ['code', 0],
    parseDOM: [{ tag: 'code' }],
  },
  link: {
    attrs: { href: { default: '' }, title: { default: null } },
    inclusive: false,
    toDOM: (mark: Mark) => [
      'a',
      { href: mark.attrs.href, title: mark.attrs.title || undefined },
      0,
    ],
    parseDOM: [
      {
        tag: 'a[href]',
        getAttrs: (dom: HTMLElement) => ({
          href: dom.getAttribute('href') || '',
          title: dom.getAttribute('title'),
        }),
      },
    ],
  },
  /** 高亮标记（共享层增量）— 支持自定义颜色 */
  highlight: {
    attrs: { color: { default: tokens.color.hlYellow } }, /* u02-allow: mark 默认色直引 tokens（schema attrs 非样式面——默认值域） */
    toDOM: (mark: Mark) => [
      'mark',
      { style: `background-color: ${mark.attrs.color}` },
      0,
    ],
    parseDOM: [
      {
        tag: 'mark',
        getAttrs: (dom: HTMLElement) => ({
          color: dom.style.backgroundColor || tokens.color.hlYellow, /* u02-allow: 回读降级默认（DOM 归一化后 fallback） */
        }),
      },
    ],
  },
  /**
   * 文字颜色标记（VIVO 原子笔记对标·2026-11-01）— 前景色六色板。
   * 旧文档无该 mark 零影响（mark 追加向后兼容）;与 highlight（背景）正交。
   * 注: 回读色值经 jsdom/浏览器归一（红 hex → 函数记法形态,值等价）——视觉等价。
   */
  fontColor: {
    attrs: { color: { default: '#dc2626' } }, /* u02-allow: 稀有 hex */
    toDOM: (mark: Mark) => [
      'span',
      { style: `color: ${mark.attrs.color}` },
      0,
    ],
    parseDOM: [
      {
        // style*="color" 兼 fontSize-only span?否——getAttrs 拒空色兜底
        tag: 'span[style*="color"]',
        getAttrs: (dom: HTMLElement) => {
          const c = dom.style.color;
          return c ? { color: c } : false;
        },
      },
    ],
  },
  /**
   * 字号标记（VIVO 原子笔记对标·2026-11-01）— 四档相对字号。
   * px 直存（14/17/20/24）;与标题块（heading）正交——行内局部放大。
   */
  fontSize: {
    attrs: { size: { default: '17' } },
    toDOM: (mark: Mark) => [
      'span',
      { style: `font-size: ${mark.attrs.size}px` },
      0,
    ],
    parseDOM: [
      {
        tag: 'span[style*="font-size"]',
        getAttrs: (dom: HTMLElement) => {
          const px = dom.style.fontSize;
          const m = px && /^(\d+)px$/.exec(px);
          return m ? { size: m[1] } : false; // 非 px 字号不识别
        },
      },
    ],
  },
  /**
   * 标记样式（VIVO 原子笔记·Aa 面板「尖括号标记」预设）— ‹ › 包裹+下划线。
   * toDOM 用 ::before/::after 不可（PM spec DOM 直接节点）——首尾实字+style。
   */
  tagMark: {
    toDOM: () => [
      'span',
      { class: 'tag-mark', style: 'text-decoration: underline; font-weight: 600;' },
      0,
    ],
    parseDOM: [{ tag: 'span.tag-mark' }],
  },
  /**
   * 引语样式（VIVO 原子笔记·Aa 面板「双引号引语」预设）— “ ” 包裹+蓝色斜体。
   */
  quoteMark: {
    toDOM: () => [
      'span',
      { class: 'quote-mark', style: 'color: #2563eb; font-style: italic;' }, /* u02-allow: 稀有 hex */
      0,
    ],
    parseDOM: [{ tag: 'span.quote-mark' }],
  },
};

// addListNodes: 注入 bullet_list/ordered_list/list_item（要求 OrderedMap）
export const auroraSchema = new Schema({
  nodes: addListNodes(OrderedMap.from(baseNodes), 'block+', 'block'),
  marks: baseMarks,
});

// ── 块类型常量（供 UI/测试/DK-05 编辑器接入使用） ─────────────

export const AURORA_BLOCK_TYPES = {
  PARAGRAPH: 'paragraph',
  HEADING: 'heading',
  CODE_BLOCK: 'code_block',
  BLOCKQUOTE: 'blockquote',
  TABLE: 'table',
  TABLE_ROW: 'table_row',
  TABLE_CELL: 'table_cell',
  LIST_ITEM: 'list_item',
  BULLET_LIST: 'bullet_list',
  ORDERED_LIST: 'ordered_list',
  HORIZONTAL_RULE: 'horizontal_rule',
  /** @deprecated 旧设计版键名（= horizontal_rule），兼容保留 */
  DIVIDER: 'horizontal_rule',
  TASK_BLOCK: 'task_block',
  EMBED: 'embed',
  AI_SUGGESTION: 'ai_suggestion',
} as const;

export type AuroraBlockType =
  (typeof AURORA_BLOCK_TYPES)[keyof typeof AURORA_BLOCK_TYPES];

// ── CSS 样式常量 ──────────────────────────────────────────────

export const AURORA_BLOCK_CSS = {
  taskBlock: 'task-block',
  embed: 'embed-block',
  aiSuggestion: 'ai-suggestion',
} as const;
