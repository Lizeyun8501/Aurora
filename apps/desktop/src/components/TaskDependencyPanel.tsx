/**
 * F-03: 任务依赖管理面板（桌面）——KanbanBoard 行卡「依赖」入口浮层。
 *
 * 语义与移动 TasksView 前置任务 sheet 对齐（同内核依赖域=GTD 投影行
 * task_id）:
 * - 已依赖列表（可移除）+可添加候选（非终态·非自身·未在依赖中）
 * - 环拒错误显式 alert 透传（Rust 域错误 fail-loud——UI 不二次判定）
 * - invoke 参数 Tauri v2 camelCase（taskId/dependsOn——C-11 教训惯例）
 *
 * 桌面 browser-mock 边界: invoke=null 不渲染（看板本面 tauri-only）。
 */
import React, { useCallback, useEffect, useState } from 'react';
import tokens from '../design/tokens';

type InvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
interface BoardTask { task_id: string; title: string; status: string }

export default function TaskDependencyPanel(props: {
  invoke: InvokeFn | null;
  task: BoardTask;
  /** 候选源（看板全量行——面板内过滤非终态/非自身/未在依赖）。 */
  allTasks: BoardTask[];
  onClose: () => void;
  /** 边变更通知（宿主重拉 blocked 派生态）。 */
  onChanged: () => void;
}): React.ReactElement {
  const { invoke, task, allTasks, onClose, onChanged } = props;
  const [deps, setDeps] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [pick, setPick] = useState('');

  const reload = useCallback(() => {
    if (!invoke) return;
    invoke('cmd_get_task_dependencies', { taskId: task.task_id })
      .then((r) => {
        setDeps((r as string[]) ?? []);
        setLoaded(true);
      })
      .catch((e: unknown) => {
        setErr(e instanceof Error ? e.message : String(e));
        setLoaded(true);
      });
  }, [invoke, task.task_id]);

  useEffect(() => {
    reload();
  }, [reload]);

  /** Esc 关闭（dialog a11y——移动 sheet 同语义）。 */
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const depTasks = deps
    .map((id) => allTasks.find((t) => t.task_id === id))
    .filter((t): t is BoardTask => t != null);
  const candidates = allTasks.filter(
    (t) =>
      t.task_id !== task.task_id &&
      !deps.includes(t.task_id) &&
      t.status !== 'done' &&
      t.status !== 'cancelled' &&
      (pick === '' || t.title.toLowerCase().includes(pick.toLowerCase())),
  );

  const addDep = (dependsOn: string): void => {
    if (!invoke) return;
    invoke('cmd_set_task_dependency', { taskId: task.task_id, dependsOn })
      .then(() => {
        setErr(null);
        setDeps((prev) => [...prev, dependsOn]);
        onChanged();
      })
      .catch((e: unknown) => {
        /* 环拒/自依赖拒——Rust 域错误透传显示（fail-loud 不静默） */
        setErr(e instanceof Error ? e.message : String(e));
      });
  };

  const removeDep = (dependsOn: string): void => {
    if (!invoke) return;
    invoke('cmd_remove_task_dependency', { taskId: task.task_id, dependsOn })
      .then(() => {
        setErr(null);
        setDeps((prev) => prev.filter((d) => d !== dependsOn));
        onChanged();
      })
      .catch((e: unknown) => {
        setErr(e instanceof Error ? e.message : String(e));
      });
  };

  const statusOf = (id: string): string => {
    const s = allTasks.find((t) => t.task_id === id)?.status ?? '';
    return s === 'done' || s === 'cancelled' ? '已完成' : '未完成';
  };

  return (
    <div
      role="dialog"
      aria-label={`前置任务管理——${task.title}`}
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 260,
        background: 'rgba(0,0,0,0.45)', /* u02-allow: 黑色系遮罩 alpha（浮层惯例） */
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 420,
          maxHeight: '70vh',
          overflowY: 'auto',
          background: tokens.color.bgElevated,
          border: `1px solid ${tokens.color.bgElevated}`,
          borderRadius: tokens.radius.md,
          padding: tokens.spacing.md,
          display: 'flex',
          flexDirection: 'column',
          gap: tokens.spacing.sm,
        }}
      >
        <div style={{ fontSize: 15, fontWeight: 600, color: tokens.color.textPrimary }}>
          前置任务
          <div style={{ fontSize: 12, fontWeight: 400, color: tokens.color.textSecondary, marginTop: 2 }}>
            {task.title}
          </div>
        </div>
        <input
          value={pick}
          onChange={(e) => setPick(e.target.value)}
          placeholder="搜索任务设为前置…"
          aria-label="搜索候选前置任务"
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '6px 10px',
            borderRadius: tokens.radius.sm,
            border: `1px solid ${tokens.color.bgElevated}`,
            background: tokens.color.bgSurface,
            color: tokens.color.textPrimary,
            fontSize: 13,
            outline: 'none',
          }}
        />
        {err && (
          <div
            role="alert"
            style={{
              padding: '8px 12px',
              borderRadius: tokens.radius.sm,
              background: tokens.color.dangerSoftBg,
              color: tokens.color.danger,
              fontSize: 13,
            }}
          >
            {err}
          </div>
        )}
        {!loaded ? (
          <div style={{ color: tokens.color.textSecondary, fontSize: 13 }}>加载前置…</div>
        ) : (
          <>
            {depTasks.length === 0 && (
              <div style={{ color: tokens.color.textSecondary, fontSize: 13, padding: '8px 0' }}>
                无前置任务——从下方添加
              </div>
            )}
            {depTasks.map((p) => (
              <div
                key={p.task_id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 4px',
                  borderBottom: `1px solid ${tokens.color.bgElevated}`,
                }}
              >
                <span style={{ flex: 1, fontSize: 13, color: tokens.color.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {p.title}
                </span>
                <span style={{ fontSize: 11, color: tokens.color.textSecondary }}>{statusOf(p.task_id)}</span>
                <button
                  type="button"
                  onClick={() => removeDep(p.task_id)}
                  aria-label={`移除前置 ${p.title}`}
                  style={{
                    fontSize: 11,
                    padding: '2px 10px',
                    borderRadius: 999,
                    border: `1px solid ${tokens.color.bgElevated}`,
                    background: 'transparent',
                    color: tokens.color.textSecondary,
                    cursor: 'pointer',
                  }}
                >
                  移除
                </button>
              </div>
            ))}
            {candidates.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: tokens.spacing.xs }}>
                <div style={{ fontSize: 11, color: tokens.color.textSecondary }}>可添加</div>
                {candidates.slice(0, 8).map((c) => (
                  <button
                    key={c.task_id}
                    type="button"
                    onClick={() => addDep(c.task_id)}
                    aria-label={`添加前置 ${c.title}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      width: '100%',
                      textAlign: 'left',
                      padding: '6px 8px',
                      borderRadius: tokens.radius.sm,
                      border: `1px solid ${tokens.color.bgElevated}`,
                      background: tokens.color.bgSurface,
                      color: tokens.color.textPrimary,
                      cursor: 'pointer',
                      fontSize: 13,
                    }}
                  >
                    <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.title}</span>
                    <span style={{ fontSize: 11, color: tokens.color.primaryBright }}>+ 前置</span>
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              style={{
                marginTop: tokens.spacing.xs,
                alignSelf: 'flex-end',
                fontSize: 12,
                padding: '4px 14px',
                borderRadius: 999,
                border: `1px solid ${tokens.color.bgElevated}`,
                background: 'transparent',
                color: tokens.color.textSecondary,
                cursor: 'pointer',
              }}
            >
              关闭（Esc）
            </button>
          </>
        )}
      </div>
    </div>
  );
}
