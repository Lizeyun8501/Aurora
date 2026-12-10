/**
 * U-01 拆分③: 侧栏域——Sidebar（导航骨架）+ BookmarkSection（A-04 书签）
 * + TreeSection（DK-02 S2 树形列表）+ bmBtn。
 * 从 DesktopShell 抽离;壳内类型（NoteSummary/MainView）与 hook
 * （useDataBridge）经 import 反向引用——拆分期单源不复制。
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import tokens from '../design/tokens';
import { dialog, EmptyState, ErrorState } from '@aurora/ui-components';
import type { NoteSummary, MainView } from './DesktopShell';
import { useDataBridge, SIDEBAR_W, ON_PRIMARY_INK, buildTree, type TreeNodeFlat, type NoteTreeNode } from './DesktopShell';

export function Sidebar(props: {
  notes: NoteSummary[];
  selectedId: string | null;
  view: MainView;
  onView: (v: MainView) => void;
  onSelect: (id: string, kind: 'Note' | 'Folder' | 'SmartFolder') => void;
  onCreate: () => void;
  /** DK-09：打开迁移向导（ImportWizard 挂载入口）。 */
  onImport: () => void;
  /** DK-UI-S2：打开全量导出确认（N=notes.length）。 */
  onExportAll: (count: number) => void;
  /** DK-02 S2：数据门面（树形侧栏四命令）。 */
  bridge: ReturnType<typeof useDataBridge>;
  /** A-10: 独立笔记窗口入口（行级 ⧉——DesktopShell 层持 invoke）。 */
  onOpenWindow: (noteId: string, title: string) => void;
  /** A-04: invoke 桥（书签四命令;search 书签跳转经 onSearchJump）。 */
  invoke: ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null;
  /** A-04: search 书签跳转（带入搜索视图+预填查询——A-09 raw 串复现）。 */
  onSearchJump: (rawQuery: string) => void;
  /** A-04: 书签操作轻反馈（行级 ☆ → toast）。 */
  onBookmarkToast?: (msg: string) => void;
}) {
  const { notes, selectedId, view, onView, onSelect, onCreate, onImport, onExportAll, bridge, onOpenWindow } = props;
  return (
    <aside
      style={{
        width: SIDEBAR_W,
        flexShrink: 0,
        background: tokens.color.bgSurface,
        borderRight: '1px solid rgba(255,255,255,0.08)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
        display: 'flex',
        flexDirection: 'column',
        gap: tokens.spacing.sm,
        padding: tokens.spacing.md,
        overflowY: 'auto',
      }}
    >
      <button
        onClick={onCreate}
        style={{
          background: tokens.color.accentPrimary,
          color: ON_PRIMARY_INK,
          border: 'none',
          borderRadius: tokens.radius.md,
          padding: `${tokens.spacing.sm + 2}px ${tokens.spacing.md}px`,
          fontSize: tokens.typography.bodyStrong.size,
          fontWeight: tokens.typography.bodyStrong.weight,
          cursor: 'pointer',
          minHeight: tokens.a11y.minTouchTarget,
        }}
      >
        ＋ 新建笔记
      </button>
      {/* DK-09：迁移向导入口（ImportWizard，授权切片） */}
      <button
        onClick={onImport}
        style={{
          background: 'transparent',
          color: tokens.color.fgSecondary,
          border: 'none',
          borderRadius: tokens.radius.md,
          padding: `${tokens.spacing.sm}px ${tokens.spacing.md}px`,
          fontSize: tokens.typography.body.size,
          cursor: 'pointer',
          minHeight: tokens.a11y.minTouchTarget,
          textAlign: 'left',
        }}
      >
        ⤓ 导入笔记
      </button>
      {/* DK-UI-S2 导出确认门（全量入口）——N=UI 列表准确计数 */}
      <button
        onClick={() => onExportAll(notes.length)}
        style={{
          background: 'transparent',
          color: tokens.color.fgSecondary,
          border: 'none',
          borderRadius: tokens.radius.md,
          padding: `${tokens.spacing.sm}px ${tokens.spacing.md}px`,
          fontSize: tokens.typography.body.size,
          cursor: 'pointer',
          minHeight: tokens.a11y.minTouchTarget,
          textAlign: 'left',
        }}
      >
        ⤴ 导出全部 Markdown
      </button>
      <nav style={{ display: 'flex', gap: tokens.spacing.xs }} aria-label="主导航">
        {(['notes', 'today', 'tasks', 'calendar', 'tags', 'canvas', 'trash', 'liquify', 'agent', 'marketplace', 'plugins', 'collections'] as const).map((v) => (
          <button
            key={v}
            onClick={() => onView(v)}
            aria-current={view === v ? 'page' : undefined}
            style={{
              flex: 1,
              background: view === v ? tokens.color.bgElevated : 'transparent',
              color: view === v ? tokens.color.accentPrimaryBright : tokens.color.fgSecondary,
              border: 'none',
              borderRadius: tokens.radius.md,
              padding: tokens.spacing.sm,
              fontSize: tokens.typography.caption.size + 1,
              cursor: 'pointer',
              minHeight: 36,
            }}
          >
            {v === 'notes' ? '全部笔记' : v === 'canvas' ? '画布' : v === 'trash' ? '回收站' : v === 'liquify' ? 'AI 提案' : v === 'agent' ? 'Agent' : v === 'marketplace' ? '市场' : v === 'plugins' ? '插件' : v === 'collections' ? '数据库' : v === 'tasks' ? '待办' : v === 'calendar' ? '日历' : v === 'tags' ? '标签' : '今日视图'}
          </button>
        ))}
      </nav>
      <div
        style={{
          fontSize: tokens.typography.caption.size,
          color: tokens.color.fgSecondary,
          padding: `${tokens.spacing.xs}px ${tokens.spacing.sm}px`,
        }}
      >
        笔记 · {notes.length}
      </div>
      {/* DK-3.7：空库 onboarding 引导（树空+笔记空=首次使用——三步卡：
          新建首篇/导入既有库/快捷键提示；有笔记后永不出现） */}
      {notes.length === 0 && (
        <div
          style={{
            margin: tokens.spacing.sm,
            padding: tokens.spacing.md,
            border: '1px dashed rgba(255,255,255,0.2)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
            borderRadius: tokens.radius.md,
            display: 'flex',
            flexDirection: 'column',
            gap: tokens.spacing.sm,
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 600, color: tokens.color.fgPrimary }}>
            欢迎使用 Aurora
          </div>
          <div style={{ fontSize: tokens.typography.caption.size, color: tokens.color.fgSecondary }}>
            端到端加密的个人笔记库——新建第一篇笔记，或导入既有 Markdown/ENEX 库。
          </div>
          <div style={{ display: 'flex', gap: tokens.spacing.sm }}>
            <button
              onClick={onCreate}
              style={{
                flex: 1,
                background: tokens.color.accentPrimary,
                border: 'none',
                borderRadius: tokens.radius.sm,
                color: tokens.color.fgPrimary,
                cursor: 'pointer',
                padding: '6px 0',
                fontSize: 13,
              }}
            >
              新建笔记
            </button>
            <button
              onClick={onImport}
              style={{
                flex: 1,
                background: tokens.color.bgElevated,
                border: '1px solid rgba(255,255,255,0.2)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
                borderRadius: tokens.radius.sm,
                color: tokens.color.fgPrimary,
                cursor: 'pointer',
                padding: '6px 0',
                fontSize: 13,
              }}
            >
              导入库
            </button>
          </div>
          <div style={{ fontSize: tokens.typography.caption.size, color: tokens.color.fgDisabled }}>
            Mod+K 命令面板 · [[ 或 @ 引用笔记 · 全局 Alt+Shift+N 快速捕获
          </div>
        </div>
      )}
      {/* DK-02 S2：树形侧栏（folder 折叠 + 原位还原树面，替代平铺列表） */}
      <TreeSection bridge={bridge} selectedId={selectedId} onSelect={onSelect} onOpenWindow={onOpenWindow} onBookmarkAdd={(targetId, title, isFolder) => {
        props.invoke?.('cmd_bookmark_add', {
          bookmark: {
            id: `bm-${targetId}-${Date.now()}`, workspace_id: null,
            kind: isFolder ? 'folder' : 'note', target_id: targetId, query_json: null,
            title, sort_order: -1, created_at: Date.now(),
          },
        }).then(() => props.onBookmarkToast?.(isFolder ? '已添加笔记本书签' : '已添加笔记书签')).catch(() => {});
      }} />
      {/* A-04: 书签区（三类+死链态+拖拽/键盘排序+重命名/移除） */}
      <BookmarkSection invoke={props.invoke} onOpen={(id, kind) => onSelect(id, kind === 'folder' ? 'Folder' : 'Note')} onSearchJump={props.onSearchJump} />
    </aside>
  );
}

/** A-04: 书签区（三类导航入口——V24 R2 图 12;死链显态+移除;拖拽排序+
 * 键盘替代上移/下移——无障碍 DoD;重命名并入 reorder title_patch）。 */
export function BookmarkSection(props: {
  invoke: ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null;
  onOpen: (id: string, kind: 'note' | 'folder') => void;
  onSearchJump: (raw: string) => void;
}) {
  const { invoke, onOpen, onSearchJump } = props;
  interface BmView {
    bookmark: {
      id: string; kind: 'note' | 'folder' | 'search'; target_id: string | null;
      query_json: string | null; title: string; sort_order: number;
    };
    stale: boolean;
  }
  const [list, setList] = useState<BmView[]>([]);
  const [dragId, setDragId] = useState<string | null>(null);
  const refresh = useCallback(() => {
    if (!invoke) return;
    invoke('cmd_bookmark_list').then((r) => setList((r as BmView[]) ?? [])).catch(() => {});
  }, [invoke]);
  useEffect(refresh, [refresh]);

  const reorder = (ids: string[]) => {
    if (!invoke) return;
    invoke('cmd_bookmark_reorder', { orderedIds: ids }).then(refresh).catch(() => {});
  };
  const move = (id: string, dir: -1 | 1) => {
    const ids = list.map((v) => v.bookmark.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    reorder(ids);
  };
  const rename = (id: string) => {
    const cur = list.find((v) => v.bookmark.id === id)?.bookmark.title ?? '';
    void dialog.input({ title: '重命名书签', label: '书签标题', initial: cur }).then((t) => {
    if (t === null || !t.trim() || t === cur) return;
    const ids = list.map((v) => v.bookmark.id); // 顺序不变+title patch
    invoke?.('cmd_bookmark_reorder', { orderedIds: ids, titlePatch: t.trim() }).then(refresh).catch(() => {});
    });
  };
  const remove = (id: string) => {
    invoke?.('cmd_bookmark_remove', { id }).then(refresh).catch(() => {});
  };

  return (
    <section aria-label="书签" style={{ marginTop: tokens.spacing.sm, paddingTop: tokens.spacing.sm, borderTop: '1px solid rgba(255,255,255,0.08)' }}> /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
      <div style={{ fontSize: tokens.typography.caption.size, color: tokens.color.fgSecondary, padding: `0 ${tokens.spacing.sm}px ${tokens.spacing.xs}px` }}>
        书签（笔记 / 笔记本 / 搜索）
      </div>
      {list.map((v) => {
        const b = v.bookmark;
        const icon = b.kind === 'search' ? '🔍' : b.kind === 'folder' ? '📚' : '📄';
        return (
          <div
            key={b.id}
            draggable
            onDragStart={(e) => { e.dataTransfer.setData('text/plain', b.id); setDragId(b.id); }}
            onDragOver={(e) => { if (dragId && dragId !== b.id) e.preventDefault(); }}
            onDrop={(e) => {
              e.preventDefault();
              const src = dragId ?? e.dataTransfer.getData('text/plain');
              if (!src || src === b.id) return;
              const ids = list.map((x) => x.bookmark.id);
              const from = ids.indexOf(src); const to = ids.indexOf(b.id);
              if (from < 0 || to < 0) return;
              ids.splice(to, 0, ids.splice(from, 1)[0]);
              reorder(ids);
              setDragId(null);
            }}
            onDragEnd={() => setDragId(null)}
            style={{ display: 'flex', alignItems: 'center', gap: 2, opacity: v.stale ? 0.55 : 1 }}
          >
            <button
              onClick={() => {
                if (b.kind === 'search') {
                  try {
                    const q = JSON.parse(b.query_json ?? '{}') as { raw?: string };
                    if (q.raw) onSearchJump(q.raw);
                  } catch { /* 损坏 query——跳过（显式日志） */ console.warn('bookmark query_json 损坏', b.id); }
                } else if (b.target_id) {
                  onOpen(b.target_id, b.kind);
                }
              }}
              style={{
                flex: 1, textAlign: 'left', background: 'transparent', border: 'none',
                color: v.stale ? tokens.color.fgDisabled : tokens.color.fgPrimary,
                padding: '4px 8px', cursor: v.stale ? 'not-allowed' : 'pointer',
                fontSize: tokens.typography.caption.size + 1, borderRadius: tokens.radius.sm,
                display: 'flex', alignItems: 'center', gap: 4, minWidth: 0,
              }}
              title={v.stale ? '目标已删除（失效书签）' : b.kind === 'search' ? '保存的搜索——点击复现查询' : b.title}
            >
              <span aria-hidden>{icon}</span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {v.stale ? `${b.title}（已失效）` : b.title}
              </span>
            </button>
            {/* 无障碍 DoD: 键盘替代（上移/下移）+重命名+移除——Tab 可达 */}
            <button
              onClick={() => move(b.id, -1)}
              aria-label={`上移书签 ${b.title}`}
              title="上移（键盘排序替代）"
              style={bmBtn(tokens)}
            >
              ↑
            </button>
            <button
              onClick={() => move(b.id, 1)}
              aria-label={`下移书签 ${b.title}`}
              title="下移（键盘排序替代）"
              style={bmBtn(tokens)}
            >
              ↓
            </button>
            <button onClick={() => rename(b.id)} aria-label={`重命名书签 ${b.title}`} title="重命名" style={bmBtn(tokens)}>
              ✎
            </button>
            <button onClick={() => remove(b.id)} aria-label={`移除书签 ${b.title}`} title={v.stale ? '移除失效书签' : '移除'} style={bmBtn(tokens)}>
              ✕
            </button>
          </div>
        );
      })}
      {list.length === 0 && (
        <div style={{ fontSize: tokens.typography.caption.size, color: tokens.color.fgDisabled, padding: `0 ${tokens.spacing.sm}px` }}>
          <EmptyState illustration="generic" title="暂无书签" hint="选中笔记 ⋮ 或保存搜索创建" />
        </div>
      )}
    </section>
  );
}

const bmBtn = (tokens: typeof import('../design/tokens').default) => ({
  background: 'transparent',
  border: 'none',
  color: tokens.color.fgSecondary,
  cursor: 'pointer',
  padding: '0 4px',
  fontSize: tokens.typography.caption.size,
  minHeight: 26,
  minWidth: 22,
} as const);

/** DK-02 S2 树形侧栏：目录树展示 + 新建文件夹 + 重命名 + 移动（prompt 交互，批量/拖拽后续迭代）。 */
export function TreeSection(props: {
  bridge: ReturnType<typeof useDataBridge>;
  selectedId: string | null;
  onSelect: (id: string, kind: 'Note' | 'Folder' | 'SmartFolder') => void;
  /** A-10: 独立笔记窗口（行级 ⧉——经 Sidebar 透传 DesktopShell invoke）。 */
  onOpenWindow: (noteId: string, title: string) => void;
  /** A-04: 行级 ☆ 添加书签（笔记/文件夹——kind 由行 kind 决定）。 */
  onBookmarkAdd: (targetId: string, title: string, isFolder: boolean) => void;
}) {
  const { bridge, selectedId, onSelect, onOpenWindow, onBookmarkAdd } = props;
  const [flat, setFlat] = useState<TreeNodeFlat[]>([]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setFlat(await bridge.listTree());
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, [bridge]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const tree = useMemo(() => buildTree(flat), [flat]);
  const folders = useMemo(() => {
    const fs: { id: string | null; label: string }[] = [{ id: null, label: '（根目录）' }];
    const walk = (ns: NoteTreeNode[], depth: number): void => {
      for (const n of ns) {
        if (n.kind === 'Folder' || n.kind === 'SmartFolder') {
          fs.push({ id: n.note_id, label: `${'　'.repeat(depth)}${n.kind === 'SmartFolder' ? '🔮 ' : ''}${n.title || '未命名文件夹'}` });
          walk(n.children, depth + 1);
        }
      }
    };
    walk(tree, 0);
    return fs;
  }, [tree]);

  const rowStyle = (active: boolean, depth: number): React.CSSProperties => ({
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    width: '100%',
    textAlign: 'left',
    background: active ? tokens.color.bgElevated : 'transparent',
    color: active ? tokens.color.accentPrimaryBright : tokens.color.fgPrimary,
    border: 'none',
    borderRadius: tokens.radius.md,
    padding: `${tokens.spacing.xs + 1}px ${tokens.spacing.sm}px`,
    paddingLeft: tokens.spacing.sm + depth * 14,
    fontSize: tokens.typography.body.size,
    cursor: 'pointer',
    minHeight: tokens.a11y.minTouchTarget,
  });

  const toggle = (id: string): void => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  /** DK-02 S2 拖拽移动：统一移动入口（core 环检测三态拒绝文案直显 err）。 */
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const moveNodeTo = useCallback(
    async (id: string, parentId: string | null) => {
      try {
        const ok = await bridge.moveNote(id, parentId);
        if (ok) {
          setErr(null);
          await refresh();
        }
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      }
    },
    [bridge, refresh],
  );

  const renderNode = (node: NoteTreeNode, depth: number): React.ReactElement => {
    const isFolder = node.kind === 'Folder' || node.kind === 'SmartFolder';
    const isOpen = isFolder && !collapsed.has(node.note_id);
    const isOver = dragOverId === node.note_id;
    return (
      <div
        key={node.note_id}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('text/aurora-node', node.note_id);
          e.dataTransfer.effectAllowed = 'move';
          setDragId(node.note_id);
        }}
        onDragEnd={() => {
          setDragId(null);
          setDragOverId(null);
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {isFolder ? (
            <>
              <button
                onClick={() => toggle(node.note_id)}
                aria-expanded={isOpen}
                aria-label={isOpen ? '折叠' : '展开'}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: tokens.color.fgSecondary,
                  cursor: 'pointer',
                  padding: '0 2px',
                  fontSize: tokens.typography.caption.size,
                  minWidth: 18,
                }}
              >
                {isOpen ? '▼' : '▶'}
              </button>
              <button
                onClick={() => onSelect(node.note_id, node.kind)}
                onDragOver={(e) => {
                  if (dragId && dragId !== node.note_id) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    setDragOverId(node.note_id);
                  }
                }}
                onDragLeave={() => setDragOverId((p) => (p === node.note_id ? null : p))}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverId(null);
                  const id = e.dataTransfer.getData('text/aurora-node');
                  if (id && id !== node.note_id) void moveNodeTo(id, node.note_id);
                }}
                style={{
                  ...rowStyle(selectedId === node.note_id, depth),
                  flex: 1,
                  outline: isOver ? `2px dashed ${tokens.color.accentFocus}` : undefined,
                }}
                title={node.title || '未命名文件夹'}
              >
                <span aria-hidden>📁</span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {node.title || '未命名文件夹'}
                </span>
              </button>
              <button
                onClick={() => onBookmarkAdd(node.note_id, node.title || '未命名文件夹', true)}
                aria-label={`将文件夹 ${node.title || '未命名文件夹'} 添加为书签`}
                title="添加为书签（A-04 笔记本类）"
                style={{
                  background: 'transparent', border: 'none', color: tokens.color.fgSecondary,
                  cursor: 'pointer', padding: '0 4px', fontSize: tokens.typography.caption.size,
                  minHeight: tokens.a11y.minTouchTarget,
                }}
              >
                ☆
              </button>
              <button
                onClick={async () => {
                  const t = await dialog.input({ title: '重命名文件夹', label: '文件夹名称', initial: node.title });
                  if (t && t.trim()) {
                    void bridge
                      .renameFolder(node.note_id, t.trim())
                      .then((ok) => ok && void refresh())
                      .catch((e) => setErr(e instanceof Error ? e.message : String(e)));
                  }
                }}
                aria-label={`重命名 ${node.title || '未命名文件夹'}`}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: tokens.color.fgSecondary,
                  cursor: 'pointer',
                  padding: '0 4px',
                  fontSize: tokens.typography.caption.size,
                  minHeight: tokens.a11y.minTouchTarget,
                }}
              >
                ✎
              </button>
            </>
          ) : (
            <button
              onClick={() => onSelect(node.note_id, node.kind)}
              style={{ ...rowStyle(selectedId === node.note_id, depth), flex: 1 }}
              title={node.title || '未命名'}
            >
              <span aria-hidden>📄</span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                {node.title || '未命名'}
              </span>
              {/* A-10: 独立窗口打开（stopPropagation 防误触列表选中;title=窗标题面） */}
              <span
                role="button"
                tabIndex={0}
                aria-label={`在独立窗口打开 ${node.title || '未命名'}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenWindow(node.note_id, node.title || '未命名');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.stopPropagation();
                    onOpenWindow(node.note_id, node.title || '未命名');
                  }
                }}
                style={{ padding: '0 6px', color: tokens.color.fgSecondary, cursor: 'pointer' }}
                title="在独立窗口打开（A-10）"
              >
                ⧉
              </span>
              <span
                role="button"
                tabIndex={0}
                aria-label={`将 ${node.title || '未命名'} 添加为书签`}
                onClick={(e) => {
                  e.stopPropagation();
                  onBookmarkAdd(node.note_id, node.title || '未命名', false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.stopPropagation();
                    onBookmarkAdd(node.note_id, node.title || '未命名', false);
                  }
                }}
                style={{ padding: '0 6px', color: tokens.color.fgSecondary, cursor: 'pointer' }}
                title="添加为书签（A-04）"
              >
                ☆
              </span>
              <select
                value=""
                aria-label={`移动 ${node.title || '未命名'} 到…`}
                onChange={(e) => {
                  const target = e.target.value;
                  const parentId: string | null = target === '' ? null : target;
                  if (parentId !== node.parent_id) void moveNodeTo(node.note_id, parentId);
                }}
                onClick={(e) => e.stopPropagation()}
                style={{
                  background: 'transparent',
                  color: tokens.color.fgSecondary,
                  border: 'none',
                  fontSize: tokens.typography.caption.size,
                  cursor: 'pointer',
                  maxWidth: 28,
                }}
              >
                <option value="">→</option>
                {folders.map((f) => (
                  <option key={f.label} value={f.id ?? ''}>
                    {f.label}
                  </option>
                ))}
              </select>
            </button>
          )}
        </div>
        {isFolder && isOpen && node.children.map((c) => renderNode(c, depth + 1))}
      </div>
    );
  };

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: `${tokens.spacing.xs}px ${tokens.spacing.sm}px`,
        }}
      >
        <span
          style={{
            fontSize: tokens.typography.caption.size,
            color: tokens.color.fgSecondary,
          }}
        >
          目录树 · {flat.length}
        </span>
        <button
          onClick={async () => {
            const t = await dialog.input({ title: '新建文件夹', label: '文件夹名称（根目录）', initial: '新文件夹' });
            if (t && t.trim()) {
              void bridge
                .createFolder(null, t.trim())
                .then((ok) => ok && void refresh())
                .catch((e) => setErr(e instanceof Error ? e.message : String(e)));
            }
          }}
          aria-label="新建根级文件夹"
          style={{
            background: 'transparent',
            color: tokens.color.fgSecondary,
            border: 'none',
            borderRadius: tokens.radius.md,
            fontSize: tokens.typography.caption.size,
            cursor: 'pointer',
            minHeight: 30,
          }}
        >
          ＋ 文件夹
        </button>
      </div>
      {err && (
        <p style={{ color: tokens.color.fgSecondary, fontSize: tokens.typography.caption.size, padding: tokens.spacing.sm }}>
          <ErrorState title="目录树加载失败" hint={String(err)} />
        </p>
      )}
      {tree.length === 0 && !err && (
        <p
          style={{
            color: tokens.color.fgSecondary,
            fontSize: tokens.typography.caption.size,
            padding: tokens.spacing.md,
          }}
        >
          目录树为空 — 新建笔记或文件夹开始。
        </p>
      )}
      <div
        style={{ display: 'flex', flexDirection: 'column', gap: 2 }}
        onDragOver={(e) => {
          if (dragId) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          const id = e.dataTransfer.getData('text/aurora-node');
          if (id) void moveNodeTo(id, null);
        }}
      >
        {/* G2：journal 回看流——title=yyyy-MM-dd 的笔记虚拟分组（Roam/Logseq
            daily-notes 心智；DK-19 每日笔记的回看面） */}
        {(() => {
          const journal = flat
            .filter((n) => n.kind === 'Note' && /^\d{4}-\d{2}-\d{2}$/.test(n.title))
            .sort((a, b) => b.title.localeCompare(a.title))
            .slice(0, 10);
          if (journal.length === 0) return null;
          return (
            <div data-testid="journal-stream" style={{ marginBottom: tokens.spacing.sm }}>
              <div
                style={{
                  fontSize: tokens.typography.caption.size,
                  fontWeight: 600,
                  color: tokens.color.fgSecondary,
                  padding: `${tokens.spacing.xs}px ${tokens.spacing.sm}px`,
                }}
              >
                📅 日记（近 {journal.length} 篇）
              </div>
              {journal.map((n) => (
                <div
                  key={n.note_id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelect(n.note_id, 'Note')}
                  onKeyDown={(e) => e.key === 'Enter' && onSelect(n.note_id, 'Note')}
                  style={{
                    ...rowStyle(n.note_id === selectedId, 0),
                    color: n.note_id === selectedId ? tokens.color.accentPrimaryBright : undefined,
                  }}
                  title={`打开日记：${n.title}`}
                >
                  <span aria-hidden>🗓</span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                    {n.title}
                  </span>
                </div>
              ))}
            </div>
          );
        })()}
        {tree.map((n) => renderNode(n, 0))}
      </div>
    </div>
  );
}
