/**
 * G4：看板视图 — 投影任务四列（待办 inbox / 进行 next / 等待 waiting+
 * scheduled+someday / 完成 done+cancelled），HTML5 拖拽换列。
 *
 * 数据：cmd_board_tasks（投影全量行——含 ai:* 播种行）；
 * 换列：cmd_set_task_status（core set_row_status——DK-25 stamp 语义与
 * 事件路径零分叉）。
 *
 * v1 诚实边界：
 * - 不回写笔记文本（R2-Bug1 title 映射保投影态自洽——保存重建时看板
 *   设置的 status 被映射保留；文本回写 v2）；
 * - 拖拽仅 desktop（无触屏 fallback——卡片双击循环切列 v2）。
 */
import React, { useCallback, useEffect, useState } from 'react';
import tokens from '../design/tokens';
import TaskDependencyPanel from './TaskDependencyPanel';

type InvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

interface BoardTask {
  task_id: string;
  note_id: string;
  title: string;
  status: string;
  priority: string;
  due_date: number | null;
}

const COLUMNS: Array<{ key: string; label: string; statuses: string[]; tone: string }> = [
  { key: 'inbox', label: '待办', statuses: ['inbox'], tone: tokens.color.semanticInfoBlue },
  { key: 'next', label: '进行', statuses: ['next'], tone: tokens.color.kbDone },
  { key: 'waiting', label: '等待', statuses: ['waiting', 'scheduled', 'someday'], tone: tokens.color.kbDoing },
  { key: 'done', label: '完成', statuses: ['done', 'cancelled'], tone: tokens.color.kbIdle },
];

export default function KanbanBoard(props: {
  invoke: InvokeFn | null;
  onOpenNote: (id: string) => void;
}): React.ReactElement {
  const { invoke, onOpenNote } = props;
  const [tasks, setTasks] = useState<BoardTask[]>([]);
  const [failed, setFailed] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  /* F-03: 依赖管理面板（行卡 🔗 入口开）;blocked 真值（内核派生态）。 */
  const [depPanel, setDepPanel] = useState<BoardTask | null>(null);
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());

  const reload = useCallback(() => {
    if (!invoke) return;
    invoke('cmd_board_tasks')
      .then((rows) => setTasks((rows as BoardTask[]) ?? []))
      .catch(() => setFailed(true));
    /* F-03: blocked 派生态（any 前置非终态——内核单源;替代 v1 恒 false 占位） */
    invoke('cmd_blocked_task_ids')
      .then((ids) => setBlockedIds(new Set((ids as string[]) ?? [])))
      .catch(() => undefined); /* blocked 拉取失败不阻断看板主数据 */
  }, [invoke]);

  useEffect(() => {
    reload();
  }, [reload]);

  /* R5-2：done 列拖拽回写源笔记文本（checkbox 双向闭环）——投影行无
     block 定位，经 cmd_all_tasks 交叉查该笔记同名任务块（text==title）
     取 blockId/position → cmd_toggle_task；非 done 列仅投影态（GTD 态
     无 Markdown 前缀表达——文本回写语义边界，注记于模块头）。 */
  const toggleSourceText = (t: BoardTask, done: boolean): void => {
    if (!invoke) return;
    invoke('cmd_all_tasks')
      .then((all) => {
        const hit = (all as Array<{ noteId: string; blockId: string; blockPosition: number; text: string }>).find(
          (x) => x.noteId === t.note_id && x.text.trim() === t.title.trim(),
        );
        if (!hit) return; // 源块已被改名/删除——仅投影态
        return invoke('cmd_toggle_task', { noteId: hit.noteId, blockId: hit.blockId, done });
      })
      .catch(() => {});
  };

  const drop = (colKey: string): void => {
    const id = dragId;
    setDragId(null);
    setDragOver(null);
    if (!invoke || !id) return;
    const target = COLUMNS.find((c) => c.key === colKey);
    const t = tasks.find((x) => x.task_id === id);
    if (!target || !t || target.statuses.includes(t.status)) return;
    // 乐观移动 → 服务端 → 失败回滚重拉
    setTasks((prev) =>
      prev.map((x) => (x.task_id === id ? { ...x, status: target.statuses[0] } : x)),
    );
    const doneCol = target.key === 'done';
    const wasDone = t.status === 'done' || t.status === 'cancelled';
    invoke('cmd_set_task_status', { taskId: id, status: target.statuses[0] }).catch(() => reload());
    // R5-2：进出完成列同步回写源文本 checkbox
    if (doneCol !== wasDone) toggleSourceText(t, doneCol);
  };

  if (!invoke) {
    return <p style={{ color: tokens.color.fgSecondary }}>browser-mock 模式——看板仅 tauri 模式可用</p>;
  }
  if (failed) {
    return <p style={{ color: tokens.color.fgSecondary }}>看板加载失败（投影未注册？）——<button onClick={reload} style={{ color: tokens.color.accentPrimaryBright, background: 'none', border: 'none', cursor: 'pointer' }}>重试</button></p>;
  }

  return (
    <div style={{ display: 'flex', gap: tokens.spacing.sm, alignItems: 'flex-start', overflowX: 'auto' }}>
      {COLUMNS.map((col) => {
        const list = tasks.filter((t) => col.statuses.includes(t.status));
        return (
          <div
            key={col.key}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(col.key);
            }}
            onDragLeave={() => setDragOver((k) => (k === col.key ? null : k))}
            onDrop={() => drop(col.key)}
            style={{
              flex: 1,
              minWidth: 170,
              background: dragOver === col.key ? 'rgba(88,166,255,0.08)' : tokens.color.bgSurface, /* u02-allow: 链接蓝 alpha */
              border: `1px solid ${dragOver === col.key ? 'rgba(88,166,255,0.45)' : 'rgba(255,255,255,0.07)'}`, /* u02-allow: 链接蓝 alpha */
              borderRadius: tokens.radius.md,
              padding: tokens.spacing.sm,
              minHeight: 180,
              transition: 'background 120ms',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: tokens.spacing.sm }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: col.tone }}>{col.label}</span>
              <span
                style={{
                  fontSize: 11,
                  padding: '0 7px',
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.08)', /* u02-allow: 白色系装饰 alpha */
                  color: tokens.color.fgSecondary,
                }}
              >
                {list.length}
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: tokens.spacing.xs }}>
              {list.map((t) => (
                <div
                  key={t.task_id}
                  draggable
                  onDragStart={() => setDragId(t.task_id)}
                  /* R5-2：触屏 fallback——双击循环下一状态（inbox→next→
                     waiting→done→inbox）；done 往复同步回写源文本。 */
                  onDoubleClick={() => {
                    if (!invoke) return;
                    const cycle: Record<string, string> = {
                      inbox: 'next',
                      next: 'waiting',
                      waiting: 'done',
                      scheduled: 'done',
                      someday: 'done',
                      done: 'inbox',
                      cancelled: 'inbox',
                    };
                    const nextStatus = cycle[t.status] ?? 'next';
                    const nextCol = COLUMNS.find((c) => c.statuses.includes(nextStatus));
                    if (!nextCol) return;
                    setTasks((prev) =>
                      prev.map((x) => (x.task_id === t.task_id ? { ...x, status: nextStatus } : x)),
                    );
                    const doneCol = nextCol.key === 'done';
                    const wasDone = t.status === 'done' || t.status === 'cancelled';
                    invoke('cmd_set_task_status', { taskId: t.task_id, status: nextStatus }).catch(() => reload());
                    if (doneCol !== wasDone) toggleSourceText(t, doneCol);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setDragOver(null);
                  }}
                  onClick={() => onOpenNote(t.note_id)}
                  title="拖拽换列 · 点击打开源笔记"
                  style={{
                    background: tokens.color.bgElevated,
                    border: `1px solid ${dragId === t.task_id ? 'rgba(88,166,255,0.6)' : 'rgba(255,255,255,0.08)'}`, /* u02-allow: 链接蓝 alpha */
                    borderRadius: tokens.radius.sm,
                    padding: `${tokens.spacing.xs + 1}px ${tokens.spacing.sm}px`,
                    cursor: 'grab',
                    opacity: dragId === t.task_id ? 0.5 : 1,
                  }}
                >
                  <div style={{ fontSize: 13, color: tokens.color.fgPrimary, marginBottom: 2 }}>
                    {t.title}
                  </div>
                  <div style={{ fontSize: 11, color: tokens.color.fgSecondary, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    {t.priority !== 'medium' && <span>{t.priority}</span>}
                    {t.due_date != null && <span>📅 {new Date(t.due_date).toLocaleDateString()}</span>}
                    {blockedIds.has(t.task_id) && (
                      <span style={{ color: tokens.color.semanticDanger, fontWeight: 600 }}>⛔ 被前置阻塞</span>
                    )}
                    {/* F-03: 依赖管理入口（透传 stopPropagation 防行点击开笔记） */}
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setDepPanel(t); }}
                      aria-label={`管理前置任务——${t.title}`}
                      style={{
                        fontSize: 11,
                        padding: '1px 8px',
                        borderRadius: 999,
                        border: `1px solid ${tokens.color.bgElevated}`,
                        background: 'transparent',
                        color: tokens.color.accentPrimaryBright,
                        cursor: 'pointer',
                      }}
                    >
                      🔗 前置
                    </button>
                  </div>
                </div>
              ))}
              {list.length === 0 && (
                <div style={{ fontSize: 12, color: tokens.color.fgSecondary, textAlign: 'center', padding: '14px 0' }}>
                  空
                </div>
              )}
            </div>
          </div>
        );
      })}
      {/* F-03: 依赖管理面板（环拒透传 alert——Rust 域错误 fail-loud） */}
      {depPanel && (
        <TaskDependencyPanel
          invoke={invoke}
          task={depPanel}
          allTasks={tasks}
          onClose={() => setDepPanel(null)}
          onChanged={() => reload()}
        />
      )}
    </div>
  );
}
