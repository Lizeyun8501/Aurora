/**
 * DK-2.2 待办聚合 v2 — 全库 task 块跨笔记聚合 + checkbox 回写。
 *
 * - 数据：cmd_all_tasks() → [{noteId, noteTitle, done, text, blockId,
 *   blockPosition}]（core BlockStore.list_blocks_by_type("task") 单条 SQL
 *   + trash 排除 + 标题恒明文补全；未完成在前）；
 * - 交互 v2：checkbox 可点——cmd_toggle_task(noteId, blockId, done) 回写
 *   源笔记（双条件块定位+行级切换+全纪律 save）；乐观更新+失败回滚+聚合
 *   重拉；行点击仍跳源笔记（checkbox stopPropagation 防误跳）；
 * - G4：视图形态切换（列表/看板）——看板=KanbanBoard（投影行数据源，
 *   cmd_board_tasks+cmd_set_task_status 拖拽换列）；compact（右侧常驻）
 *   不下沉看板；
 * - 呈现纪律：文本原样渲染（不可信内容零 HTML interpret）；invoke=null
 *   （browser-mock）或失败 → 空态降级。
 */
import React, { useCallback, useEffect, useState } from 'react';
import tokens from '../design/tokens';
import KanbanBoard from './KanbanBoard';

type InvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
type TaskItem = {
  noteId: string;
  noteTitle: string | null;
  done: boolean;
  text: string;
  blockId: string;
  blockPosition: number;
};

/** V29-#3 真降级（R-β2 修法 b）: 刷新失败时若有旧数据则保留（真降级显上次
 * 数据——「已降级」文案此前提成立）;首载失败=空（纯失败→alert）。纯函数可测。 */
export function keepItemsOnReloadFail<T>(prev: T[] | null): T[] | null {
  return prev && prev.length > 0 ? prev : [];
}

/** V29-#3: 失败态语义分流——有旧数据=「刷新失败（已降级）」status（非纯失败）;
 * 无数据=「加载失败」alert（R-β2 准则归位: 纯失败=alert 催促感知）。 */
export function todoFailPresentation(
  items: unknown[] | null,
  failed: boolean,
): { role: 'alert' | 'status'; text: string; degraded: boolean } {
  if (!failed) return { role: 'status', text: '', degraded: false };
  const has = items !== null && items.length > 0;
  return has
    ? { role: 'status', text: '刷新失败（已降级——显示上次数据）', degraded: true }
    : { role: 'alert', text: '加载失败', degraded: false };
}

export default function TodoView(props: {
  invoke: InvokeFn | null;
  onOpenNote: (id: string) => void;
  /** DK-3.1：右侧常驻形态——缩 padding/去大标题/限高滚动。 */
  compact?: boolean;
}): React.ReactElement {
  const { invoke, onOpenNote, compact = false } = props;
  const [items, setItems] = useState<TaskItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // G4：视图形态（列表/看板）——compact（右侧常驻）不下沉看板
  const [mode, setMode] = useState<'list' | 'board'>('list');

  const reload = useCallback(
    (alive: { current: boolean }) => {
      if (!invoke) {
        setItems([]);
        return;
      }
      invoke('cmd_all_tasks')
        .then((rows) => {
          if (alive.current) setItems((rows as TaskItem[]) ?? []);
        })
        .catch(() => {
          if (alive.current) {
            setItems((prev) => keepItemsOnReloadFail(prev)); // V29-#3: 旧数据保留=真降级
            setFailed(true);
          }
        });
    },
    [invoke],
  );

  useEffect(() => {
    const alive = { current: true };
    setItems(null);
    setFailed(false);
    reload(alive);
    return () => {
      alive.current = false;
    };
  }, [reload]);

  /** v2 回写：乐观切换 → 服务端回写 → 失败回滚 + 重拉。 */
  const toggle = (t: TaskItem): void => {
    if (!invoke || busy) return;
    const key = `${t.noteId}:${t.blockId}`;
    const target = !t.done;
    setBusy(key);
    // 乐观更新（回滚不重排——聚合面快照语义）
    setItems((prev) =>
      (prev ?? []).map((x) => (x.noteId === t.noteId && x.blockId === t.blockId ? { ...x, done: target } : x)),
    );
    invoke('cmd_toggle_task', { noteId: t.noteId, blockId: t.blockId, done: target })
      .then(() => {
        const alive = { current: true };
        reload(alive); // 回写后重拉（块 id 随整篇 hash 变——对齐新快照）
      })
      .catch(() => {
        setItems((prev) =>
          (prev ?? []).map((x) => (x.noteId === t.noteId && x.blockId === t.blockId ? { ...x, done: !target } : x)),
        );
      })
      .finally(() => setBusy(null));
  };

  const open = items === null;
  const pending = (items ?? []).filter((t) => !t.done);
  const done = (items ?? []).filter((t) => t.done);

  const row = (t: TaskItem, isDone: boolean): React.ReactElement => {
    const key = `${t.noteId}:${t.blockId}`;
    return (
      <li
        key={key}
        style={{
          display: 'flex',
          alignItems: 'baseline',
          gap: 8,
          padding: '6px 4px',
          borderBottom: '1px solid rgba(255,255,255,0.05)', /* u02-allow: root 属主文件稀有值（代码高亮/mermaid 图形域） */
          cursor: 'pointer',
        }}
        onClick={() => onOpenNote(t.noteId)}
        title="打开源笔记"
      >
        <span
          role="checkbox"
          aria-checked={isDone}
          aria-label={`切换任务：${t.text}`}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggle(t);
            }
          }}
          onClick={(e) => {
            e.stopPropagation();
            toggle(t);
          }}
          style={{
            display: 'inline-block',
            width: 14,
            height: 14,
            borderRadius: 3,
            border: `1px solid ${isDone ? tokens.color.semanticSuccess : tokens.color.fgDisabled}`,
            background: isDone ? tokens.color.semanticSuccess : 'transparent',
            flexShrink: 0,
            position: 'relative',
            top: 2,
            cursor: busy === key ? 'wait' : 'pointer',
            opacity: busy === key ? 0.5 : 1,
          }}
        />
        <span
          style={{
            flex: 1,
            color: isDone ? tokens.color.fgDisabled : tokens.color.fgPrimary,
            textDecoration: isDone ? 'line-through' : 'none',
            fontSize: tokens.typography.caption.size + 1,
          }}
        >
          {t.text || '（空任务行）'}
        </span>
        <span style={{ fontSize: 11, color: tokens.color.fgSecondary, flexShrink: 0 }}>
          {t.noteTitle ?? '（未命名笔记）'}
        </span>
      </li>
    );
  };

  return (
    <main
      style={{
        flex: 1,
        padding: compact ? tokens.spacing.sm : tokens.spacing.lg,
        overflowY: 'auto',
        maxHeight: compact ? 320 : undefined,
      }}
    >
      {!compact && (
        <h1
          style={{
            margin: `0 0 ${tokens.spacing.md}px`,
            fontSize: tokens.typography.title.size,
            display: 'flex',
            alignItems: 'center',
            gap: tokens.spacing.sm,
          }}
        >
          待办聚合
          {/* G4：视图切换（列表/看板） */}
          <span style={{ display: 'inline-flex', gap: 4 }}>
            {(['list', 'board'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                aria-pressed={mode === m}
                style={{
                  fontSize: 12,
                  padding: '2px 10px',
                  borderRadius: 999,
                  border: `1px solid ${mode === m ? 'rgba(88,166,255,0.5)' : 'rgba(255,255,255,0.12)'}`, /* u02-allow: root 属主文件稀有值（代码高亮/mermaid 图形域） */
                  background: mode === m ? 'rgba(88,166,255,0.14)' : 'transparent', /* u02-allow: root 属主文件稀有值（代码高亮/mermaid 图形域） */
                  color: mode === m ? tokens.color.accentPrimaryBright : tokens.color.fgSecondary,
                  cursor: 'pointer',
                }}
              >
                {m === 'list' ? '列表' : '看板'}
              </button>
            ))}
          </span>
        </h1>
      )}
      {(() => {
        const fp = todoFailPresentation(items, failed);
        return (
      <p role={fp.role} style={{ margin: `0 0 ${tokens.spacing.md}px`, color: tokens.color.fgSecondary, fontSize: 12 }}>
        {failed
          ? fp.text
          : open
            ? '加载中…'
            : `进行中 ${pending.length} · 已完成 ${done.length}（勾选直接回写源笔记）`}
      </p>
        );
      })()}
      {!compact && mode === 'board' ? (
        <KanbanBoard invoke={invoke} onOpenNote={onOpenNote} />
      ) : (
        <>
          {!open && !failed && (items ?? []).length === 0 && (
            <p style={{ color: tokens.color.fgSecondary }}>全库暂无任务行（`- [ ] ` 开头即计入）</p>
          )}
          {!open && pending.length > 0 && (
            <>
              <h2 style={{ fontSize: tokens.typography.caption.size + 1, color: tokens.color.semanticWarning, margin: `0 0 4px` }}>
                进行中
              </h2>
              <ul style={{ listStyle: 'none', margin: `0 0 ${tokens.spacing.md}px`, padding: 0 }}>
                {pending.map((t) => row(t, false))}
              </ul>
            </>
          )}
          {!open && done.length > 0 && (
            <>
              <h2 style={{ fontSize: tokens.typography.caption.size + 1, color: tokens.color.semanticSuccess, margin: `0 0 4px` }}>
                已完成
              </h2>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {done.map((t) => row(t, true))}
              </ul>
            </>
          )}
        </>
      )}
    </main>
  );
}
