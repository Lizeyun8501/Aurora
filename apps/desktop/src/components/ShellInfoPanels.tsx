/**
 * U-01 拆分⑥: 信息面板域——OutlinePanel（R17 大纲导航）+
 * InfoPanelTabs（页签壳）+ BacklinksPanel（反向链接）+ ExportMarkdownGate
 * （导出闸门）+ ExportFormat/EXPORT_LABEL 常量。从 DesktopShell 抽离。
 */
import React, { Suspense, useEffect, useState } from 'react';
import tokens from '../design/tokens';
import { dialog } from '@aurora/ui-components';
import type { InvokeFn } from './ShellAgentReview';
import { type NoteContent, FALLBACK_GRAY, ON_PRIMARY_INK } from './DesktopShell';
import {
  NoteActionsMenu,
  EncErrBanner,
  isEncLevel,
  type EncLevel,
} from '@aurora/ui-components';
const GraphPanel = React.lazy(() => import('./GraphPanel'));
const TodoView = React.lazy(() => import('./TodoView'));
import VersionHistoryPanel from './VersionHistoryPanel';
import ReviewStatsPanel from './ReviewStatsPanel';

/** R17：PM doc → headings 快照（遍历序=跳转 index 语义，单一事实源）。 */
export interface OutlineEntry {
  level: number;
  text: string;
  index: number;
}
export function collectOutline(doc: import('prosemirror-model').Node): OutlineEntry[] {
  const out: OutlineEntry[] = [];
  let idx = 0;
  doc.descendants((node) => {
    if (node.type.name === 'heading') {
      out.push({ level: node.attrs.level as number, text: node.textContent, index: idx++ });
    }
    return true;
  });
  return out;
}
export function OutlinePanel(): React.ReactElement {
  const [items, setItems] = useState<OutlineEntry[]>([]);
  // R18-α2：层级折叠——collapsed=被折叠 heading 的 index 集（文档序号语义，
  // 与 jump index 同源）。v1 边界：session 内态，不持久化；编辑中 heading
  // 增删致序号漂移时折叠态近似跟随（可接受——诚实边界）。
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => {
    const onSync = (e: Event): void => {
      const detail = (e as CustomEvent<{ headings?: OutlineEntry[] }>).detail;
      if (Array.isArray(detail?.headings)) setItems(detail.headings);
    };
    // mount 即同步请求——CustomEvent 同步派发，同帧到达零闪烁
    window.dispatchEvent(new CustomEvent('aurora:outline-request'));
    window.addEventListener('aurora:outline-sync', onSync);
    return () => window.removeEventListener('aurora:outline-sync', onSync);
  }, []);
  // 可见性：被折叠 heading 的更深层级（level > 折叠者）隐藏，直到回到
  // 同级或更浅。O(n) 单趟。
  const visible: OutlineEntry[] = [];
  let foldedLevel: number | null = null;
  for (const it of items) {
    if (foldedLevel !== null && it.level > foldedLevel) continue;
    foldedLevel = null;
    visible.push(it);
    if (collapsed.has(it.index)) foldedLevel = it.level;
  }
  // 有子级的 heading 集（相邻 level 比较，O(n) 预计算——箭头显示判据）。
  const parents = new Set<number>();
  for (let i = 0; i < items.length - 1; i++) {
    if (items[i + 1].level > items[i].level) parents.add(items[i].index);
  }
  const toggle = (e: React.MouseEvent, idx: number): void => {
    e.stopPropagation(); // 折叠切换不触发跳转
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };
  if (!items.length) {
    return (
      <p style={{ margin: '12px 0 0', fontSize: tokens.typography.caption.size, color: tokens.color.fgSecondary }}>
        无标题层级——用块工具条「转 H2/H3」组织结构后即可导航。
      </p>
    );
  }
  return (
    <div style={{ marginTop: 10, maxHeight: 340, overflowY: 'auto' }}>
      {visible.map((it) => (
        <div
          key={it.index}
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent('aurora:outline-jump', { detail: { index: it.index } }),
            )
          }
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: '4px 6px 4px',
            paddingLeft: (it.level - 1) * 14 + 6,
            cursor: 'pointer',
            borderRadius: tokens.radius.sm,
            fontSize: it.level <= 2 ? tokens.typography.body.size : tokens.typography.caption.size,
            fontWeight: it.level <= 2 ? 600 : 400,
            color: it.level <= 2 ? tokens.color.fgPrimary : tokens.color.fgSecondary,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
          title={it.text}
          onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.06)')} /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
        >
          {parents.has(it.index) ? (
            <span
              onClick={(e) => toggle(e, it.index)}
              title={collapsed.has(it.index) ? '展开' : '折叠'}
              style={{
                flexShrink: 0,
                cursor: 'pointer',
                fontSize: 10,
                color: tokens.color.fgSecondary,
                width: 12,
                textAlign: 'center',
                userSelect: 'none',
              }}
            >
              {collapsed.has(it.index) ? '▸' : '▾'}
            </span>
          ) : (
            <span style={{ flexShrink: 0, width: 12 }} aria-hidden="true" />
          )}
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.text}</span>
        </div>
      ))}
    </div>
  );
}

/** V28-B1 宿主层: 当前笔记加密级别查询（cmd_get_note NoteRecord.encryption——
 * 未知不造假: 查询失败/字段异常→null（菜单禁用+徽章不显）。 */
async function queryNoteEncryption(invoke: InvokeFn, noteId: string): Promise<EncLevel | null> {
  try {
    const r = (await invoke('cmd_get_note', { note_id: noteId })) as
      | { encryption?: unknown }
      | null;
    return r && isEncLevel(r.encryption) ? r.encryption : 'none';
  } catch {
    return null;
  }
}

/** V28-B1 宿主层: 锁态/Err 横幅文案分流（验收点 3——锁态可感非静默;
 * 命中 vault/locked 族=「先解锁」指引,其余原文显——fail-closed 不吞）。 */
function encErrBanner(raw: string): string {
  const lockHints = ['vault not initialized', 'locked?', 'no content cipher', 'locked'];
  return lockHints.some((h) => raw.includes(h))
    ? `保管库已锁定，先解锁再改加密（${raw}）`
    : `加密级别修改失败：${raw}`;
}

/** DK-UI-S2+图谱原型+DK-3.1：信息面板 Tab 容器（反链 | 图谱 | 待办）。
 * 状态提升到此——BacklinksPanel/GraphPanel/TodoView 各自无 Tab 感知。
 * 3.1 常驻化：EditorPane 内嵌原位与右侧常驻 aside 共用本组件。
 */
export function InfoPanelTabs(props: {
  invoke: InvokeFn | null;
  noteId: string;
  onSelect: (id: string) => void;
  /** DK-2.6：历史 tab 对比基准（当前编辑内容）。 */
  currentContent?: string;
}): React.ReactElement {
  const { invoke, noteId, onSelect, currentContent = '' } = props;
  const [tab, setTab] = useState<'backlinks' | 'graph' | 'todos' | 'history' | 'outline' | 'stats'>('backlinks');
  /* V28-B1: 笔记加密级别（InfoPanel 头部徽章+「锁定/解锁」菜单消费 cmd_set_note_encryption
     ——DK-07 桌面对齐;未知不造假（查询失败=null→菜单禁用+title 披露）。 */
  const [encLevel, setEncLevel] = useState<EncLevel | null>(null);
  const [encErr, setEncErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setEncLevel(null);
    setEncErr(null);
    if (!invoke) return;
    queryNoteEncryption(invoke, noteId).then((l) => {
      if (alive) setEncLevel(l);
    });
    return () => { alive = false; };
  }, [invoke, noteId]);
  const tabBtn = (
    key: 'backlinks' | 'graph' | 'todos' | 'history' | 'outline' | 'stats',
    label: string,
  ): React.ReactElement => (
    <button
      style={{
        padding: '4px 12px',
        fontSize: 12,
        borderRadius: tokens.radius.sm,
        border: `1px solid ${tab === key ? tokens.color.accentPrimaryBright : 'rgba(255,255,255,0.12)'}`, /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
        background: tab === key ? tokens.color.accentPrimary : 'transparent',
        color: tab === key ? '#fff' : tokens.color.fgSecondary, /* u02-allow: 稀有 hex */
        cursor: 'pointer',
      }}
      onClick={() => setTab(key)}
    >
      {label}
    </button>
  );
  return (
    <section>
      <div style={{ display: 'flex', gap: 6, margin: '12px 0 0', flexWrap: 'wrap' }}>
        {tabBtn('backlinks', '反向链接')}
        {tabBtn('graph', '链接图谱')}
        {tabBtn('todos', '待办聚合')}
        {tabBtn('outline', '大纲')}
        {tabBtn('stats', '复习统计')}
        {tabBtn('history', '历史版本')}
        {invoke && (
          <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center' }}>
            <NoteActionsMenu
              noteId={noteId}
              level={encLevel}
              onLevelChange={setEncLevel}
              onError={(raw) => setEncErr(encErrBanner(raw))}
              writeEncryption={async (id, level) => {
                await invoke('cmd_set_note_encryption', { note_id: id, level });
              }}
            />
          </span>
        )}
      </div>
      {encErr && <EncErrBanner msg={encErr} onClose={() => setEncErr(null)} />}
      {tab === 'backlinks' ? (
        <BacklinksPanel noteId={noteId} invoke={invoke} onSelect={onSelect} />
      ) : tab === 'graph' ? (
        <Suspense fallback={<div role="status" style={{ padding: 24, color: FALLBACK_GRAY }}>视图加载中…</div>}><GraphPanel invoke={invoke} onSelect={onSelect} noteId={noteId} /></Suspense>
      ) : tab === 'todos' ? (
        <Suspense fallback={<div role="status" style={{ padding: 24, color: FALLBACK_GRAY }}>视图加载中…</div>}><TodoView invoke={invoke} onOpenNote={onSelect} compact /></Suspense>
      ) : tab === 'outline' ? (
        <OutlinePanel />
      ) : tab === 'stats' ? (
        <ReviewStatsPanel invoke={invoke} />
      ) : (
        <VersionHistoryPanel invoke={invoke} noteId={noteId} currentContent={currentContent} />
      )}
    </section>
  );
}

/** DK-UI-S2 反链面板 — S1 backlinks_of 读取侧首个消费方。
 *
 * - 数据：cmd_backlinks_of(note_id) → [{noteId, title|null}]（锁定引用方
 *   title=null → 显示 note_id，不触碰内容）；invoke=null（browser-mock）
 *   或加载失败 → 空态降级（非阻断，不崩编辑视图）；
 * - 空态占位保留（无反链不隐藏面板——布局稳定）；
 * - 点击项 → onSelect(id) 跳转打开（路由已有：主组件 setSelectedId+setView）。
 */
export function BacklinksPanel(props: {
  noteId: string;
  invoke: InvokeFn | null;
  onSelect: (id: string) => void;
}): React.ReactElement {
  const { noteId, invoke, onSelect } = props;
  const [items, setItems] = useState<{ noteId: string; title: string | null }[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!invoke) {
      setItems([]);
      return;
    }
    setItems(null);
    setFailed(false);
    invoke('cmd_backlinks_of', { noteId })
      .then((rows) => {
        const list = rows as { noteId: string; title: string | null }[];
        if (alive) setItems(list ?? []);
      })
      .catch(() => {
        if (alive) {
          setItems([]);
          setFailed(true);
        }
      });
    return () => {
      alive = false;
    };
  }, [invoke, noteId]);

  return (
    <section
      style={{
        marginTop: tokens.spacing.md,
        border: '1px solid rgba(255,255,255,0.08)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
        borderRadius: tokens.radius.lg,
        background: tokens.color.bgSurface,
        padding: tokens.spacing.md,
      }}
      aria-label="反向链接面板"
    >
      <p style={{ margin: `0 0 ${tokens.spacing.sm}px`, fontSize: tokens.typography.caption.size, color: tokens.color.fgSecondary }}>
        反向链接 · {items === null ? '…' : items.length}{failed ? ' · 加载失败（已降级）' : ''}
      </p>
      {items === null ? (
        <p style={{ margin: 0, fontSize: tokens.typography.body.size, color: tokens.color.fgSecondary }}>加载中…</p>
      ) : items.length === 0 ? (
        <p style={{ margin: 0, fontSize: tokens.typography.body.size, color: tokens.color.fgSecondary }}>
          暂无反向链接 —— 其他笔记中用 [[标题]] 引用本篇后在此汇聚
        </p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: tokens.spacing.xs }}>
          {items.map((it) => (
            <li key={it.noteId}>
              <button
                onClick={() => onSelect(it.noteId)}
                style={{
                  background: 'transparent',
                  color: tokens.color.accentPrimaryBright,
                  border: 'none',
                  padding: `${tokens.spacing.xs}px 0`,
                  fontSize: tokens.typography.body.size,
                  cursor: 'pointer',
                  textAlign: 'left',
                  minHeight: tokens.a11y.minTouchTarget,
                }}
              >
                ↩ {it.title ?? `（锁定）${it.noteId.slice(0, 8)}…`}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}


/** DK-UI-S2 导出确认门（单篇）— aab8997 v1 欠账 + DK-导出格式扩展（2.3）。
 *
 * - 入口：EditorPane 标题行三格式按钮（Markdown/HTML/PDF——仅选中笔记）；
 * - 确认卡只拦明文出库语义（文案按格式变）；v1 路径=prompt 预填
 *   默认目录（dialog 插件另批，诚实边界）；
 * - PDF=webview 打印通路（cmd_export_note_pdf 打开系统打印对话框，
 *   用户侧"另存为 PDF"——路径不可编程指定，平台能力占位例外，诚实注记）；
 * - 结果：成功显示落盘路径 / 失败显示错误（非阻断，不崩编辑视图）。
 */
export type ExportFormat = 'md' | 'html' | 'pdf' | 'docx';
const EXPORT_LABEL: Record<ExportFormat, string> = {
  md: '明文 Markdown（不含附件）',
  html: '明文 HTML（不含附件；MD 有限转换，[[ 透传）',
  pdf: 'PDF（经系统打印对话框——路径由对话框选择）',
  docx: 'DOCX（OOXML 纯 Rust 转换;标题/列表/任务/表格/代码/引用——链接降级文本）',
};
export function ExportMarkdownGate(props: {
  invoke: InvokeFn | null;
  note: NoteContent;
}): React.ReactElement {
  const { invoke, note } = props;
  const [open, setOpen] = useState<ExportFormat | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const doExport = async (fmt: ExportFormat) => {
    if (!invoke) {
      setResult('browser-mock 模式不可用（仅 tauri 模式可导出）');
      return;
    }
    let destDir = '';
    if (fmt !== 'pdf') {
      const dir = await dialog.input({ title: '导出笔记', label: '导出目录', initial: '~/Downloads/aurora-export' });
      if (!dir) return;
      destDir = dir;
    }
    setBusy(true);
    setResult(null);
    try {
      if (fmt === 'md') {
        const path = (await invoke('cmd_export_note_markdown', { noteId: note.note_id, destDir })) as string;
        setResult(`已导出：${path}`);
      } else if (fmt === 'html') {
        const path = (await invoke('cmd_export_note_html', { noteId: note.note_id, destDir })) as string;
        setResult(`已导出：${path}`);
      } else if (fmt === 'docx') {
        const path = (await invoke('cmd_export_note_docx', { noteId: note.note_id, destDir })) as string;
        setResult(`已导出：${path}`);
      } else {
        const msg = (await invoke('cmd_export_note_pdf')) as string;
        setResult(msg);
      }
      setOpen(null);
    } catch (e) {
      setResult(`导出失败：${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={{ marginTop: tokens.spacing.md }} aria-label="导出 Markdown">
      <div style={{ display: 'flex', gap: tokens.spacing.xs }}>
        {([
          ['md', '⤴ 导出 Markdown'],
          ['html', '导出 HTML'],
          ['docx', '导出 DOCX'],
          ['pdf', '导出 PDF'],
        ] as const).map(([fmt, label]) => (
          <button
            key={fmt}
            onClick={() => {
              setResult(null);
              setOpen(fmt);
            }}
            style={{
              background: 'transparent',
              color: tokens.color.fgSecondary,
              border: '1px solid rgba(255,255,255,0.12)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
              borderRadius: tokens.radius.md,
              padding: `${tokens.spacing.xs}px ${tokens.spacing.sm}px`,
              fontSize: tokens.typography.caption.size,
              cursor: 'pointer',
              minHeight: tokens.a11y.minTouchTarget,
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {result !== null && (
        <p style={{ margin: `${tokens.spacing.xs}px 0 0`, fontSize: tokens.typography.caption.size, color: tokens.color.fgSecondary }}>
          {result}
        </p>
      )}
      {open && (
        <div
          role="dialog"
          aria-label="导出确认"
          style={{
            marginTop: tokens.spacing.sm,
            border: '1px solid rgba(255,255,255,0.14)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
            borderRadius: tokens.radius.lg,
            background: tokens.color.bgElevated,
            padding: tokens.spacing.md,
            display: 'flex',
            flexDirection: 'column',
            gap: tokens.spacing.sm,
          }}
        >
          <p style={{ margin: 0, fontSize: tokens.typography.body.size, color: tokens.color.fgPrimary }}>
            将导出《{note.title || '未命名'}》为{open !== null ? EXPORT_LABEL[open] : ''}
          </p>
          <p style={{ margin: 0, fontSize: tokens.typography.caption.size, color: tokens.color.fgSecondary }}>
            明文出库=用户显式行为；导出目录下重名自动去重（-2/-3 序列）
          </p>
          <div style={{ display: 'flex', gap: tokens.spacing.sm }}>
            <button
              onClick={() => open !== null && void doExport(open)}
              disabled={busy}
              style={{
                background: tokens.color.accentPrimary,
                color: ON_PRIMARY_INK,
                border: 'none',
                borderRadius: tokens.radius.md,
                padding: `${tokens.spacing.xs}px ${tokens.spacing.md}px`,
                fontSize: tokens.typography.caption.size,
                cursor: busy ? 'wait' : 'pointer',
                minHeight: tokens.a11y.minTouchTarget,
              }}
            >
              {busy ? '导出中…' : '确认导出'}
            </button>
            <button
              onClick={() => setOpen(null)}
              style={{
                background: 'transparent',
                color: tokens.color.fgSecondary,
                border: '1px solid rgba(255,255,255,0.12)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
                borderRadius: tokens.radius.md,
                padding: `${tokens.spacing.xs}px ${tokens.spacing.md}px`,
                fontSize: tokens.typography.caption.size,
                cursor: 'pointer',
                minHeight: tokens.a11y.minTouchTarget,
              }}
            >
              取消
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

