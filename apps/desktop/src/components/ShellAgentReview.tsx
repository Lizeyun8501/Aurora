import { EmptyState } from '@aurora/ui-components';
/**
 * U-01 拆分①: Agent/评审/专注域——从 DesktopShell 抽离（原 351-958 行）。
 *
 * 组件: AgentPanel（DK-10 会话/Kill-Switch/审计链）· DepEditor（F-03 依赖编辑）
 * · FocusPomodoro（专注番茄）· ReviewEntryCard/WeeklyReview（周评域）。
 * 惯例对齐: LiquifyReview/CollectionView——本地 InvokeFn 型+props 注入。
 */
import React, { useCallback, useEffect, useState } from 'react';
import tokens from '../design/tokens';
import { HOTKEY_VIOLET, HOTKEY_INK } from './DesktopShell';

export type InvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

/** DK-10 切片 8：Agent 会话面板——创建/状态/强杀（Kill-Switch）+ 审计链查看。 */
interface AuditRow {
  timestamp: string;
  action: string;
  decision: string;
  tool_name: string;
  session_id: string | null;
  detail: string;
}

export function AgentPanel({ invoke }: { invoke: InvokeFn | null }): React.ReactElement {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [status, setStatus] = useState<{ killed: boolean; expired: boolean; remaining_secs: number } | null>(null);
  const [audit, setAudit] = useState<{ entries: AuditRow[]; chain_valid: boolean; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAudit = useCallback(async () => {
    if (!invoke) return;
    try {
      setAudit((await invoke('cmd_agent_audit_recent', { limit: 30 })) as {
        entries: AuditRow[];
        chain_valid: boolean;
        total: number;
      });
    } catch (e) {
      setError(String(e));
    }
  }, [invoke]);

  const refreshStatus = useCallback(async () => {
    if (!invoke || !sessionId) return;
    try {
      setStatus(
        (await invoke('cmd_agent_session_status', { sessionId })) as {
          killed: boolean;
          expired: boolean;
          remaining_secs: number;
        },
      );
    } catch {
      setStatus(null);
    }
  }, [invoke, sessionId]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);
  useEffect(() => {
    void refreshStatus();
    const t = setInterval(() => void refreshStatus(), 5000);
    return () => clearInterval(t);
  }, [refreshStatus]);

  const create = async () => {
    if (!invoke) return;
    setError(null);
    try {
      const out = (await invoke('cmd_agent_session_create')) as { id: string };
      setSessionId(out.id);
      void refreshStatus();
      void loadAudit();
    } catch (e) {
      setError(String(e));
    }
  };

  const kill = async () => {
    if (!invoke || !sessionId) return;
    try {
      await invoke('cmd_agent_session_kill', { sessionId, reason: '用户 Kill-Switch' });
      void refreshStatus();
      void loadAudit();
    } catch (e) {
      setError(String(e));
    }
  };

  const stateLabel = !sessionId
    ? '未创建'
    : status?.killed
      ? '已强杀'
      : status?.expired
        ? '已超时'
        : status
          ? `运行中 · 剩余 ${Math.floor(status.remaining_secs / 60)} 分 ${status.remaining_secs % 60} 秒`
          : '…';

  return (
    <main style={{ flex: 1, padding: tokens.spacing.lg, overflowY: 'auto' }}>
      <h1 style={{ margin: `0 0 ${tokens.spacing.md}px`, fontSize: tokens.typography.title.size }}>
        Agent 会话
      </h1>
      {!invoke ? (
        <p style={{ color: tokens.color.fgSecondary }}>browser-mock 模式——Agent 命令仅 tauri 模式可用</p>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: tokens.spacing.md, marginBottom: tokens.spacing.lg }}>
            <span
              style={{
                fontSize: tokens.typography.caption.size,
                padding: '2px 10px',
                borderRadius: 999,
                background:
                  status?.killed || status?.expired
                    ? 'rgba(229,72,77,0.18)' /* u02-allow: 危险深软底 alpha */
                    : sessionId
                      ? 'rgba(88,166,255,0.14)' /* u02-allow: 链接蓝系 alpha */
                      : 'rgba(255,255,255,0.08)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
                color: status?.killed || status?.expired ? tokens.color.semanticDanger : tokens.color.accentPrimaryBright,
              }}
            >
              {stateLabel}
            </span>
            {!sessionId && (
              <button style={depBtn} onClick={() => void create()}>
                创建会话（15 分钟限时）
              </button>
            )}
            {sessionId && !status?.killed && !status?.expired && (
              <button
                style={{
                  background: 'rgba(229,72,77,0.18)', /* u02-allow: 危险深软底 alpha */
                  color: tokens.color.semanticDanger,
                  border: '1px solid rgba(229,72,77,0.4)', /* u02-allow: 危险深软底 alpha */
                  borderRadius: tokens.radius.md,
                  padding: '2px 10px',
                  fontSize: tokens.typography.caption.size,
                  cursor: 'pointer',
                  minHeight: 28,
                }}
                onClick={() => void kill()}
              >
                ⛔ Kill-Switch 强杀
              </button>
            )}
          </div>
          {error && <p style={{ color: tokens.color.semanticDanger }}>{error}</p>}
          <h2 style={{ fontSize: tokens.typography.title.size, margin: `0 0 ${tokens.spacing.sm}px` }}>
            审计链 {audit ? (audit.chain_valid ? '· 完整 ✓' : '· 被篡改 ✗') : ''}
            <span style={{ color: tokens.color.fgSecondary, fontSize: tokens.typography.caption.size, marginLeft: tokens.spacing.sm }}>
              共 {audit?.total ?? 0} 条
            </span>
          </h2>
          {audit && audit.entries.length === 0 && (
            <EmptyState illustration="generic" title="暂无审计记录" hint="插件调用宿主能力时在此留痕" />
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: tokens.spacing.xs }}>
            {audit?.entries.map((e, i) => (
              <div
                key={`${e.timestamp}-${i}`}
                style={{
                  display: 'flex',
                  gap: tokens.spacing.sm,
                  alignItems: 'baseline',
                  background: tokens.color.bgSurface,
                  border: '1px solid rgba(255,255,255,0.08)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
                  borderRadius: tokens.radius.md,
                  padding: `${tokens.spacing.xs + 2}px ${tokens.spacing.sm}px`,
                }}
              >
                <span style={{ color: tokens.color.fgSecondary, whiteSpace: 'nowrap' }}>
                  {e.timestamp.slice(11, 19)}
                </span>
                <span
                  style={{
                    color: e.decision === 'deny' || e.decision === 'failure' ? tokens.color.semanticDanger : tokens.color.semanticSuccess,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {e.action}/{e.decision}
                </span>
                <span style={{ whiteSpace: 'nowrap' }}>{e.tool_name}</span>
                <span style={{ color: tokens.color.fgSecondary, flex: 1 }}>{e.detail}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </main>
  );
}

const depBtn = {
  background: tokens.color.bgElevated,
  color: tokens.color.fgPrimary,
  border: '1px solid rgba(255,255,255,0.12)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
  borderRadius: tokens.radius.md,
  padding: '2px 10px',
  fontSize: tokens.typography.caption.size,
  cursor: 'pointer',
  minHeight: 28,
} as const;

/** DK-21 S3：依赖编辑区——展示/添加/移除前置（成环拒绝消息直显）。 */
export function DepEditor({
  invoke,
  taskId,
  candidates,
  onDone,
}: {
  invoke: InvokeFn;
  taskId: string;
  candidates: Array<{ task_id: string; title: string }>;
  onDone: () => void;
}): React.ReactElement {
  const [deps, setDeps] = useState<string[]>([]);
  const [pick, setPick] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setDeps((await invoke('cmd_get_task_dependencies', { taskId })) as string[]);
    } catch {
      setDeps([]);
    }
  }, [invoke, taskId]);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async () => {
    if (!pick) return;
    setBusy(true);
    setError(null);
    try {
      await invoke('cmd_set_task_dependency', { taskId, dependsOn: pick });
      setPick('');
      await load();
      onDone();
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
  };

  const remove = async (dep: string) => {
    setBusy(true);
    try {
      await invoke('cmd_remove_task_dependency', { taskId, dependsOn: dep });
      await load();
      onDone();
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
  };

  const titleOf = (id: string) => candidates.find((c) => c.task_id === id)?.title ?? id;
  const available = candidates.filter((c) => c.task_id !== taskId && !deps.includes(c.task_id));

  return (
    <div
      style={{
        margin: `${tokens.spacing.xs}px 0 0 ${tokens.spacing.lg}px`,
        padding: tokens.spacing.sm,
        background: 'rgba(255,255,255,0.03)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
        borderRadius: tokens.radius.md,
        fontSize: tokens.typography.caption.size,
      }}
    >
      <div style={{ color: tokens.color.fgSecondary, marginBottom: tokens.spacing.xs }}>
        前置依赖（全部完成前本任务 ⛔）
      </div>
      {deps.length === 0 ? (
        <div style={{ color: tokens.color.fgSecondary }}>无前置</div>
      ) : (
        deps.map((d) => (
          <div key={d} style={{ display: 'flex', alignItems: 'center', gap: tokens.spacing.sm }}>
            <span>↳ {titleOf(d)}</span>
            <button style={depBtn} disabled={busy} onClick={() => void remove(d)}>
              移除
            </button>
          </div>
        ))
      )}
      {available.length > 0 && (
        <div style={{ display: 'flex', gap: tokens.spacing.sm, marginTop: tokens.spacing.xs }}>
          <select
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            style={{
              background: tokens.color.bgElevated,
              color: tokens.color.fgPrimary,
              border: '1px solid rgba(255,255,255,0.12)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
              borderRadius: tokens.radius.md,
              padding: '4px 8px',
              fontSize: tokens.typography.caption.size,
            }}
          >
            <option value="">添加前置…</option>
            {available.map((c) => (
              <option key={c.task_id} value={c.task_id}>
                {c.title}
              </option>
            ))}
          </select>
          <button style={depBtn} disabled={busy || !pick} onClick={() => void add()}>
            添加
          </button>
        </div>
      )}
      {error && <div style={{ color: tokens.color.semanticDanger, marginTop: tokens.spacing.xs }}>{error}</div>}
    </div>
  );
}

/** DK-21 S2/S3：今日任务列表 + blocked 徽章（派生态——前置非终态即阻塞；blocked 前置排序；行展开依赖编辑）。 */
/** DK-22 S2：番茄钟专注组件（25/5 可配置；visibilitychange 触发挂钟补偿——后台不丢秒）。 */
export function FocusPomodoro({ invoke }: { invoke: InvokeFn | null }): React.ReactElement {
  const [st, setSt] = useState<{
    phase: string;
    remaining_seconds: number;
    completed_work_cycles: number;
    running: boolean;
  } | null>(null);
  const [workMin, setWorkMin] = useState(25);
  const [breakMin, setBreakMin] = useState(5);

  const pull = useCallback(async () => {
    if (!invoke) return;
    try {
      setSt((await invoke('cmd_pomodoro_state')) as {
        phase: string;
        remaining_seconds: number;
        completed_work_cycles: number;
        running: boolean;
      });
    } catch {
      /* mock 态静默 */
    }
  }, [invoke]);

  useEffect(() => {
    void pull();
    if (!st?.running) return;
    const id = setInterval(() => void pull(), 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pull, st?.running]);

  useEffect(() => {
    if (!invoke) return;
    const onVis = (): void => {
      if (document.visibilityState === 'visible') void pull();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [invoke, pull]);

  const mm = st ? String(Math.floor(st.remaining_seconds / 60)).padStart(2, '0') : '--';
  const ss = st ? String(st.remaining_seconds % 60).padStart(2, '0') : '--';
  const isWork = st?.phase !== 'break';

  return (
    <div
      style={{
        marginTop: tokens.spacing.lg,
        padding: tokens.spacing.md,
        border: `1px solid ${tokens.color.bgElevated}`,
        borderRadius: 8,
      }}
    >
      <h2 style={{ fontSize: tokens.typography.title.size, margin: `0 0 ${tokens.spacing.sm}px` }}>
        专注（番茄钟 25/5 可配置）
      </h2>
      {!invoke ? (
        <p style={{ color: tokens.color.fgSecondary }}>番茄钟仅 tauri 模式可用</p>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: tokens.spacing.sm }}>
            <span style={{ fontSize: 40, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
              {mm}:{ss}
            </span>
            <span
              style={{
                color: isWork ? tokens.color.accentPrimaryBright : tokens.color.semanticSuccess,
                fontSize: tokens.typography.caption.size,
              }}
            >
              {isWork ? '工作中' : '休息中'} · 已完成 {st?.completed_work_cycles ?? 0} 轮
            </span>
          </div>
          <div style={{ display: 'flex', gap: tokens.spacing.sm, marginTop: tokens.spacing.sm }}>
            <button
              onClick={() => void invoke(st?.running ? 'cmd_pomodoro_pause' : 'cmd_pomodoro_start').then(pull)}
              style={{ padding: '4px 12px' }}
            >
              {st?.running ? '暂停' : '开始'}
            </button>
            <button onClick={() => void invoke('cmd_pomodoro_reset').then(pull)} style={{ padding: '4px 12px' }}>
              重置
            </button>
            <span style={{ color: tokens.color.fgSecondary, fontSize: tokens.typography.caption.size }}>
              工作
              <input
                type="number"
                min={1}
                max={180}
                value={workMin}
                onChange={(e) => setWorkMin(Number(e.target.value) || 1)}
                style={{ width: 48, margin: '0 4px' }}
              />
              分 / 休息
              <input
                type="number"
                min={1}
                max={120}
                value={breakMin}
                onChange={(e) => setBreakMin(Number(e.target.value) || 1)}
                style={{ width: 48, margin: '0 4px' }}
              />
              分
              <button
                onClick={() =>
                  void invoke('cmd_pomodoro_config', { workMinutes: workMin, breakMinutes: breakMin }).then(pull)
                }
                style={{ padding: '2px 8px', marginLeft: 4 }}
              >
                应用
              </button>
            </span>
          </div>
        </>
      )}
    </div>
  );
}

/* ── R15：复习入口卡（Today 视图）──────────────────────────────
 * 五批 Distill 管线的用户可见面：命令面板入口之外的正门——
 * due 轻量计数徽标（cmd_review_due_count O(1) 读模型长度）+
 * 「开始复习」按钮开 ReviewPanel。0 张时低视认（可点击空跑）。 */
export function ReviewEntryCard({
  invoke,
  onOpen,
}: {
  invoke: InvokeFn | null;
  onOpen: () => void;
}): React.ReactElement {
  const [due, setDue] = useState<number | null>(null);
  useEffect(() => {
    if (!invoke) return;
    const load = (): void => {
      invoke('cmd_review_due_count')
        .then((r) => setDue((r as { count: number }).count))
        .catch(() => setDue(0));
    };
    load();
    // R17-α2：due 徽标实时性——评分（ReviewPanel）与建卡（Distill 面）后
    // 派 aurora:review-dirty，此处重拉（R15 遗留 stale 边界清偿）
    window.addEventListener('aurora:review-dirty', load);
    return () => window.removeEventListener('aurora:review-dirty', load);
  }, [invoke]);
  const hot = (due ?? 0) > 0;
  return (
    <div
      style={{
        marginTop: tokens.spacing.lg,
        background: tokens.color.bgSurface,
        border: `1px solid ${hot ? 'rgba(201,169,255,0.35)' : 'rgba(255,255,255,0.08)'}`, /* u02-allow: 稀有 rgba */
        borderRadius: tokens.radius.lg,
        padding: tokens.spacing.md,
        display: 'flex',
        alignItems: 'center',
        gap: tokens.spacing.md,
      }}
    >
      <div style={{ fontSize: 28, fontWeight: 700, color: hot ? HOTKEY_VIOLET : tokens.color.fgSecondary }}>
        {due ?? '…'}
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 600 }}>到期复习</div>
        <div style={{ fontSize: tokens.typography.caption.size, color: tokens.color.fgSecondary }}>
          {hot ? '有卡片到达复习窗口（FSRS 调度）' : '暂无到期卡——在笔记详情页「建卡」生成 Distill 闪卡'}
        </div>
      </div>
      <button
        onClick={onOpen}
        style={{
          background: hot ? HOTKEY_VIOLET : 'transparent',
          border: `1px solid ${hot ? HOTKEY_VIOLET : 'rgba(255,255,255,0.18)'}`, /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
          color: hot ? HOTKEY_INK : tokens.color.fgSecondary,
          borderRadius: tokens.radius.sm,
          padding: '6px 14px',
          cursor: 'pointer',
          fontWeight: 600,
        }}
      >
        开始复习
      </button>
    </div>
  );
}

/** DK-25 S2：周回顾面板（全周口径——本周/上周切换；周一 00:00 ~ 周日 23:59:59.999 闭区间）。 */
export function WeeklyReview({ invoke }: { invoke: InvokeFn | null }): React.ReactElement {
  const [sum, setSum] = useState<{
    range_label: string;
    completed_count: number;
    total_estimate_minutes: number;
    total_actual_minutes: number;
    deviation_rate: number | null;
    per_task: Array<{ task_id: string; title: string; estimate_minutes: number; actual_minutes: number; deviation: number | null }>;
  } | null>(null);
  const [weekOffset, setWeekOffset] = useState(0); // 0=本周，-1=上周

  useEffect(() => {
    if (!invoke) return;
    (async () => {
      try {
        // 本周/上周周一锚点（本地口径由后端解析，前端只传偏移）
        const d = new Date();
        const back = (d.getUTCDay() + 6) % 7; // 周一=0
        const monday = new Date(d);
        monday.setUTCDate(d.getUTCDate() - back + weekOffset * 7);
        const ymd = monday.toISOString().slice(0, 10);
        const out = await invoke('cmd_weekly_review', { weekStart: ymd });
        setSum(out as never);
      } catch {
        /* mock 态静默 */
      }
    })();
  }, [invoke, weekOffset]);

  const pct = sum?.deviation_rate != null ? `${(sum.deviation_rate * 100).toFixed(0)}%` : '—';
  const over = (sum?.deviation_rate ?? 0) > 0;

  return (
    <div
      style={{
        marginTop: tokens.spacing.lg,
        padding: tokens.spacing.md,
        border: `1px solid ${tokens.color.bgElevated}`,
        borderRadius: 8,
      }}
    >
      <h2 style={{ fontSize: tokens.typography.title.size, margin: `0 0 ${tokens.spacing.sm}px` }}>
        周回顾
        <span style={{ marginLeft: 8, color: tokens.color.fgSecondary, fontSize: tokens.typography.caption.size }}>
          {sum?.range_label ?? ''}
        </span>
      </h2>
      <div style={{ display: 'flex', gap: 8, marginBottom: tokens.spacing.sm }}>
        <button
          onClick={() => setWeekOffset(0)}
          style={{
            padding: '2px 10px',
            fontWeight: weekOffset === 0 ? 700 : 400,
            color: weekOffset === 0 ? tokens.color.accentPrimaryBright : tokens.color.fgSecondary,
          }}
        >
          本周
        </button>
        <button
          onClick={() => setWeekOffset(-1)}
          style={{
            padding: '2px 10px',
            fontWeight: weekOffset === -1 ? 700 : 400,
            color: weekOffset === -1 ? tokens.color.accentPrimaryBright : tokens.color.fgSecondary,
          }}
        >
          上周
        </button>
      </div>
      {!invoke || !sum ? (
        <p style={{ color: tokens.color.fgSecondary }}>统计加载中…</p>
      ) : (
        <>
          <p style={{ margin: `0 0 ${tokens.spacing.sm}px` }}>
            完成任务 {sum.completed_count} 项 · 预计 {sum.total_estimate_minutes} 分 · 实际{' '}
            {sum.total_actual_minutes} 分 ·{' '}
            <span style={{ color: over ? tokens.color.semanticDanger : tokens.color.semanticSuccess, fontWeight: 600 }}>
              偏差 {pct}
            </span>
            {sum.deviation_rate == null && (sum.completed_count === 0 ? '（空周）' : '（无预估样本）')}
          </p>
          {sum.per_task.length > 0 && (
            <table style={{ borderCollapse: 'collapse', width: '100%' }}>
              <tbody>
                {sum.per_task.map((r) => (
                  <tr key={r.task_id}>
                    <td style={{ padding: 2, color: tokens.color.fgSecondary }}>{r.title}</td>
                    <td style={{ padding: 2, fontVariantNumeric: 'tabular-nums' }}>
                      {r.estimate_minutes || '—'} / {r.actual_minutes} 分
                    </td>
                    <td
                      style={{
                        padding: 2,
                        fontVariantNumeric: 'tabular-nums',
                        color: (r.deviation ?? 0) > 0 ? tokens.color.semanticDanger : tokens.color.fgSecondary,
                      }}
                    >
                      {r.deviation != null ? `${(r.deviation * 100).toFixed(0)}%` : '未估'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}
