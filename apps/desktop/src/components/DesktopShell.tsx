/**
 * Aurora Desktop Shell — V23-I5（三栏布局闭环）
 *
 * 布局（V19 §3 桌面信息架构落地）:
 * - Sidebar: 笔记列表 + 新建 + 视图导航（笔记 / 今日）
 * - EditorPane: 选中笔记的标题 + 正文预览 + 元信息; 未选中空状态引导
 * - StatusBar: IPC 模式（tauri / browser-mock）+ 版本 + 今日统计
 *
 * 数据通路（I1 双通路策略承继）:
 * - tauri 模式: invoke(cmd_*) 直连内核
 * - browser-mock 模式: 内存演示数据（当前环境无 Tauri WebView 宿主,
 *   UI 完整性靠此通路验证; Tauri 编译环境补齐后零改动切换）
 *
 * 样式全部引用 design/tokens（单一事实源 — 禁止硬编码色值）。
 * 无障碍: 焦点环 2px focus 色 / 触控目标 ≥44px / 对比度 ≥4.5:1（tokens.a11y）。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState, Suspense } from 'react';
import tokens from '../design/tokens';
import {
  THEME_WHITELIST, THEME_DEFAULTS, THEME_PRESETS,
  validateTheme, applyTheme, clearTheme, exportThemeJSON, importThemeJSON,
  type ThemeTokenKey,
  DialogHost,
} from '@aurora/ui-components';
import { dialog } from '@aurora/ui-components'; // A-11: 主题 VM（白名单+对比度——双端同源）+C-05 DialogHost
import type { AuroraEditorHandle } from '@aurora/ui-components';
import { focusTopLevelBlock, getCurrentFocus } from '@aurora/ui-components';
import { AttachmentPreview } from '@aurora/ui-components';
import { MarkdownSourceEditor, useMarkdownSourceMode } from '@aurora/ui-components';
import { NoteBreadcrumb, setBlockRefResolver, BLOCK_REF_OPEN_EVENT } from '@aurora/ui-components';
import type { PreviewAttachmentDto } from '@aurora/ui-components';
import CommandPalette, { type PaletteItem } from './CommandPalette';
import ImportWizard from './ImportWizard';
// B-02 切片四: 重视图 React.lazy（首屏 bundle 只载 Shell+notes/today——
// 按需 chunk;Suspense 兜底占位零闪烁——纯加载策略,零行为变化）
const CanvasView = React.lazy(() => import('./CanvasView'));
const TrashView = React.lazy(() => import('./TrashView'));
const SmartFolderView = React.lazy(() => import('./SmartFolderView'));
const GraphPanel = React.lazy(() => import('./GraphPanel'));
const TodoView = React.lazy(() => import('./TodoView'));
const CalendarPanel = React.lazy(() => import('./CalendarPanel')); // A-08: 桌面日历视图（双端对称）
const TagView = React.lazy(() => import('./TagView'));
import ShortcutSettings from './ShortcutSettings';
import { DEFAULT_SHORTCUTS, comboMatches, type ShortcutTable } from '../shortcuts';
import VersionHistoryPanel from './VersionHistoryPanel';
import TodayDailyNote from './TodayDailyNote';
const LiquifyReview = React.lazy(() => import('./LiquifyReview'));
import PairDialog from './PairDialog';
import QuickCapture, { useQuickCaptureEvent } from './QuickCapture';
import ReviewPanel from './ReviewPanel';
import ReviewStatsPanel from './ReviewStatsPanel'; // R17：FSRS 统计面板（Bravo T4 交付，Alpha 挂载）
import CoverHeader from './CoverHeader';
const CollectionView = React.lazy(() => import('./CollectionView'));
// DK-48 同步体验三组件（badge 常驻 + 两面板浮层；数据面只读消费）
import SyncStatusBadge from './SyncStatusBadge';
import QueuePanel from './QueuePanel';
import ConflictReviewPanel from './ConflictReviewPanel';
const MarketplaceView = React.lazy(() => import('./MarketplaceView'));
const PluginsView = React.lazy(() => import('./PluginsView'));

export interface InvokeFn {
  (cmd: string, args?: Record<string, unknown>): Promise<unknown>;
}

export interface NoteSummary {
  note_id: string;
  title: string;
  updated_at: string;
}

export interface NoteContent {
  note_id: string;
  title: string;
  content: string;
  updated_at: string;
  /** DK-2.5：标签集（NoteRecord.tags 透传；存量可能缺省——可选）。 */
  tags?: string[];
}

/** DK-02 S2 树形侧栏：cmd_list_tree 扁平节点 DTO（与 write_path::TreeNode 对齐）。 */
export interface TreeNodeFlat {
  note_id: string;
  kind: 'Note' | 'Folder' | 'SmartFolder';
  title: string;
  parent_id: string | null;
  sort_order: number;
}

/** 嵌套树节点（UI 端组装——扁平数组按 parent_id 归位）。 */
interface NoteTreeNode extends TreeNodeFlat {
  children: NoteTreeNode[];
}

/**
 * DK-35：SmartFolder mock invoke（browser-mock 态专供 SmartFolderView 数据面——
 * 生产 Tauri invoke 不受影响）。契约对齐 SmartFolderView 三个 cmd 的 DTO。
 */
const MOCK_SMART_FOLDER_ITEMS = [
  { note_id: 'mock-n-sf-1', title: '待办：周一站会纪要', updated_at: '2026-10-05T09:00:00Z' },
  { note_id: 'mock-n-sf-2', title: '待办：DK-33 依赖盘点', updated_at: '2026-10-05T20:00:00Z' },
];
function mockSmartFolderInvoke(cmd: string): Promise<unknown> {
  switch (cmd) {
    case 'cmd_smartfolder_list_items':
      return Promise.resolve(MOCK_SMART_FOLDER_ITEMS);
    case 'cmd_smartfolder_get_rule':
      return Promise.resolve({ title_contains: '待办', tags_include: ['wip'], tags_exclude: [] });
    case 'cmd_smartfolder_set_rule':
      return Promise.resolve(null);
    default:
      return Promise.reject(new Error(`mock invoke: unsupported cmd ${cmd}`));
  }
}

/** 扁平 → 嵌套树（(parent_id, sort_order) 排序，尾注 title 稳定序；孤儿兜挂根）。 */
export function buildTree(flat: TreeNodeFlat[]): NoteTreeNode[] {
  const byId = new Map<string, NoteTreeNode>();
  for (const f of flat) byId.set(f.note_id, { ...f, children: [] });
  const roots: NoteTreeNode[] = [];
  for (const node of byId.values()) {
    const parent = node.parent_id ? byId.get(node.parent_id) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const sort = (ns: NoteTreeNode[]): void => {
    ns.sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title));
    for (const n of ns) sort(n.children);
  };
  sort(roots);
  return roots;
}

/** `cmd_read_attachment` 返回 DTO（与 src-tauri attachment_commands 对齐） */
export interface ReadAttachment {
  attachment_id: string;
  note_id: string;
  file_name: string;
  mime: string;
  size: number;
  data_base64: string;
}

/** 正文中 `attachment://` 引用（DK-09 引用形态定调：`attachment://{id}`） */
export interface AttachmentRef {
  /** id（scheme 后本体） */
  id: string;
  /** markdown 链接 alt/文本（`![alt](...)` / `[alt](...)` 的 alt 段） */
  label: string;
  /** true = 图片语法 `![...]`（预览内联渲染），false = 普通链接 */
  isImage: boolean;
}

const ATTACHMENT_LINK_RE = /(!?)\[([^\]\n]*)\]\(attachment:\/\/([^)\s]+)\)/g;

/**
 * 从 markdown 正文抽取 attachment:// 引用（DK-09 渲染接线）。
 * - 只识别定调形态 `[...](attachment://{id})`（含图片 `!` 前缀）；
 * - 同 id 多次引用去重（首处 label/形态生效）；
 * - id 过白名单校验（与 core validate_attachment_id 同规则）——非法形态
 *   直接忽略，不发 IPC（防注入面收敛在前端入口）。
 */
export function extractAttachmentRefs(content: string): AttachmentRef[] {
  const seen = new Map<string, AttachmentRef>();
  for (const m of content.matchAll(ATTACHMENT_LINK_RE)) {
    const [, bang, label, id] = m;
    if (seen.has(id)) continue;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) continue;
    seen.set(id, { id, label: label || id, isImage: bang === '!' });
  }
  return [...seen.values()];
}

/** 人类可读大小（附件卡展示） */
function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// ADR-006（B-03）: 令牌纪律——专属扩展色常量化（非 tokens 12 键的语义域;
// 禁新增裸 hex——ADR §5）
const HOTKEY_VIOLET = tokens.color.accentViolet;
const FALLBACK_GRAY = tokens.color.fallbackGray;
const ON_PRIMARY_INK = tokens.color.onPrimary;
const HOTKEY_INK = tokens.color.onAccent;

export type MainView =
  | 'notes'
  | 'today'
  | 'canvas'
  | 'trash'
  | 'tags'
  | 'liquify'
  | 'agent'
  | 'smartfolder'
  | 'marketplace'
  | 'plugins'
  | 'collections'
  | 'tasks'
  | 'calendar'; // A-08: 桌面日历视图

/** browser-mock 演示数据 — 形状与内核 NoteSummary/NoteContent 对齐 */
const MOCK_NOTES: NoteSummary[] = [
  { note_id: 'n1', title: 'V23 迭代复盘', updated_at: '2026-09-09 21:40' },
  { note_id: 'n2', title: 'NTN HARQ 反馈禁用场景', updated_at: '2026-09-09 20:12' },
  { note_id: 'n3', title: 'Rust 异步锁安全清单', updated_at: '2026-09-08 18:05' },
];

const MOCK_CONTENT: Record<string, NoteContent> = {
  n1: {
    note_id: 'n1',
    title: 'V23 迭代复盘',
    content:
      '# V23 迭代复盘\n\n- I0 安全收口: 审计哈希链落地\n- I2 Mirror 单向导出: data/mirror/ 即活笔记库\n- I4 Agent 现场感知: get_agent_context 四段结构\n- I5 MCP 契约: 四工具 schema 冻结\n\n待办: 传输层接入 / WASM L0 权限 / 时间机器定时器。',
    updated_at: '2026-09-09 21:40',
  },
  n2: {
    note_id: 'n2',
    title: 'NTN HARQ 反馈禁用场景',
    content:
      '# NTN HARQ 反馈禁用场景\n\n跨层调度专利分析要点:\n1. 反馈禁用触发条件（链路质量阈值）\n2. 下行重传调度补偿策略\n3. 与 SR/CSI 复用冲突消解。',
    updated_at: '2026-09-09 20:12',
  },
  n3: {
    note_id: 'n3',
    title: 'Rust 异步锁安全清单',
    content:
      '# Rust 异步锁安全清单\n\n- 持锁跨 await: 编译期不可检, 用扫描脚本\n- tokio::sync::Mutex 优先于 std\n- 死锁四条件与 breaking 策略。',
    updated_at: '2026-09-08 18:05',
  },
};

/** 统一数据门面: tauri invoke 优先, 缺失回落 mock（UI 两模式形状一致） */
function useDataBridge(invoke: InvokeFn | null) {
  return useMemo(
    () => ({
      async listNotes(): Promise<NoteSummary[]> {
        if (invoke) {
          try {
            return (await invoke('cmd_list_notes')) as NoteSummary[];
          } catch {
            /* fallthrough to mock */
          }
        }
        return MOCK_NOTES;
      },
      async getContent(noteId: string): Promise<NoteContent | null> {
        if (invoke) {
          try {
            // DK-05 S2: 修正命令名 — 内核 handler 是 cmd_get_note（原
            // cmd_get_note_content 不存在，tauri 模式下会 404 回落 mock）
            return (await invoke('cmd_get_note', { note_id: noteId })) as NoteContent;
          } catch {
            /* fallthrough to mock */
          }
        }
        return MOCK_CONTENT[noteId] ?? null;
      },
      /** DK-05 S2 落库：编辑产物（markdown-ish 文本）经既有 cmd_update_note（禁绕过） */
      async saveContent(noteId: string, content: string): Promise<void> {
        if (invoke) {
          await invoke('cmd_update_note', { note_id: noteId, content });
          return;
        }
        // browser-mock: 内存更新（往返一致验证通路）+ 测试钩子
        if (MOCK_CONTENT[noteId]) MOCK_CONTENT[noteId].content = content;
        (window as any).__lastSaved = { noteId, content };
      },
      /** DK-05 S3 编辑器快照读取（notesnap kv；null = 降级 md 灌入） */
      async getSnapshot(noteId: string): Promise<string | null> {
        if (invoke) {
          try {
            return (await invoke('cmd_get_note_snapshot', { note_id: noteId })) as string | null;
          } catch {
            return null;
          }
        }
        return MOCK_SNAPSHOTS[noteId] ?? null;
      },
      /** DK-05 S3 编辑器快照写入（cmd_save_note_snapshot 合并语义） */
      async saveSnapshot(noteId: string, snapshotB64: string): Promise<void> {
        if (invoke) {
          await invoke('cmd_save_note_snapshot', { note_id: noteId, snapshot_b64: snapshotB64 });
          return;
        }
        MOCK_SNAPSHOTS[noteId] = snapshotB64;
        (window as any).__snapshots = MOCK_SNAPSHOTS;
      },
      async todayStats(): Promise<{ active: number; done: number; due_today: number } | null> {
        if (invoke) {
          try {
            return (await invoke('cmd_today_view_stats')) as {
              active: number;
              done: number;
              due_today: number;
            };
          } catch {
            return null;
          }
        }
        return { active: 3, done: 5, due_today: 2 }; // mock
      },
      async createNote(title: string): Promise<void> {
        if (invoke) {
          invoke('cmd_create_note', { title }).catch(() => {});
        }
      },
      /** DK-02 S2：目录树扁平列表（browser-mock 返回样本树——DK-35：含 SmartFolder 节点供 DOM 冒烟）。 */
      async listTree(): Promise<TreeNodeFlat[]> {
        if (invoke) {
          return (await invoke('cmd_list_tree')) as TreeNodeFlat[];
        }
        return [
          { note_id: 'mock-sf-01', kind: 'SmartFolder', title: '全部待办', parent_id: null, sort_order: 0 },
          { note_id: 'mock-f-01', kind: 'Folder', title: '项目', parent_id: null, sort_order: 1 },
          { note_id: 'mock-n-01', kind: 'Note', title: '示例笔记', parent_id: 'mock-f-01', sort_order: 0 },
        ];
      },
      /** DK-02 S2：新建文件夹（根级传 null）。 */
      async createFolder(parentId: string | null, title: string): Promise<boolean> {
        if (invoke) {
          await invoke('cmd_create_folder', { parent_id: parentId, title });
          return true;
        }
        return false;
      },
      /** DK-02 S2：移动节点（newParentId=null 挂根）。 */
      async moveNote(noteId: string, newParentId: string | null): Promise<boolean> {
        if (invoke) {
          await invoke('cmd_move_note', { note_id: noteId, new_parent_id: newParentId, sort_order: 0 });
          return true;
        }
        return false;
      },
      /** DK-02 S2：重命名文件夹。 */
      async renameFolder(folderId: string, newTitle: string): Promise<boolean> {
        if (invoke) {
          await invoke('cmd_rename_folder', { folder_id: folderId, new_title: newTitle });
          return true;
        }
        return false;
      },
    }),
    [invoke],
  );
}

/** DK-05 S3 browser-mock 编辑器快照存储（notesnap 同构内存态） */
const MOCK_SNAPSHOTS: Record<string, string> = {};

const SIDEBAR_W = 248;

/** DK-10 切片 8：Agent 会话面板——创建/状态/强杀（Kill-Switch）+ 审计链查看。 */
interface AuditRow {
  timestamp: string;
  action: string;
  decision: string;
  tool_name: string;
  session_id: string | null;
  detail: string;
}

function AgentPanel({ invoke }: { invoke: InvokeFn | null }): React.ReactElement {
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
        <p style={{ color: tokens.color.textSecondary }}>browser-mock 模式——Agent 命令仅 tauri 模式可用</p>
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
                    ? 'rgba(229,72,77,0.18)'
                    : sessionId
                      ? 'rgba(88,166,255,0.14)'
                      : 'rgba(255,255,255,0.08)',
                color: status?.killed || status?.expired ? tokens.color.danger : tokens.color.primaryBright,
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
                  background: 'rgba(229,72,77,0.18)',
                  color: tokens.color.danger,
                  border: '1px solid rgba(229,72,77,0.4)',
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
          {error && <p style={{ color: tokens.color.danger }}>{error}</p>}
          <h2 style={{ fontSize: tokens.typography.title.size, margin: `0 0 ${tokens.spacing.sm}px` }}>
            审计链 {audit ? (audit.chain_valid ? '· 完整 ✓' : '· 被篡改 ✗') : ''}
            <span style={{ color: tokens.color.textSecondary, fontSize: tokens.typography.caption.size, marginLeft: tokens.spacing.sm }}>
              共 {audit?.total ?? 0} 条
            </span>
          </h2>
          {audit && audit.entries.length === 0 && (
            <p style={{ color: tokens.color.textSecondary }}>暂无审计记录</p>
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
                  border: '1px solid rgba(255,255,255,0.08)',
                  borderRadius: tokens.radius.md,
                  padding: `${tokens.spacing.xs + 2}px ${tokens.spacing.sm}px`,
                }}
              >
                <span style={{ color: tokens.color.textSecondary, whiteSpace: 'nowrap' }}>
                  {e.timestamp.slice(11, 19)}
                </span>
                <span
                  style={{
                    color: e.decision === 'deny' || e.decision === 'failure' ? tokens.color.danger : tokens.color.success,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {e.action}/{e.decision}
                </span>
                <span style={{ whiteSpace: 'nowrap' }}>{e.tool_name}</span>
                <span style={{ color: tokens.color.textSecondary, flex: 1 }}>{e.detail}</span>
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
  color: tokens.color.textPrimary,
  border: '1px solid rgba(255,255,255,0.12)',
  borderRadius: tokens.radius.md,
  padding: '2px 10px',
  fontSize: tokens.typography.caption.size,
  cursor: 'pointer',
  minHeight: 28,
} as const;

/** DK-21 S3：依赖编辑区——展示/添加/移除前置（成环拒绝消息直显）。 */
function DepEditor({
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
        background: 'rgba(255,255,255,0.03)',
        borderRadius: tokens.radius.md,
        fontSize: tokens.typography.caption.size,
      }}
    >
      <div style={{ color: tokens.color.textSecondary, marginBottom: tokens.spacing.xs }}>
        前置依赖（全部完成前本任务 ⛔）
      </div>
      {deps.length === 0 ? (
        <div style={{ color: tokens.color.textSecondary }}>无前置</div>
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
              color: tokens.color.textPrimary,
              border: '1px solid rgba(255,255,255,0.12)',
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
      {error && <div style={{ color: tokens.color.danger, marginTop: tokens.spacing.xs }}>{error}</div>}
    </div>
  );
}

/** DK-21 S2/S3：今日任务列表 + blocked 徽章（派生态——前置非终态即阻塞；blocked 前置排序；行展开依赖编辑）。 */
/** DK-22 S2：番茄钟专注组件（25/5 可配置；visibilitychange 触发挂钟补偿——后台不丢秒）。 */
function FocusPomodoro({ invoke }: { invoke: InvokeFn | null }): React.ReactElement {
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
        <p style={{ color: tokens.color.textSecondary }}>番茄钟仅 tauri 模式可用</p>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: tokens.spacing.sm }}>
            <span style={{ fontSize: 40, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
              {mm}:{ss}
            </span>
            <span
              style={{
                color: isWork ? tokens.color.primaryBright : tokens.color.success,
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
            <span style={{ color: tokens.color.textSecondary, fontSize: tokens.typography.caption.size }}>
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
function ReviewEntryCard({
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
        border: `1px solid ${hot ? 'rgba(201,169,255,0.35)' : 'rgba(255,255,255,0.08)'}`,
        borderRadius: tokens.radius.lg,
        padding: tokens.spacing.md,
        display: 'flex',
        alignItems: 'center',
        gap: tokens.spacing.md,
      }}
    >
      <div style={{ fontSize: 28, fontWeight: 700, color: hot ? HOTKEY_VIOLET : tokens.color.textSecondary }}>
        {due ?? '…'}
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 600 }}>到期复习</div>
        <div style={{ fontSize: tokens.typography.caption.size, color: tokens.color.textSecondary }}>
          {hot ? '有卡片到达复习窗口（FSRS 调度）' : '暂无到期卡——在笔记详情页「建卡」生成 Distill 闪卡'}
        </div>
      </div>
      <button
        onClick={onOpen}
        style={{
          background: hot ? HOTKEY_VIOLET : 'transparent',
          border: `1px solid ${hot ? HOTKEY_VIOLET : 'rgba(255,255,255,0.18)'}`,
          color: hot ? HOTKEY_INK : tokens.color.textSecondary,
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
function WeeklyReview({ invoke }: { invoke: InvokeFn | null }): React.ReactElement {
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
        <span style={{ marginLeft: 8, color: tokens.color.textSecondary, fontSize: tokens.typography.caption.size }}>
          {sum?.range_label ?? ''}
        </span>
      </h2>
      <div style={{ display: 'flex', gap: 8, marginBottom: tokens.spacing.sm }}>
        <button
          onClick={() => setWeekOffset(0)}
          style={{
            padding: '2px 10px',
            fontWeight: weekOffset === 0 ? 700 : 400,
            color: weekOffset === 0 ? tokens.color.primaryBright : tokens.color.textSecondary,
          }}
        >
          本周
        </button>
        <button
          onClick={() => setWeekOffset(-1)}
          style={{
            padding: '2px 10px',
            fontWeight: weekOffset === -1 ? 700 : 400,
            color: weekOffset === -1 ? tokens.color.primaryBright : tokens.color.textSecondary,
          }}
        >
          上周
        </button>
      </div>
      {!invoke || !sum ? (
        <p style={{ color: tokens.color.textSecondary }}>统计加载中…</p>
      ) : (
        <>
          <p style={{ margin: `0 0 ${tokens.spacing.sm}px` }}>
            完成任务 {sum.completed_count} 项 · 预计 {sum.total_estimate_minutes} 分 · 实际{' '}
            {sum.total_actual_minutes} 分 ·{' '}
            <span style={{ color: over ? tokens.color.danger : tokens.color.success, fontWeight: 600 }}>
              偏差 {pct}
            </span>
            {sum.deviation_rate == null && (sum.completed_count === 0 ? '（空周）' : '（无预估样本）')}
          </p>
          {sum.per_task.length > 0 && (
            <table style={{ borderCollapse: 'collapse', width: '100%' }}>
              <tbody>
                {sum.per_task.map((r) => (
                  <tr key={r.task_id}>
                    <td style={{ padding: 2, color: tokens.color.textSecondary }}>{r.title}</td>
                    <td style={{ padding: 2, fontVariantNumeric: 'tabular-nums' }}>
                      {r.estimate_minutes || '—'} / {r.actual_minutes} 分
                    </td>
                    <td
                      style={{
                        padding: 2,
                        fontVariantNumeric: 'tabular-nums',
                        color: (r.deviation ?? 0) > 0 ? tokens.color.danger : tokens.color.textSecondary,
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

/** R3-2：TodayTaskRow 行数据面（due_date 加——分区判定键）。 */
interface TodayTaskRow {
  task_id: string;
  /** C-03: 双锚定来源笔记（知识—行动同屏过滤键;空串=无锚定）。 */
  note_id?: string;
  title: string;
  status: string;
  priority?: string;
  due_date?: number | null;
  blocked: boolean;
}

/**
 * C-03：分区标题行（h2+aria-labelledby 锚 id;红徽标态=逾期——红底
 * 计数徽标,非逾期=中性徽标;subtitle=折叠区摘要（后续区 N 天窗口）。
 */
function SectionHead({
  label,
  count,
  tone,
  id,
  red,
  subtitle,
  right,
}: {
  label: string;
  count: number;
  tone: string;
  id: string;
  red?: boolean;
  subtitle?: string;
  right?: React.ReactNode;
}): React.ReactElement {
  return (
    <div
      id={`${id}-head`}
      role="heading"
      aria-level={2}
      style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: tokens.spacing.sm, marginBottom: 2 }}
    >
      <h2
        style={{ fontSize: tokens.typography.caption.size, fontWeight: 600, color: tone, margin: 0 }}
      >
        {label}
      </h2>
      <span
        style={{
          fontSize: tokens.typography.caption.size,
          padding: '0 7px',
          borderRadius: 999,
          background: red ? 'rgba(229,72,77,0.18)' : 'rgba(255,255,255,0.08)',
          color: red ? tokens.color.danger : tone,
          fontWeight: red ? 700 : 400,
          border: red ? '1px solid rgba(229,72,77,0.45)' : 'none',
        }}
      >
        {count}
      </span>
      {subtitle && (
        <span style={{ fontSize: tokens.typography.caption.size, color: tokens.color.textSecondary }}>
          {subtitle}
        </span>
      )}
      <span style={{ flex: 1 }} />
      {right}
    </div>
  );
}

/**
 * R3-2 + C-03：今日三分区（Todoist 式——逾期/今天/后续）。
 * C-03 增量:
 * - 逾期=红计数徽标置顶;行内「顺延到今天」一键（cmd_reschedule_task
 *   WritePath→TaskRescheduled 事件→投影同步,DoD 2:顺延后从逾期消失/现今天）
 * - 后续=默认折叠（折叠钮 aria-expanded;显示天数窗口摘要）
 * - 空分区不渲染标题（既有）+全空=单张引导卡（新建任务/从笔记提取——
 *   无重复空文案,DoD 3）
 * - 知识—行动同屏:行内来源笔记徽标（note_id 双锚定——点击跳编辑器,
 *   按任务行过滤非全量堆叠;不新增第四栏——番茄钟/AI 洞察位保持）
 */
function TodayTaskRows({ invoke, onOpenNote }: { invoke: InvokeFn | null; onOpenNote?: (noteId: string) => void }): React.ReactElement {
  const [rows, setRows] = useState<TodayTaskRow[]>([]);
  const [upcoming, setUpcoming] = useState<TodayTaskRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [upOpen, setUpOpen] = useState(false); // C-03: 后续默认折叠
  const [deferring, setDeferring] = useState<string | null>(null); // 顺延中行

  const refresh = useCallback(async () => {
    if (!invoke) return;
    try {
      const out = (await invoke('cmd_today_task_rows')) as TodayTaskRow[];
      setRows(out);
    } catch {
      /* 投影未注册等场景静默（列表为空态） */
    }
    try {
      const up = (await invoke('cmd_upcoming_tasks', { days: 7 })) as TodayTaskRow[];
      setUpcoming(up);
    } catch {
      setUpcoming([]); // 后续窗口降级静默
    }
    setLoaded(true);
  }, [invoke]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** C-03: 顺延到今天（WritePath 正门——cmd_reschedule_task 发
   * TaskRescheduled 事件,投影重投后 refresh 即分区归位,DoD 2）。 */
  const deferToToday = useCallback(
    async (taskId: string) => {
      if (!invoke || deferring) return;
      setDeferring(taskId);
      const n = new Date();
      const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
      try {
        await invoke('cmd_reschedule_task', { taskId, newDue: today });
        await refresh(); // 投影同步——任务即从逾期区消失、入今天区
      } catch {
        /* reschedule 失败静默（事件总线/投影异常——列表旧态保守显示） */
      } finally {
        setDeferring(null);
      }
    },
    [invoke, deferring, refresh],
  );

  // 分区判定（本地时区今日 0 点为界；due 缺失归今天）
  const dayStart = (() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  })();
  const overdue = rows.filter((r) => r.due_date != null && r.due_date < dayStart);
  const todayRows = rows.filter((r) => !(r.due_date != null && r.due_date < dayStart));

  const renderRow = (r: TodayTaskRow, opts?: { overdue?: boolean }) => (
    <div key={r.task_id}>
      <div
        onClick={() => setExpanded(expanded === r.task_id ? null : r.task_id)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: tokens.spacing.sm,
          background: tokens.color.bgSurface,
          border: opts?.overdue ? '1px solid rgba(229,72,77,0.45)' : '1px solid rgba(255,255,255,0.08)',
          borderRadius: tokens.radius.md,
          padding: `${tokens.spacing.xs + 2}px ${tokens.spacing.sm}px`,
          cursor: 'pointer',
        }}
      >
        <span
          style={{
            fontSize: tokens.typography.caption.size,
            padding: '1px 8px',
            borderRadius: 999,
            background: r.blocked ? 'rgba(229,72,77,0.18)' : 'rgba(88,166,255,0.14)',
            color: r.blocked ? tokens.color.danger : tokens.color.primaryBright,
            whiteSpace: 'nowrap',
          }}
          title={r.blocked ? '前置任务未完成——阻塞中' : r.status}
        >
          {r.blocked ? '⛔ blocked' : r.status}
        </span>
        {opts?.overdue && (
          <span style={{ color: tokens.color.danger, fontSize: tokens.typography.caption.size }}>
            逾期 {Math.max(1, Math.ceil((dayStart - (r.due_date ?? 0)) / 86_400_000))} 天
          </span>
        )}
        <span style={{ fontSize: tokens.typography.body.size, flex: 1 }}>{r.title}</span>
        {r.note_id && onOpenNote && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenNote(r.note_id!);
            }}
            title={`来源笔记（知识—行动同屏）: ${r.note_id}`}
            aria-label={`打开来源笔记 ${r.note_id}`}
            style={{
              border: '1px solid rgba(138,184,255,0.35)',
              background: 'rgba(88,166,255,0.10)',
              color: tokens.color.infoBlue,
              borderRadius: tokens.radius.sm,
              fontSize: tokens.typography.caption.size,
              padding: '1px 7px',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            📄 笔记
          </button>
        )}
        {opts?.overdue && invoke && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              void deferToToday(r.task_id);
            }}
            disabled={deferring === r.task_id}
            title="顺延到今天（经 WritePath TaskRescheduled）"
            aria-label={`顺延任务 ${r.title} 到今天`}
            data-testid={`defer-today-${r.task_id}`}
            style={{
              border: '1px solid rgba(229,72,77,0.45)',
              background: 'rgba(229,72,77,0.12)',
              color: tokens.color.danger,
              borderRadius: tokens.radius.sm,
              fontSize: tokens.typography.caption.size,
              padding: '1px 7px',
              cursor: deferring === r.task_id ? 'wait' : 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {deferring === r.task_id ? '…' : '↷ 今天'}
          </button>
        )}
        <span style={{ color: tokens.color.textSecondary, fontSize: tokens.typography.caption.size }}>
          {expanded === r.task_id ? '收起 ▲' : '依赖 ▼'}
        </span>
      </div>
      {expanded === r.task_id && invoke && (
        <DepEditor
          invoke={invoke}
          taskId={r.task_id}
          candidates={rows.map((x) => ({ task_id: x.task_id, title: x.title }))}
          onDone={() => void refresh()}
        />
      )}
    </div>
  );

  return (
    <div style={{ marginTop: tokens.spacing.lg }}>
      <h2 style={{ fontSize: tokens.typography.title.size, margin: `0 0 ${tokens.spacing.sm}px` }}>
        任务
      </h2>
      {!invoke ? (
        <p style={{ color: tokens.color.textSecondary }}>
          browser-mock 模式——任务命令仅 tauri 模式可用
        </p>
      ) : loaded && rows.length === 0 && upcoming.length === 0 ? (
        /* C-03 DoD 3: 全空态=单张引导卡（无重复空文案——加载中态独立短行） */
        <div
          data-testid="today-empty-guide"
          style={{
            marginTop: tokens.spacing.md,
            padding: tokens.spacing.lg,
            border: '1px dashed rgba(138,184,255,0.35)',
            borderRadius: tokens.radius.md,
            textAlign: 'center',
            color: tokens.color.textSecondary,
          }}
        >
          <p style={{ margin: '0 0 10px', fontSize: tokens.typography.body.size }}>
            🌱 今日与后续 7 天均无任务
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('aurora:new-task'))}
              style={{
                border: '1px solid rgba(138,184,255,0.45)',
                background: 'rgba(88,166,255,0.14)',
                color: tokens.color.infoBlue,
                borderRadius: tokens.radius.sm,
                padding: '5px 14px',
                cursor: 'pointer',
                fontSize: tokens.typography.body.size,
              }}
            >
              ＋ 新建任务
            </button>
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('aurora:goto-notes'))}
              style={{
                border: '1px solid rgba(255,255,255,0.15)',
                background: 'transparent',
                color: tokens.color.textSecondary,
                borderRadius: tokens.radius.sm,
                padding: '5px 14px',
                cursor: 'pointer',
                fontSize: tokens.typography.body.size,
              }}
            >
              📄 从笔记提取任务
            </button>
          </div>
        </div>
      ) : !loaded ? (
        <p style={{ color: tokens.color.textSecondary }}>任务加载中…</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: tokens.spacing.xs }}>
          {overdue.length > 0 && (
            <div aria-labelledby="sec-overdue-head">
              <SectionHead
                label="逾期"
                count={overdue.length}
                tone={tokens.color.danger}
                id="sec-overdue"
                red
              />
            </div>
          )}
          {overdue.map((r) => renderRow(r, { overdue: true }))}
          {todayRows.length > 0 && (
            <div aria-labelledby="sec-today-head">
              <SectionHead label="今天" count={todayRows.length} tone={tokens.color.primaryBright} id="sec-today" />
            </div>
          )}
          {todayRows.map((r) => renderRow(r))}
          {upcoming.length > 0 && (
            <div aria-labelledby="sec-upcoming-head">
              <SectionHead
                label="后续"
                count={upcoming.length}
                tone={tokens.color.textSecondary}
                id="sec-upcoming"
                subtitle="7 天窗口"
                right={
                  <button
                    aria-expanded={upOpen}
                    aria-controls="sec-upcoming-body"
                    onClick={() => setUpOpen(!upOpen)}
                    title={upOpen ? '折叠后续任务' : '展开后续任务'}
                    data-testid="upcoming-fold"
                    style={{
                      border: '1px solid rgba(255,255,255,0.12)',
                      background: 'transparent',
                      color: tokens.color.textSecondary,
                      borderRadius: tokens.radius.sm,
                      padding: '1px 9px',
                      cursor: 'pointer',
                      fontSize: tokens.typography.caption.size,
                    }}
                  >
                    {upOpen ? '▲ 折叠' : `▼ 展开（${upcoming.length}）`}
                  </button>
                }
              />
            </div>
          )}
          {upOpen && (
          <div id="sec-upcoming-body">
          {upcoming.map((r) => (
            <div key={r.task_id}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: tokens.spacing.sm,
                  background: tokens.color.bgSurface,
                  border: '1px solid rgba(255,255,255,0.05)',
                  borderRadius: tokens.radius.md,
                  padding: `${tokens.spacing.xs + 2}px ${tokens.spacing.sm}px`,
                  opacity: 0.75,
                }}
              >
                <span
                  style={{
                    fontSize: tokens.typography.caption.size,
                    padding: '1px 8px',
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.07)',
                    color: tokens.color.textSecondary,
                    whiteSpace: 'nowrap',
                  }}
                  title="后续任务（未来 7 天窗口）"
                >
                  {r.due_date != null ? new Date(r.due_date).toLocaleDateString() : r.status}
                </span>
                <span style={{ fontSize: tokens.typography.body.size, flex: 1 }}>{r.title}</span>
              </div>
            </div>
          ))}
          </div>
          )}
        </div>
      )}
    </div>
  );
}

function Sidebar(props: {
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
        borderRight: '1px solid rgba(255,255,255,0.08)',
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
          background: tokens.color.primary,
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
          color: tokens.color.textSecondary,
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
          color: tokens.color.textSecondary,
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
              color: view === v ? tokens.color.primaryBright : tokens.color.textSecondary,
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
          color: tokens.color.textSecondary,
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
            border: '1px dashed rgba(255,255,255,0.2)',
            borderRadius: tokens.radius.md,
            display: 'flex',
            flexDirection: 'column',
            gap: tokens.spacing.sm,
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 600, color: tokens.color.textPrimary }}>
            欢迎使用 Aurora
          </div>
          <div style={{ fontSize: tokens.typography.caption.size, color: tokens.color.textSecondary }}>
            端到端加密的个人笔记库——新建第一篇笔记，或导入既有 Markdown/ENEX 库。
          </div>
          <div style={{ display: 'flex', gap: tokens.spacing.sm }}>
            <button
              onClick={onCreate}
              style={{
                flex: 1,
                background: tokens.color.primary,
                border: 'none',
                borderRadius: tokens.radius.sm,
                color: tokens.color.textPrimary,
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
                border: '1px solid rgba(255,255,255,0.2)',
                borderRadius: tokens.radius.sm,
                color: tokens.color.textPrimary,
                cursor: 'pointer',
                padding: '6px 0',
                fontSize: 13,
              }}
            >
              导入库
            </button>
          </div>
          <div style={{ fontSize: tokens.typography.caption.size, color: tokens.color.textDisabled }}>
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
function BookmarkSection(props: {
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
    <section aria-label="书签" style={{ marginTop: tokens.spacing.sm, paddingTop: tokens.spacing.sm, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
      <div style={{ fontSize: tokens.typography.caption.size, color: tokens.color.textSecondary, padding: `0 ${tokens.spacing.sm}px ${tokens.spacing.xs}px` }}>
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
                color: v.stale ? tokens.color.textDisabled : tokens.color.textPrimary,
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
        <div style={{ fontSize: tokens.typography.caption.size, color: tokens.color.textDisabled, padding: `0 ${tokens.spacing.sm}px` }}>
          暂无书签——选中笔记 ⋮ 或保存搜索创建
        </div>
      )}
    </section>
  );
}

const bmBtn = (tokens: typeof import('../design/tokens').default) => ({
  background: 'transparent',
  border: 'none',
  color: tokens.color.textSecondary,
  cursor: 'pointer',
  padding: '0 4px',
  fontSize: tokens.typography.caption.size,
  minHeight: 26,
  minWidth: 22,
} as const);

/** DK-02 S2 树形侧栏：目录树展示 + 新建文件夹 + 重命名 + 移动（prompt 交互，批量/拖拽后续迭代）。 */
function TreeSection(props: {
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
    color: active ? tokens.color.primaryBright : tokens.color.textPrimary,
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
                  color: tokens.color.textSecondary,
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
                  outline: isOver ? `2px dashed ${tokens.color.focus}` : undefined,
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
                  background: 'transparent', border: 'none', color: tokens.color.textSecondary,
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
                  color: tokens.color.textSecondary,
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
                style={{ padding: '0 6px', color: tokens.color.textSecondary, cursor: 'pointer' }}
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
                style={{ padding: '0 6px', color: tokens.color.textSecondary, cursor: 'pointer' }}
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
                  color: tokens.color.textSecondary,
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
            color: tokens.color.textSecondary,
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
            color: tokens.color.textSecondary,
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
        <p style={{ color: tokens.color.textSecondary, fontSize: tokens.typography.caption.size, padding: tokens.spacing.sm }}>
          目录树加载失败：{err}
        </p>
      )}
      {tree.length === 0 && !err && (
        <p
          style={{
            color: tokens.color.textSecondary,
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
                  color: tokens.color.textSecondary,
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
                    color: n.note_id === selectedId ? tokens.color.primaryBright : undefined,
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

/** 单个附件项：加载 `attachment://{id}` → 图片内联 / 文件卡 */
function AttachmentItem(props: { invoke: InvokeFn | null; id: string; label: string; isImage: boolean }) {
  const { invoke, id, label, isImage } = props;
  const [data, setData] = useState<ReadAttachment | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A-02: 内置预览器 overlay 态（图片/文本/PDF/Office 四类分派）
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    if (!invoke) {
      // browser-mock 模式（无 Tauri 宿主）：无内核可读，保持提示态
      setError('mock 模式无附件内核');
      return () => {
        cancelled = true;
      };
    }
    // C-11 修: Tauri v2 命令参数绑定=JS camelCase（attachmentId↔rust
    // attachment_id）;原 snake_case 传参在 tauri 模式恒 invalid args——
    // 「附件不可读」列表根因（mock 模式恒错态掩蔽——PW 不可达面）
    invoke('cmd_read_attachment', { attachmentId: id })
      .then((r) => {
        if (!cancelled) setData(r as ReadAttachment);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [invoke, id]);

  if (error) {
    return (
      <div
        style={{
          padding: tokens.spacing.sm,
          borderRadius: tokens.radius?.md ?? 6,
          border: `1px solid ${tokens.color.bgElevated}`,
          color: tokens.color.textSecondary,
          fontSize: tokens.typography.caption.size,
        }}
      >
        附件不可读: {label}（{error}）
      </div>
    );
  }
  if (!data) {
    return (
      <div style={{ color: tokens.color.textSecondary, fontSize: tokens.typography.caption.size }}>
        加载附件… {label}
      </div>
    );
  }
  const src = `data:${data.mime};base64,${data.data_base64}`;
  const previewOverlay = previewing && data ? (
    <AttachmentPreviewOverlay
      invoke={invoke}
      id={id}
      label={label}
      mime={data.mime}
      size={data.size}
      onClose={() => setPreviewing(false)}
    />
  ) : null;
  if (isImage && data.mime.startsWith('image/')) {
    return (
      <figure style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: tokens.spacing.xs }}>
        <img
          src={src}
          alt={label}
          style={{ maxWidth: '100%', borderRadius: tokens.radius?.md ?? 6, border: `1px solid ${tokens.color.bgElevated}` }}
        />
        <figcaption style={{ color: tokens.color.textSecondary, fontSize: tokens.typography.caption.size, display: 'flex', gap: tokens.spacing.xs, alignItems: 'center' }}>
          {data.file_name} · {formatBytes(data.size)}
          <button
            type="button"
            onClick={() => setPreviewing(true)}
            aria-label={`预览附件 ${data.file_name}（缩放/旋转/原图）`}
            style={{ fontSize: 11, padding: '1px 8px', borderRadius: 999, border: '1px solid rgba(88,166,255,0.4)', background: 'rgba(88,166,255,0.12)', color: tokens.color.primaryBright, cursor: 'pointer' }}
          >
            🔍 预览
          </button>
        </figcaption>
        {previewOverlay}
      </figure>
    );
  }
  return (
    <span style={{ display: 'inline-flex', gap: tokens.spacing.xs, alignItems: 'center' }}>
      <a
        href={src}
        download={data.file_name}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: tokens.spacing.xs,
          padding: `${tokens.spacing.xs}px ${tokens.spacing.sm}px`,
          borderRadius: tokens.radius?.md ?? 6,
          border: `1px solid ${tokens.color.bgElevated}`,
          color: tokens.color.focus ?? tokens.color.textPrimary,
          textDecoration: 'none',
          fontSize: tokens.typography.caption.size,
        }}
      >
        📎 {data.file_name} · {formatBytes(data.size)}
      </a>
      <button
        type="button"
        onClick={() => setPreviewing(true)}
        aria-label={`预览附件 ${data.file_name}`}
        style={{ fontSize: 11, padding: '1px 8px', borderRadius: 999, border: '1px solid rgba(88,166,255,0.4)', background: 'rgba(88,166,255,0.12)', color: tokens.color.primaryBright, cursor: 'pointer' }}
      >
        🔍 预览
      </button>
      {previewOverlay}
    </span>
  );
}

/** A-02: 预览器 overlay 桥（tauri invoke → ReadAttachmentFn;Office 导出+系统打开挂真实命令）。 */
function AttachmentPreviewOverlay(props: {
  invoke: InvokeFn | null;
  id: string;
  label: string;
  mime: string;
  size: number;
  onClose: () => void;
}) {
  const { invoke, id, label, mime, size, onClose } = props;
  const readAttachment = useCallback(
    async (attachmentId: string, range?: { start: number; len: number }) => {
      if (!invoke) throw new Error('mock 模式无附件内核');
      return (await invoke('cmd_read_attachment', {
        attachmentId,
        range: range ?? null,
      })) as PreviewAttachmentDto;
    },
    [invoke],
  );
  const handleOpenSystem = useCallback(
    (fileName: string) => {
      if (!invoke) return;
      void invoke('cmd_open_attachment', { attachmentId: id })
        .then(() => undefined)
        .catch((e: unknown) => {
          void dialog.notify({ title: '提示', message: `系统打开失败（${fileName}）: ${e instanceof Error ? e.message : String(e)}` });
        });
    },
    [id, invoke],
  );
  const handleExportOffice = useCallback(
    async (ext: 'docx' | 'xlsx') => {
      if (!invoke) return;
      const dir = await dialog.input({ title: '导出附件', label: `导出目录（${ext.toUpperCase()} 附件原件另存）`, initial: '~/Downloads/aurora-export' });
      if (!dir) return;
      void invoke('cmd_export_attachment', { attachmentId: id, destDir: dir })
        .then((p2) => { void dialog.notify({ title: '已导出', message: `已导出: ${p2}` }); })
        .catch((e: unknown) => {
          void dialog.notify({ title: '提示', message: `导出失败: ${e instanceof Error ? e.message : String(e)}` });
        });
    },
    [id, invoke],
  );
  return (
    <AttachmentPreview
      attachmentId={id}
      fileName={label}
      mime={mime}
      size={size}
      readAttachment={readAttachment}
      onOpenWithSystem={invoke ? handleOpenSystem : undefined}
      onExportOffice={invoke ? handleExportOffice : undefined}
      onClose={onClose}
    />
  );
}

/** 附件区：正文 attachment:// 引用的解析展示（无引用时不渲染） */
function AttachmentStrip(props: { invoke: InvokeFn | null; content: string }) {
  const { invoke, content } = props;
  const refs = useMemo(() => extractAttachmentRefs(content), [content]);
  if (refs.length === 0) return null;
  return (
    <div style={{ marginTop: tokens.spacing.md, display: 'flex', flexDirection: 'column', gap: tokens.spacing.sm }}>
      {refs.map((r) => (
        <AttachmentItem key={r.id} invoke={invoke} id={r.id} label={r.label} isImage={r.isImage} />
      ))}
    </div>
  );
}

/** R3-3：页面面包屑——层级路径（全部笔记 / 目录A / 子目录B / 标题），
 *  每级可点击跳目录；树数据 cmd_list_tree 轻量缓存（挂载一次+静默降级）。 */
function Breadcrumb({
  invoke,
  noteId,
  onSelectFolder,
}: {
  invoke: InvokeFn | null;
  noteId: string;
  onSelectFolder: (id: string) => void;
}): React.ReactElement | null {
  const [tree, setTree] = useState<TreeNodeFlat[] | null>(null);
  useEffect(() => {
    let alive = true;
    if (!invoke) return;
    invoke('cmd_list_tree')
      .then((rows) => {
        if (alive) setTree(rows as TreeNodeFlat[]);
      })
      .catch(() => {}); // 树面降级——面包屑不渲染
    return () => {
      alive = false;
    };
  }, [invoke]);

  if (!tree || tree.length === 0) return null;
  const byId = new Map(tree.map((n) => [n.note_id, n]));
  // 回溯 folder 链（防环：seen 集合+上限 32）
  const chain: TreeNodeFlat[] = [];
  let cur = byId.get(noteId);
  let hops = 0;
  while (cur && cur.parent_id && hops < 32) {
    if (chain.some((c) => c.note_id === cur?.parent_id)) break; // 环兜底
    const parent = byId.get(cur.parent_id);
    if (!parent) break;
    chain.unshift(parent);
    cur = parent;
    hops += 1;
  }
  if (chain.length === 0) return null; // 根级笔记不套壳
  const crumbs = [{ note_id: '', title: '全部笔记', kind: 'Folder' as const }, ...chain];
  return (
    <nav
      data-testid="breadcrumb"
      aria-label="层级路径"
      style={{ fontSize: tokens.typography.caption.size, marginBottom: tokens.spacing.xs }}
    >
      {crumbs.map((c, i) => (
        <span key={c.note_id + i}>
          <span
            role="link"
            tabIndex={0}
            onClick={() => c.note_id && onSelectFolder(c.note_id)}
            onKeyDown={(e) => e.key === 'Enter' && c.note_id && onSelectFolder(c.note_id)}
            style={{
              color: tokens.color.textSecondary,
              cursor: c.note_id ? 'pointer' : 'default',
              textDecoration: c.note_id ? 'underline dotted' : 'none',
            }}
            title={c.note_id ? `跳转目录：${c.title}` : undefined}
          >
            {c.title}
          </span>
          <span style={{ color: tokens.color.textSecondary, margin: '0 6px', opacity: 0.5 }}>/</span>
        </span>
      ))}
      <span style={{ color: tokens.color.primaryBright }}>{byId.get(noteId)?.title ?? ''}</span>
    </nav>
  );
}

function EditorPane(props: {
  note: NoteContent | null;
  loading: boolean;
  invoke: InvokeFn | null;
  /** DK-UI-S2：反链点击跳转（3.1 起由右侧常驻面板承接——本组件内已无
      直接消费方，prop 保留向后兼容防调用点漂移；TS 前缀下划线规避 6133）。 */
  onSelect?: (id: string) => void;
  /** R4-2 v2.1：专注模式（DesktopShell 持有——联动收起侧栏） */
  focusMode: boolean;
  setFocusMode: (v: boolean) => void;
  /** R3-3：面包屑目录点击跳转（TreeSection onSelect Folder 链路）。 */
  onSelectFolder: (id: string) => void;
  /** S3 持久化面（useDataBridge 三方法，主组件桥接） */
  persist: {
    loadSnapshot: (noteId: string) => Promise<string | null>;
    saveSnapshot: (noteId: string, b64: string) => Promise<void>;
    saveContent: (noteId: string, content: string) => Promise<void>;
  };
}) {
  const {
    note,
    loading,
    invoke,
    persist,
    onSelect: _onSelect,
    onSelectFolder,
    focusMode,
    setFocusMode,
  } = props;
  /* DK-编辑器补全：[[ 触发标题候选（进编辑面后拉一次+切笔记刷新；候选
     容忍陈旧——新建标题在下次进入编辑面时入池，诚实边界） */
  /* R4-2 v2.1：专注模式 state 上提到 DesktopShell（侧栏联动收起）——
     本组件消费 props 版；块级 zoom-in 后续专项（块渲染面重构侦察后裁切）。 */
  const [wikiTitles, setWikiTitles] = useState<string[]>([]);
  useEffect(() => {
    if (!focusMode) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setFocusMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusMode]);
  useEffect(() => {
    let alive = true;
    if (!invoke) return;
    invoke('cmd_wiki_link_titles')
      .then((rows) => {
        if (alive) setWikiTitles((rows as string[]) ?? []);
      })
      .catch(() => {
        /* 候选拉取失败非阻断——补全空态由浮层承担 */
      });
    return () => {
      alive = false;
    };
  }, [invoke, note?.note_id]);
  if (loading) {
    return (
      <main style={{ flex: 1, padding: tokens.spacing.lg, color: tokens.color.textSecondary }}>
        加载中…
      </main>
    );
  }
  if (!note) {
    return (
      <main
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: tokens.spacing.md,
          color: tokens.color.textSecondary,
        }}
      >
        <span style={{ fontSize: 40 }}>🌙</span>
        <p style={{ margin: 0, fontSize: tokens.typography.heading.size, color: tokens.color.textPrimary }}>
          选择左侧笔记开始
        </p>
        <p style={{ margin: 0, fontSize: tokens.typography.body.size }}>
          或按 Mod+K 唤起命令面板 · 搜索 / 新建 / 今日视图
        </p>
      </main>
    );
  }
  return (
    <main
      style={{
        flex: 1,
        padding: focusMode
          ? `${tokens.spacing.lg}px ${tokens.spacing.xl}px`
          : `${tokens.spacing.lg}px ${tokens.spacing.xl}px`,
        overflowY: 'auto',
        minWidth: 0,
        maxWidth: focusMode ? 760 : undefined,
        margin: focusMode ? '0 auto' : undefined,
        background: focusMode ? tokens.color.bgBase : undefined,
      }}
    >
      {focusMode && (
        <button
          onClick={() => setFocusMode(false)}
          style={{
            fontSize: 12,
            padding: '3px 10px',
            borderRadius: 999,
            border: '1px solid rgba(255,255,255,0.14)',
            background: 'transparent',
            color: tokens.color.textSecondary,
            cursor: 'pointer',
            marginBottom: tokens.spacing.xs,
          }}
          title="退出专注（Esc）"
        >
          ⛶ 专注中 — 退出
        </button>
      )}
      {!focusMode && <Breadcrumb invoke={invoke} noteId={note.note_id} onSelectFolder={onSelectFolder} />}
      {!focusMode && (
        <CoverHeader
          noteId={note.note_id}
          /* C-04: 自定义封面附件通道——cmd_attach_cover 命令未落地（bravo-
             request-attach-cover 已提）;落地前 onCustomCover=undefined=
             CoverHeader 禁用态+title 披露（禁静默占位——不造假数据调用）。
             命令批复后此处一行接入 invoke。 */
          onCustomCover={undefined}
        />
      )}
      <h1
        style={{
          margin: `0 0 ${tokens.spacing.sm}px`,
          fontSize: tokens.typography.title.size,
          lineHeight: tokens.typography.title.lineHeight,
          color: tokens.color.textPrimary,
        }}
      >
        {note.title || '未命名'}
      </h1>
      <p
        style={{
          margin: `0 0 ${tokens.spacing.lg}px`,
          fontSize: tokens.typography.caption.size,
          color: tokens.color.textSecondary,
        }}
      >
        更新于 {note.updated_at} · DK-05 S3 · 编辑态（快照恢复 / 防抖双写落库）
        {!focusMode && (
          <button
            onClick={() => setFocusMode(true)}
            style={{
              marginLeft: tokens.spacing.sm,
              fontSize: 11,
              padding: '1px 8px',
              borderRadius: 999,
              border: '1px solid rgba(255,255,255,0.12)',
              background: 'transparent',
              color: tokens.color.textSecondary,
              cursor: 'pointer',
            }}
            title="专注模式：正文窄化居中，弱化周边信息"
          >
            ⛶ 专注
          </button>
        )}
      </p>
      {/* DK-2.5 标签行：只读 chips + 「+」编辑（prompt 逗号分隔——
          cmd_set_note_tags 全量覆盖语义；失败静默降级不阻断编辑） */}
      <TagsRow note={note} invoke={invoke} />
      <div style={{ height: tokens.spacing.sm }} />
      {/* DK-05 S3: 可编辑态挂载（快照主链路恢复 + 块操作工具条 +
          onSave 防抖双写：cmd_save_note_snapshot 快照 / cmd_update_note content） */}
      <EditAuroraEditor
        noteId={note.note_id}
        content={note.content}
        persist={persist}
        wikiTitles={wikiTitles}
        invoke={invoke}
        onOpenNote={(id) => _onSelect?.(id)}
      />
      {/* DK-09 渲染接线：attachment:// 引用解析（图片内联 / 文件卡） */}
      <AttachmentStrip invoke={invoke} content={note.content} />
      {/* DK-3.1：信息面板提为右侧常驻 aside（DesktopShell notes 分支）——
          内嵌原位移除，避免双拉取；反链/图谱/待办三 tab 常驻可关 */}
      {/* DK-UI-S2 导出确认门 + 单篇入口（aab8997 v1 欠账：明文出库确认门归 UI 层） */}
      <ExportMarkdownGate invoke={invoke} note={note} />
      {/* DK-2.8 v1：分享码面（发布确认门→剪贴板；导入走 palette 入口） */}
      <ShareRow note={note} invoke={invoke} />
      {/* G3：建卡行——整笔记一张 FSRS 卡入队（幂等，card:note:{id}） */}
      <FlashcardRow note={note} invoke={invoke} />
    </main>
  );
}


/** G3：建卡行——一键把当前笔记注册进 FSRS 复习队列（幂等重排）。 */
function FlashcardRow({ note, invoke }: { note: NoteContent; invoke: InvokeFn | null }): React.ReactElement {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const add = useCallback(async () => {
    if (!invoke || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = (await invoke('cmd_add_review_card', { noteId: note.note_id })) as {
        due_at: string;
      };
      setMsg(`📇 已入复习队列 · 首次到期 ${new Date(r.due_at).toLocaleDateString()}`);
      window.dispatchEvent(new CustomEvent('aurora:review-dirty')); // R17-α2
    } catch {
      setMsg(null); // 建卡失败静默（非关键路径）
    }
    setBusy(false);
  }, [invoke, note.note_id, busy]);
  /* R11/切片二：按块建卡——1-3 级 heading 各一张（cmd_add_review_cards_from_blocks） */
  const addFromBlocks = useCallback(async () => {
    if (!invoke || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = (await invoke('cmd_add_review_cards_from_blocks', { noteId: note.note_id })) as {
        created: number;
        added: number;
        removed: number;
      };
      setMsg(
        r.created === 0
          ? '🧩 未发现可卡化的 1-3 级标题'
          : `🧩 已同步 ${r.created} 张块卡（新增 ${r.added} · 清理失效 ${r.removed}）`,
      );
      if (r.added > 0) {
        window.dispatchEvent(new CustomEvent('aurora:review-dirty')); // R17-α2
      }
    } catch {
      setMsg(null);
    }
    setBusy(false);
  }, [invoke, note.note_id, busy]);
  return (
    <div style={{ margin: `${tokens.spacing.sm}px 0 0`, display: 'flex', alignItems: 'center', gap: tokens.spacing.sm }}>
      <button
        onClick={() => void add()}
        disabled={busy}
        style={{
          background: 'rgba(163,113,247,0.16)',
          border: '1px solid rgba(163,113,247,0.4)',
          borderRadius: tokens.radius.sm,
          color: HOTKEY_VIOLET,
          padding: '4px 12px',
          cursor: busy ? 'wait' : 'pointer',
          fontSize: 13,
        }}
        title="注册为 FSRS 闪卡（笔记级 v1）"
      >
        {busy ? '…' : '📇 建复习卡'}
      </button>
      <button
        onClick={() => void addFromBlocks()}
        disabled={busy}
        style={{
          background: 'rgba(163,113,247,0.10)',
          border: '1px solid rgba(163,113,247,0.3)',
          borderRadius: tokens.radius.sm,
          color: HOTKEY_VIOLET,
          padding: '4px 12px',
          cursor: busy ? 'wait' : 'pointer',
          fontSize: 13,
        }}
        title="按 1-3 级标题逐块生成复习卡（块级 Distill v1）"
      >
        {busy ? '…' : '🧩 按块建卡'}
      </button>
      {msg && <span style={{ color: HOTKEY_VIOLET, fontSize: 12 }}>{msg}</span>}
    </div>
  );
}

/** DK-2.5 标签行：当前笔记 tags 只读 chips + 「+」编辑（prompt 逗号
 * 分隔全量覆盖——cmd_set_note_tags；失败静默不阻断编辑主链）。
 * v1 边界：无自动补全/无颜色区分/重命名合并延后。 */
function TagsRow(props: { note: NoteContent; invoke: InvokeFn | null }): React.ReactElement {
  const { note, invoke } = props;
  const tags = note.tags ?? [];
  const chip = (t: string): React.ReactElement => (
    <span
      key={t}
      style={{
        fontSize: 11,
        padding: '2px 8px',
        borderRadius: tokens.radius.sm,
        border: '1px solid rgba(255,255,255,0.12)',
        background: tokens.color.bgSurface,
        color: tokens.color.textSecondary,
      }}
    >
      #{t}
    </span>
  );
  const edit = (): void => {
    if (!invoke) return;
    void dialog.input({ title: '编辑标签', label: '标签（逗号分隔，清空=移除全部）', initial: tags.join(', ') }).then((raw) => {
    if (raw === null) return; // 取消不动
    const next = raw
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter(Boolean);
    invoke('cmd_set_note_tags', { noteId: note.note_id, tags: next }).catch(() => {
      /* 失败静默——标签非关键路径，编辑主链不阻断 */
    });
    });
  };
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: tokens.spacing.xs }}>
      {tags.length > 0 ? tags.map(chip) : (
        <span style={{ fontSize: 11, color: tokens.color.textDisabled }}>无标签</span>
      )}
      <button
        aria-label="编辑标签"
        title="编辑标签"
        onClick={edit}
        style={{
          border: '1px dashed rgba(255,255,255,0.2)',
          background: 'transparent',
          color: tokens.color.textSecondary,
          borderRadius: tokens.radius.sm,
          fontSize: 11,
          padding: '1px 7px',
          cursor: 'pointer',
        }}
      >
        +
      </button>
    </div>
  );
}

/** DK-2.8 v1 分享行：发布确认门（明文出库——ExportMarkdownGate 先例同款
 * 语义）→ cmd_create_share → 剪贴板复制；分享码即明文（b64 非加密）——
 * 接收端为副本，改动不回传（分享即断链）；导入走 palette「从分享码导入」。
 * DK-2.8v2 增「直传」：iroh 推送到配对设备（门禁+对端在线要求在 cmd 层）。
 * DK-水印（用户拍板 2026-10-20）：勾选式嵌入溯源标记（默认关——sid 随机
 * 会话 ID 非身份，本机留档可自查；语义边界见 TraceMark）。 */
function ShareRow(props: { note: NoteContent; invoke: InvokeFn | null }): React.ReactElement {
  const { note, invoke } = props;
  const [msg, setMsg] = useState<string | null>(null);
  // 水印勾选（默认关——显式开启才嵌入溯源标记）
  const [wm, setWm] = useState(false);
  const share = (): void => {
    if (!invoke) return;
    void dialog.ask({
      title: '生成分享码',
      message: wm
        ? '将生成带溯源水印的明文分享码并复制——嵌入随机会话 ID（非身份，本机留档可自查）。继续？'
        : '将生成本笔记的明文分享码（b64 非加密）并复制到剪贴板——接收端获得完整副本。继续？',
    }).then((ok) => {
    if (!ok) return;
    invoke('cmd_create_share', { noteId: note.note_id, watermark: wm })
      .then((code) => {
        navigator.clipboard
          ?.writeText(String(code))
          .catch(() => {});
        setMsg(
          wm
            ? `带水印分享码已复制（${String(code).length} 字符）——留档见本机`
            : `分享码已复制（${String(code).length} 字符）——粘贴给接收方导入`,
        );
      })
      .catch((e) => setMsg(`发布失败：${String(e)}`));
    });
  };
  const sendDirect = (): void => {
    if (!invoke) return;
    void dialog.ask({
      title: '直传配对设备',
      message: '将本笔记直传给配对设备（iroh 需对端在线）——对端收到的是独立只读副本（改动不回传）。继续？',
    }).then((ok) => {
    if (!ok) return;
    invoke('cmd_share_send', { noteId: note.note_id })
      .then((r) => {
        const sent = (r as { sent?: number }).sent ?? 0;
        setMsg(`直传完成（${sent} 字节）——对端已收妥，其收件箱可见`);
      })
      .catch((e) => setMsg(`直传失败：${String(e)}`));
    });
  };
  const btn = {
    border: '1px solid rgba(255,255,255,0.12)',
    background: 'transparent',
    color: tokens.color.textSecondary,
    borderRadius: tokens.radius.sm,
    fontSize: 12,
    padding: '4px 12px',
    cursor: 'pointer',
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: tokens.spacing.sm, marginTop: tokens.spacing.sm }}>
      {/* DK-水印：默认关——显式勾选才嵌入溯源标记（语义边界见 TraceMark） */}
      <label title="嵌入随机会话 ID（非身份）+本机留档——接收副本间可证同源；默认关闭" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: tokens.color.textSecondary, cursor: 'pointer' }}>
        <input type="checkbox" checked={wm} onChange={(e) => setWm(e.target.checked)} />
        溯源水印
      </label>
      <button onClick={share} style={btn}>
        分享（生成分享码）
      </button>
      <button onClick={sendDirect} style={btn}>
        直传给配对设备
      </button>
      {msg && (
        <span style={{ fontSize: 11, color: tokens.color.textSecondary }} aria-live="polite">
          {msg}
        </span>
      )}
    </div>
  );
}

/* ── R16/R17：大纲面板（InfoPanelTabs 第 5 tab）─────────────────
 * heading 导航：数据源 **view 直连**（R17 实时化——R16 曾用 currentContent
 * 行级解析，随 debounce 保存滞后 ≈1s）。链路：EditAuroraEditor 在文档
 * 变更/创建/收到 outline-request 时派「aurora:outline-sync」（headings
 * 数组）→ 本面板监听 setState（重渲染局限在面板，不惊动 DesktopShell
 * 巨石树）。点击跳转仍派「aurora:outline-jump」（index 序号匹配——
 * 文本匹配会撞同名 heading）；index 语义与 collectOutline 遍历序一致。 */
interface OutlineEntry {
  level: number;
  text: string;
  index: number;
}
/** R17：PM doc → headings 快照（遍历序=跳转 index 语义，单一事实源）。 */
function collectOutline(doc: import('prosemirror-model').Node): OutlineEntry[] {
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
function OutlinePanel(): React.ReactElement {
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
      <p style={{ margin: '12px 0 0', fontSize: tokens.typography.caption.size, color: tokens.color.textSecondary }}>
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
            color: it.level <= 2 ? tokens.color.textPrimary : tokens.color.textSecondary,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
          title={it.text}
          onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.06)')}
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
                color: tokens.color.textSecondary,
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

/** DK-UI-S2+图谱原型+DK-3.1：信息面板 Tab 容器（反链 | 图谱 | 待办）。
 * 状态提升到此——BacklinksPanel/GraphPanel/TodoView 各自无 Tab 感知。
 * 3.1 常驻化：EditorPane 内嵌原位与右侧常驻 aside 共用本组件。
 */
function InfoPanelTabs(props: {
  invoke: InvokeFn | null;
  noteId: string;
  onSelect: (id: string) => void;
  /** DK-2.6：历史 tab 对比基准（当前编辑内容）。 */
  currentContent?: string;
}): React.ReactElement {
  const { invoke, noteId, onSelect, currentContent = '' } = props;
  const [tab, setTab] = useState<'backlinks' | 'graph' | 'todos' | 'history' | 'outline' | 'stats'>('backlinks');
  const tabBtn = (
    key: 'backlinks' | 'graph' | 'todos' | 'history' | 'outline' | 'stats',
    label: string,
  ): React.ReactElement => (
    <button
      style={{
        padding: '4px 12px',
        fontSize: 12,
        borderRadius: tokens.radius.sm,
        border: `1px solid ${tab === key ? tokens.color.primaryBright : 'rgba(255,255,255,0.12)'}`,
        background: tab === key ? tokens.color.primary : 'transparent',
        color: tab === key ? '#fff' : tokens.color.textSecondary,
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
      </div>
      {tab === 'backlinks' ? (
        <BacklinksPanel noteId={noteId} invoke={invoke} onSelect={onSelect} />
      ) : tab === 'graph' ? (
        <Suspense fallback={<div style={{ padding: 24, color: FALLBACK_GRAY }}>视图加载中…</div>}><GraphPanel invoke={invoke} onSelect={onSelect} /></Suspense>
      ) : tab === 'todos' ? (
        <Suspense fallback={<div style={{ padding: 24, color: FALLBACK_GRAY }}>视图加载中…</div>}><TodoView invoke={invoke} onOpenNote={onSelect} compact /></Suspense>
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
function BacklinksPanel(props: {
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
        border: '1px solid rgba(255,255,255,0.08)',
        borderRadius: tokens.radius.lg,
        background: tokens.color.bgSurface,
        padding: tokens.spacing.md,
      }}
      aria-label="反向链接面板"
    >
      <p style={{ margin: `0 0 ${tokens.spacing.sm}px`, fontSize: tokens.typography.caption.size, color: tokens.color.textSecondary }}>
        反向链接 · {items === null ? '…' : items.length}{failed ? ' · 加载失败（已降级）' : ''}
      </p>
      {items === null ? (
        <p style={{ margin: 0, fontSize: tokens.typography.body.size, color: tokens.color.textSecondary }}>加载中…</p>
      ) : items.length === 0 ? (
        <p style={{ margin: 0, fontSize: tokens.typography.body.size, color: tokens.color.textSecondary }}>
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
                  color: tokens.color.primaryBright,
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
type ExportFormat = 'md' | 'html' | 'pdf' | 'docx';
const EXPORT_LABEL: Record<ExportFormat, string> = {
  md: '明文 Markdown（不含附件）',
  html: '明文 HTML（不含附件；MD 有限转换，[[ 透传）',
  pdf: 'PDF（经系统打印对话框——路径由对话框选择）',
  docx: 'DOCX（OOXML 纯 Rust 转换;标题/列表/任务/表格/代码/引用——链接降级文本）',
};
function ExportMarkdownGate(props: {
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
              color: tokens.color.textSecondary,
              border: '1px solid rgba(255,255,255,0.12)',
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
        <p style={{ margin: `${tokens.spacing.xs}px 0 0`, fontSize: tokens.typography.caption.size, color: tokens.color.textSecondary }}>
          {result}
        </p>
      )}
      {open && (
        <div
          role="dialog"
          aria-label="导出确认"
          style={{
            marginTop: tokens.spacing.sm,
            border: '1px solid rgba(255,255,255,0.14)',
            borderRadius: tokens.radius.lg,
            background: tokens.color.bgElevated,
            padding: tokens.spacing.md,
            display: 'flex',
            flexDirection: 'column',
            gap: tokens.spacing.sm,
          }}
        >
          <p style={{ margin: 0, fontSize: tokens.typography.body.size, color: tokens.color.textPrimary }}>
            将导出《{note.title || '未命名'}》为{open !== null ? EXPORT_LABEL[open] : ''}
          </p>
          <p style={{ margin: 0, fontSize: tokens.typography.caption.size, color: tokens.color.textSecondary }}>
            明文出库=用户显式行为；导出目录下重名自动去重（-2/-3 序列）
          </p>
          <div style={{ display: 'flex', gap: tokens.spacing.sm }}>
            <button
              onClick={() => open !== null && void doExport(open)}
              disabled={busy}
              style={{
                background: tokens.color.primary,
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
                color: tokens.color.textSecondary,
                border: '1px solid rgba(255,255,255,0.12)',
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

/**
 * DK-05 S2 可编辑编辑器 — 共享层实体挂载（loro-prosemirror 管线）+ 块操作。
 *
 * - 内容链路：content（markdown-ish）→ mdToNodes 初始 doc；编辑产物
 *   docToMd → onPersist → cmd_update_note（禁绕过既有 command）；
 * - 防抖/flush：createAuroraEditor 内建 onSave debounce 1s（scheduleSave），
 *   unmount/切笔记 cleanup 先 flushSave()（同步）再 destroy（退出前 flush）；
 * - 块操作：共享层 EditorToolbar（heading/列表/task/code_block/undo/redo，
 *   LoroUndoPlugin 撤销栈）；onUpdate 刷新激活态（tick）；
 * - a11y（R-04 A 项·正文区）：role=textbox + aria-label + tabIndex=0 +
 *   focus 焦点环；工具条 role=toolbar 原生 button（Tab 可达 + Enter 激活）。
 */
function EditAuroraEditor(props: {
  noteId: string;
  content: string;
  /** S3 持久化面：快照主链路 + content 双写（useDataBridge 桥接） */
  persist: {
    loadSnapshot: (noteId: string) => Promise<string | null>;
    saveSnapshot: (noteId: string, b64: string) => Promise<void>;
    saveContent: (noteId: string, content: string) => Promise<void>;
  };
  /** DK-编辑器补全：全库标题候选（cmd_wiki_link_titles 聚合，EditorPane 供给） */
  wikiTitles?: string[];
  /** A-05: invoke 通道（块引用解析/面包屑——mock 模式 null=组件自降级） */
  invoke: InvokeFn | null;
  /** A-05: 跳转源笔记（块引用卡「跳转源块」+ 面包屑级跳转——宿主路由）。 */
  onOpenNote: (noteId: string) => void;
}) {
  const { noteId, content, persist, wikiTitles, invoke, onOpenNote } = props;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [focused, setFocused] = useState(false);
  const [view, setView] = useState<import('prosemirror-view').EditorView | null>(null);
  // A-03: 源码模式——handle ref（flushSave 通道）+ 状态机（apply 经 WritePath）
  const editorHandleRef = useRef<import('@aurora/ui-components').AuroraEditorHandle | null>(null);
  const src = useMarkdownSourceMode(view, {
    onCommit: () => {
      editorHandleRef.current?.flushSave();
    },
  });
  // A-03: Mod+/ 跨组件通道（源码态=放弃改动;块视图态=进入源码快照）
  useEffect(() => {
    const onToggle = (): void => {
      if (src.sourceMode) src.discard();
      else src.enter();
    };
    window.addEventListener('aurora:toggle-source-mode', onToggle);
    return () => window.removeEventListener('aurora:toggle-source-mode', onToggle);
  });
  const [tick, setTick] = useState(0);
  const [Toolbar, setToolbar] = useState<React.ComponentType<{ view: import('prosemirror-view').EditorView | null; tick: number }> | null>(null);
  const persistRef = useRef(persist);
  persistRef.current = persist;
  /* ── A-05: 块引用+面包屑 ──────────────────────────────
   * resolver 模块级单次注入（mock=null 未注入态:嵌入卡显式提示,不空白）;
   * doc-refresh 桥: Tauri 'aurora:doc-updated'（保存路径广播——多窗口
   * A-10 场景引用卡 1s 内增量刷新）→ DOM CustomEvent;
   * open-note 桥: 嵌入卡「跳转源块」→ 宿主路由 onOpenNote。 */
  useEffect(() => {
    if (!invoke) return;
    setBlockRefResolver(async (nid, anchor) => {
      try {
        const r = (await invoke('cmd_resolve_block_ref', {
          noteId: nid,
          anchor: anchor ?? null,
        })) as { status: 'ok' | 'not_found' | 'locked'; title?: string; section_md?: string };
        return r;
      } catch {
        return { status: 'not_found' } as const;
      }
    });
  }, [invoke]);
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    void (async () => {
      try {
        const tauri = await import('@tauri-apps/api/event');
        if (cancelled) return;
        unlisten = await tauri.listen<string>('aurora:doc-updated', (e) => {
          window.dispatchEvent(
            new CustomEvent('aurora:doc-refresh', { detail: { noteId: e.payload } }),
          );
        });
      } catch {
        /* mock 模式无 Tauri 宿主——桥不建（组件态自持） */
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);
  useEffect(() => {
    const onOpen = (e: Event): void => {
      const d = (e as CustomEvent<{ noteId: string; anchor?: string | null }>).detail;
      if (d?.noteId) onOpenNote(d.noteId);
    };
    window.addEventListener(BLOCK_REF_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(BLOCK_REF_OPEN_EVENT, onOpen);
  }, [onOpenNote]);
  const [crumbs, setCrumbs] = useState<{ id: string; title: string }[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    setCrumbs(null);
    if (!invoke) return () => { cancelled = true; };
    void invoke('cmd_breadcrumb', { noteId })
      .then((c) => {
        if (!cancelled) setCrumbs(c as { id: string; title: string }[]);
      })
      .catch(() => {
        if (!cancelled) setCrumbs(null);
      });
    return () => { cancelled = true; };
  }, [invoke, noteId]);
  /* ── R10：块操作工具条（block handle menu）──────────────────────
   * hover 顶层块左侧显把手「⠿」，点开菜单：转 H2/H3/正文、删除块、聚焦块。
   * 纯 tr 手写（setNodeMarkup/delete），零新依赖。idx=host 直接子元素序
   * （PM 顶层块 DOM=host 直接子——focusBlock 为 node deco 不插顶层节点）。
   * blockMenu 记 idx+锚点坐标（fixed 浮层）；置 null 关。 */
  const [hoverBlock, setHoverBlock] = useState<{ idx: number; top: number } | null>(null);
  const [blockMenu, setBlockMenu] = useState<{ idx: number; top: number } | null>(null);
  const hostOver = (e: React.MouseEvent) => {
    if (blockMenu) return;
    const host = hostRef.current;
    const el = e.target as HTMLElement | null;
    if (!el || !host || !host.contains(el)) {
      setHoverBlock(null);
      return;
    }
    // 爬父链到 host 直接子（PM 顶层块 DOM）
    let top: HTMLElement | null = el;
    while (top && top.parentElement && top.parentElement !== host) {
      top = top.parentElement;
    }
    if (!top || top.parentElement !== host) {
      setHoverBlock(null);
      return;
    }
    const idx = Array.from(host.children).indexOf(top);
    if (idx < 0) {
      setHoverBlock(null);
      return;
    }
    setHoverBlock({ idx, top: top.offsetTop });
  };
  /* 顶层块 pos 定位：doc 内首块起点 pos=1，前序块 nodeSize 累加 */
  const topLevelRange = (idx: number): { pos: number; size: number } | null => {
    if (!view) return null;
    const doc = view.state.doc;
    if (idx >= doc.childCount) return null;
    let pos = 1;
    for (let i = 0; i < idx; i++) pos += doc.child(i).nodeSize;
    return { pos, size: doc.child(idx).nodeSize };
  };
  const runBlockCmd = (fn: (tr: import('prosemirror-state').Transaction, v: import('prosemirror-view').EditorView) => void) => {
    if (!view) return;
    const tr = view.state.tr;
    fn(tr, view);
    view.dispatch(tr);
    setBlockMenu(null);
    setHoverBlock(null);
  };
  const blockMenuItem = (label: string, fn: (tr: import('prosemirror-state').Transaction, v: import('prosemirror-view').EditorView, range: { pos: number; size: number }) => void) => (
    <button
      key={label}
      onClick={() => {
        const r = blockMenu ? topLevelRange(blockMenu.idx) : null;
        if (!r) return;
        runBlockCmd((tr, v) => fn(tr, v, r));
      }}
      style={{
        display: 'block',
        width: '100%',
        textAlign: 'left',
        padding: '5px 10px',
        fontSize: 12,
        color: tokens.color.textPrimary,
        background: 'transparent',
        border: 'none',
        borderRadius: 6,
        cursor: 'pointer',
        minHeight: tokens.a11y.minTouchTarget,
      }}
    >
      {label}
    </button>
  );
  /* ── DK-编辑器补全（[[ 触发 wiki 链接标题补全）────────────────────
   * 触发：光标前 80 字符窗内最近 `[[` 且其后至光标无 `]]`/换行 → 弹浮层；
   * 过滤 v1：精确子串（大小写不敏感）——模糊匹配另批；
   * 键盘：↑↓ 移动 / Enter 插入 [[title]]（替换 [[+已输入前缀）/ Esc 关；
   * 点击插入同款（onMouseDown preventDefault 保编辑器焦点）；
   * 失焦/删除 `[[` 即关（浮层不阻塞输入）；alias 编辑态不触发（v1）。 */
  // trigger：'[['=wiki 补全（插入 [[title]]）；'@'=提及（DK-3.6 v1——
  // 同浮层同产物 [[title]]（Notion @=页面链接语义，Aurora 等价 wikilink），
  // 仅触发符不同；插入时回吃 @ 字符。@ 需词首（前字符为空白/行首）防 email 误触。
  const [ac, setAc] = useState<{ prefix: string; from: number; items: string[]; sel: number; trigger: '[[' | '@' } | null>(null);
  const acRef = useRef(ac);
  acRef.current = ac;
  const titlesRef = useRef(wikiTitles);
  titlesRef.current = wikiTitles ?? [];

  /** 光标窗扫描 → 浮层态（null=关）。onUpdate/keyup 双路驱动。 */
  const detectAutocomplete = (v: import('prosemirror-view').EditorView) => {
    const { from, empty } = v.state.selection;
    if (!empty) {
      setAc(null);
      return;
    }
    const text = v.state.doc.textBetween(Math.max(0, from - 80), from, '\n', '\n');
    // DK-3.6：@ 提及触发——词首 @（前字符为空白/行首）+其后无空白/换行。
    // 优先级：R2-0 修复——@ 仅在 [[ 不存在或已闭合时触发；未闭合 [[
    // 存续期间 @ 让位（否则「[[未闭合 @提」内插入 [[title]] 产生嵌套损坏）。
    const at = text.lastIndexOf('@');
    const open = text.lastIndexOf('[[');
    const openClosed = open < 0 || text.slice(open + 2).includes(']');
    if (at >= 0 && at > open && openClosed && !text.slice(at + 1).includes('\n')) {
      const before = at === 0 ? ' ' : text[at - 1];
      if (/\s/.test(before)) {
        const prefix = text.slice(at + 1);
        const q = prefix.toLowerCase();
        const items = (titlesRef.current ?? []).filter((t) => t.toLowerCase().includes(q)).slice(0, 8);
        // from - prefix.length - 1 = @ 字符位置（插入时回吃）
        setAc({ prefix, from: from - prefix.length - 1, items, sel: 0, trigger: '@' });
        return;
      }
    }
    if (open < 0) {
      setAc(null);
      return;
    }
    const tail = text.slice(open + 2);
    if (tail.includes(']') || tail.includes('\n')) {
      setAc(null); // 闭合/换行——编辑既有链接或跨块：不触发（alias v1 边界）
      return;
    }
    const prefix = tail;
    const q = prefix.toLowerCase();
    const items = (titlesRef.current ?? []).filter((t) => t.toLowerCase().includes(q)).slice(0, 8);
    setAc({ prefix, from: from - prefix.length, items, sel: 0, trigger: '[[' });
  };

  /** 插入 [[title]]（替换 [[+前缀起点到光标）——键盘 Enter 与点击同款 */
  const insertCompletion = (title: string) => {
    const v = view;
    const cur = acRef.current;
    if (!v || !cur) return;
    // 替换起点：[[ 分支=[[ 处；@ 分支=detect 已把 from 设为 @ 字符位置
    // （统一语义——from 起替换到光标，@ 与前缀一并吃掉）
    v.dispatch(v.state.tr.insertText(`[[${title}]]`, cur.from, v.state.selection.from));
    v.focus();
    setAc(null);
  };

  /** 浮层键盘路由（capture——↑↓/Enter/Esc 在浮层开时优先于编辑器默认） */
  const onAcKeyDown = (e: React.KeyboardEvent) => {
    const cur = acRef.current;
    if (!cur) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const d = e.key === 'ArrowDown' ? 1 : -1;
      const n = cur.items.length;
      if (n > 0) setAc({ ...cur, sel: (cur.sel + d + n) % n });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (cur.items.length > 0) insertCompletion(cur.items[cur.sel]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setAc(null);
    }
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let handle: AuroraEditorHandle | null = null;
    let cancelled = false;
    (async () => {
      const { createAuroraEditor, docToMd, mdToNodes, EditorToolbar: ET, loroDocFromBase64, bytesToBase64 } = await import('@aurora/ui-components');
      const { LoroDoc } = await import('loro-crdt');
      setToolbar(() => ET);
      if (cancelled || !hostRef.current) return;
      // S4 快照主链路（含降级加固）：编辑器快照恢复（loro import → LoroSync
      // 初始同步渲染）；快照缺失**或损坏**（非法 base64 / 版本不兼容 import
      // throw）一律降级 S2 md 灌入（content 文本兜底，编辑器不白屏）。
      // 快照与 content 文本双写（内核 WritePath 通路不破坏，搜索/导出仍可用）。
      let loroDoc: import('loro-crdt').LoroDoc;
      let restored = false;
      try {
        const snapshot = await persistRef.current.loadSnapshot(noteId);
        if (snapshot) {
          loroDoc = loroDocFromBase64(snapshot);
          restored = true;
        } else {
          loroDoc = new LoroDoc();
        }
      } catch (e) {
        // S4 降级路径：快照损坏不致命——content 文本兜底（回执 S4-1）
        console.warn('editor snapshot restore failed, fallback to content text', e);
        loroDoc = new LoroDoc();
      }
      handle = createAuroraEditor(host, {
        loroDoc,
        noteId, /* A-10: 跨重挂载 selection 恢复（窗口重开/旋转边界） */
        onSave: () => {
          // debounce 1s 到期（或 flushSave）——快照主链路 + content 双写
          if (!handle) return;
          (window as unknown as { __auroraDirty?: boolean }).__auroraDirty = false; /* A-10: persist 完成→dirty 清（快照+md 双写落盘） */
          persistRef.current.saveSnapshot(
            noteId,
            bytesToBase64((handle.doc as any).export({ mode: 'snapshot' }) as Uint8Array),
          );
          persistRef.current.saveContent(noteId, docToMd(handle.view.state.doc));
        },
        onUpdate: () => {
          (window as unknown as { __auroraDirty?: boolean }).__auroraDirty = true; /* A-10: 编辑未 persist=dirty（onSave 清;关闭确认消费） */
          setTick((t) => t + 1); // 工具条激活态刷新
          // DK-编辑器补全：文档变更后光标窗重扫（[[ 触发/失配即关）
          detectAutocomplete(handle!.view);
          // R17：大纲实时同步（每变更派——headings 小数组，面板局部重渲染）
          window.dispatchEvent(
            new CustomEvent('aurora:outline-sync', {
              detail: { headings: collectOutline(handle!.view.state.doc) },
            }),
          );
        },
      });
      const v = handle.view;
      if (!restored) {
        // 降级：markdown-ish → 初始 doc（LoroSync 初始同步前写入，双方收敛一致）
        const nodes = mdToNodes(v.state.schema, content);
        if (nodes.length) {
          v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, nodes));
        }
      }
      editorHandleRef.current = handle;
      if (!cancelled) setView(v);
      // R17：创建完成即派初始大纲（OutlinePanel 未打开时无消费方——零成本）
      window.dispatchEvent(
        new CustomEvent('aurora:outline-sync', { detail: { headings: collectOutline(v.state.doc) } }),
      );
    })().catch((e) => console.error('EditAuroraEditor init failed', e));
    return () => {
      cancelled = true;
      setView(null);
      editorHandleRef.current = null;
      // 退出前 flush：同步序列化落库（切笔记/unmount 语义），再销毁
      try {
        handle?.flushSave();
      } catch { /* 初始同步未完成时无内容可flush */ }
      handle?.destroy();
    };
  }, [noteId, content]);

  /* R16：大纲跳转——OutlinePanel（InfoPanelTabs）派 CustomEvent，
   * 此处按 doc 第 index 个 heading 定位滚动（TextSelection.near 防
   * 叶子节点空位；scrollIntoView 滚动视口）。view 经 ref 取最新
   * （effect 依赖空数组——setState updater 内不跑副作用）。 */
  const outlineViewRef = useRef<import('prosemirror-view').EditorView | null>(null);
  /* R17 大纲实时化：文档变更/创建/request 时派 sync（headings 快照）。
   * dispatchEvent 同步语义——OutlinePanel mount 的 request 同帧应答。 */
  useEffect(() => {
    const sync = (): void => {
      const v = outlineViewRef.current;
      if (!v) return;
      window.dispatchEvent(
        new CustomEvent('aurora:outline-sync', { detail: { headings: collectOutline(v.state.doc) } }),
      );
    };
    const onRequest = (): void => sync();
    window.addEventListener('aurora:outline-request', onRequest);
    return () => window.removeEventListener('aurora:outline-request', onRequest);
  }, []);
  useEffect(() => {
    const onJump = (e: Event): void => {
      const v = outlineViewRef.current;
      const idx = (e as CustomEvent<{ index?: number }>).detail?.index;
      if (!v || typeof idx !== 'number' || idx < 0) return;
      // prosemirror-state 运行时按需取（本组件零静态 import 风格——保持）
      void import('prosemirror-state').then(({ TextSelection }) => {
        let n = -1;
        let target: number | null = null;
        v.state.doc.descendants((node, pos) => {
          if (node.type.name === 'heading') {
            n += 1;
            if (n === idx) {
              target = pos;
              return false;
            }
          }
          return true;
        });
        if (target !== null) {
          const $pos = v.state.doc.resolve(target);
          v.dispatch(
            v.state.tr.setSelection(TextSelection.near($pos)).scrollIntoView(),
          );
          v.focus();
        }
      });
    };
    window.addEventListener('aurora:outline-jump', onJump);
    return () => window.removeEventListener('aurora:outline-jump', onJump);
  }, []);
  useEffect(() => {
    outlineViewRef.current = view;
  }, [view]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: tokens.spacing.xs }}>
      {/* 桌面工具条样式 — className 与共享层 EditorToolbar 对齐（mobile.css 桌面等价，
          token 单一事实源） */}
      <style>{`
        .editor-toolbar { display: flex; align-items: center; gap: 2px;
          padding: 4px 0; overflow-x: auto; scrollbar-width: none; }
        .editor-toolbar::-webkit-scrollbar { display: none; }
        .tb-btn { min-width: 32px; height: 32px; display: flex; align-items: center;
          justify-content: center; border: none; border-radius: 6px;
          background: transparent; color: ${tokens.color.textSecondary};
          font-size: 14px; cursor: pointer; }
        .tb-btn:hover { background: ${tokens.color.bgElevated}; }
        .tb-btn.active { background: ${tokens.color.focus}22;
          color: ${tokens.color.focus}; font-weight: 600; }
        .tb-sep { flex: 0 0 1px; height: 18px; margin: 0 6px;
          background: ${tokens.color.textDisabled}; }
        .ProseMirror { outline: none; min-height: 120px; }
      `}</style>
      {/* 块操作工具条（共享层实体）：heading 升降级/列表/task/code_block/undo/redo；
          原生 button — Tab 可达 + Enter/Space 激活（R-04 键盘全操作路径） */}
      {crumbs && crumbs.length > 0 && (
        <NoteBreadcrumb crumbs={crumbs} onSelect={(id) => onOpenNote(id)} />
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {view && Toolbar && !src.sourceMode && <Toolbar view={view} tick={tick} />}
        {view && (
          <button
            type="button"
            aria-pressed={src.sourceMode}
            aria-label="源码模式"
            title="源码模式（Mod+/）"
            onClick={() => (src.sourceMode ? src.discard() : src.enter())}
            style={{
              fontSize: 11,
              padding: '2px 10px',
              borderRadius: 999,
              border: '1px solid rgba(88,166,255,0.4)',
              background: src.sourceMode ? 'rgba(88,166,255,0.32)' : 'rgba(88,166,255,0.12)',
              color: tokens.color.primaryBright,
              cursor: 'pointer',
              marginLeft: 'auto',
            }}
          >
            {'</>'} 源码
          </button>
        )}
      </div>
      {view && src.sourceMode && (
        <MarkdownSourceEditor
          initialMd={src.sourceMd}
          onApply={(md) => {
            const ok = src.apply(md);
            if (ok !== false) {
              /* A-10 补:应用成功→源码脏清（dirty 链由 persist onSave 再兜底） */
              (window as unknown as { __auroraSrcDirty?: boolean }).__auroraSrcDirty = false;
            }
            return ok;
          }}
          onDiscard={() => {
            src.discard();
            (window as unknown as { __auroraSrcDirty?: boolean }).__auroraSrcDirty = false;
          }}
          onDirty={() => {
            /* A-10 补:未提交源码态编辑=脏（关窗确认消费——禁静默丢弃,工单原文） */
            (window as unknown as { __auroraSrcDirty?: boolean }).__auroraSrcDirty = true;
          }}
          error={src.sourceError}
        />
      )}
      {/* DK-编辑器补全浮层：相对宿主定位（coordsAtPos 光标锚 v1=容器顶部
          定条——不追光标简化，诚实边界）；键盘 capture 路由见 onAcKeyDown */}
      {ac !== null && (
        <div
          role="listbox"
          aria-label="wiki 链接标题补全"
          onKeyDownCapture={onAcKeyDown}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 30,
            border: '1px solid rgba(255,255,255,0.14)',
            borderRadius: tokens.radius.lg,
            background: tokens.color.bgElevated,
            boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
            padding: tokens.spacing.sm,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            maxHeight: 240,
            overflowY: 'auto',
          }}
        >
          <p style={{ margin: `0 0 ${tokens.spacing.xs}px`, fontSize: tokens.typography.caption.size, color: tokens.color.textSecondary }}>
            链接到…（↑↓ 选择 · Enter 插入 · Esc 关闭）
          </p>
          {ac.items.length === 0 ? (
            <p style={{ margin: 0, fontSize: tokens.typography.body.size, color: tokens.color.textSecondary }}>
              无匹配标题
            </p>
          ) : (
            ac.items.map((t, i) => (
              <button
                key={t}
                role="option"
                aria-selected={i === ac.sel}
                onMouseDown={(e) => {
                  e.preventDefault(); // 保编辑器焦点——浮层点击不夺焦
                  insertCompletion(t);
                }}
                style={{
                  background: i === ac.sel ? tokens.color.bgSurface : 'transparent',
                  color: tokens.color.textPrimary,
                  border: 'none',
                  borderRadius: tokens.radius.md,
                  padding: `${tokens.spacing.xs}px ${tokens.spacing.sm}px`,
                  fontSize: tokens.typography.body.size,
                  cursor: 'pointer',
                  textAlign: 'left',
                  minHeight: tokens.a11y.minTouchTarget,
                }}
              >
                [[{t}]]
              </button>
            ))
          )}
        </div>
      )}
      {/* DK-Zoom / R8：块级聚焦钮——selection 所在顶层块弱化其余块（可再点退出/换块） */}
      {view && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 4 }}>
          <button
            onClick={() => {
              if (!view) return;
              const { $from } = view.state.selection;
              if ($from.depth < 1) {
                focusTopLevelBlock(view, null); // 文档级选区=退出
                return;
              }
              focusTopLevelBlock(view, $from.before(1));
            }}
            style={{
              fontSize: 11,
              padding: '2px 10px',
              borderRadius: 999,
              border: `1px solid ${getCurrentFocus(view) != null ? 'rgba(88,166,255,0.55)' : 'rgba(255,255,255,0.14)'}`,
              background: getCurrentFocus(view) != null ? 'rgba(88,166,255,0.12)' : 'transparent',
              color: getCurrentFocus(view) != null ? tokens.color.primaryBright : tokens.color.textSecondary,
              cursor: 'pointer',
            }}
            title="聚焦光标所在顶层块（其余弱化；再点退出）"
          >
            {getCurrentFocus(view) != null ? '⌖ 退出聚焦' : '⌖ 聚焦块'}
          </button>
        </div>
      )}
      {/* R10：块把手+块操作菜单——host 包 relative 容器，把手浮在块左侧 */}
      <div style={{ position: 'relative' }} onMouseLeave={() => !blockMenu && setHoverBlock(null)}>
        {view && (hoverBlock || blockMenu) && (
          <button
            onClick={() =>
              setBlockMenu(blockMenu ? null : (hoverBlock ?? blockMenu))
            }
            onMouseEnter={() => hoverBlock === null && blockMenu && setHoverBlock(blockMenu)}
            style={{
              position: 'absolute',
              left: -26,
              top: (blockMenu ?? hoverBlock)?.top ?? 0,
              width: 22,
              height: 22,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 6,
              border: 'none',
              background: 'transparent',
              color: tokens.color.textDisabled,
              cursor: 'grab',
              fontSize: 13,
              lineHeight: 1,
            }}
            title="块操作"
          >
            ⠿
          </button>
        )}
        {view && blockMenu && (
          <div
            style={{
              position: 'absolute',
              left: -26,
              top: blockMenu.top + 26,
              minWidth: 132,
              background: tokens.color.bgElevated,
              border: '1px solid rgba(255,255,255,0.14)',
              borderRadius: tokens.radius.md,
              boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
              zIndex: 55,
              padding: 4,
            }}
          >
            {blockMenuItem('转为标题 2', (tr, v, rg) =>
              tr.setNodeMarkup(rg.pos, v.state.schema.nodes.heading, { level: 2 }),
            )}
            {blockMenuItem('转为标题 3', (tr, v, rg) =>
              tr.setNodeMarkup(rg.pos, v.state.schema.nodes.heading, { level: 3 }),
            )}
            {blockMenuItem('转为正文', (tr, v, rg) =>
              tr.setNodeMarkup(rg.pos, v.state.schema.nodes.paragraph, null),
            )}
            {blockMenuItem('聚焦此块', (_tr, v, rg) => focusTopLevelBlock(v, rg.pos))}
            {blockMenuItem('删除块', (tr, _v, rg) => tr.delete(rg.pos, rg.pos + rg.size))}
          </div>
        )}
        <div
        ref={hostRef}
        role="textbox"
        aria-multiline="true"
        aria-label="笔记正文"
        tabIndex={0}
        hidden={src.sourceMode}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{
          outline: 'none',
          ...(focused
            ? {
                outline: `${tokens.a11y.focusRingWidth}px solid ${tokens.color.focus}`,
                outlineOffset: 2,
              }
            : {}),
          cursor: 'text',
        }}
        onMouseOver={hostOver}
      />
      </div>
    </div>
  );
}

function StatusBar(props: {
  mode: string;
  stats: { active: number; done: number; due_today: number } | null;
}) {
  const { mode, stats } = props;
  return (
    <footer
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: tokens.spacing.md,
        padding: `${tokens.spacing.xs}px ${tokens.spacing.md}px`,
        background: tokens.color.bgSurface,
        borderTop: '1px solid rgba(255,255,255,0.08)',
        fontSize: tokens.typography.caption.size,
        color: tokens.color.textSecondary,
      }}
    >
      <span>
        IPC: {mode === 'tauri' ? 'Tauri 内核' : 'browser-mock（演示数据）'}
      </span>
      {stats && (
        <span>
          今日: 进行中 {stats.active} · 已完成 {stats.done} · 到期 {stats.due_today}
        </span>
      )}
      <span style={{ marginLeft: 'auto' }}>Aurora Note v0.23</span>
    </footer>
  );
}

export default function DesktopShell() {
  const [invoke, setInvoke] = useState<InvokeFn | null>(null);
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /* R4-2 v2.1：专注模式 state 上提——EditorPane 进入专注时联动收起侧栏
     （包裹层 width→0 过渡，Sidebar 不卸载保滚动位/渲染态；zoom-in 仍后续专项）。 */
  const [focusMode, setFocusMode] = useState(false);
  // DK-3.2 切片二：最近打开（localStorage 持久化——打开笔记即记录，FIFO
  // 去重上限 8；palette 空查询态「最近打开」组数据源）。
  const [recentIds, setRecentIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('aurora.recentNotes');
      return raw ? (JSON.parse(raw) as string[]).slice(0, 8) : [];
    } catch { return []; }
  });
  /* C-06: 最近使用命令/笔记执行记录（N=8 localStorage——palette 置顶加权）。
   * 「随备份」注记: 本地面=localStorage 快照（core KV 备份链不含 shell 层
   * UI 态——上移 core KV 留后续卡;与 recentIds/recentQueries 同惯例）。 */
  const [recentCommands, setRecentCommands] = useState<Array<{ id: string; ts: number }>>(() => {
    try {
      return JSON.parse(localStorage.getItem('aurora.recentCommands') ?? '[]') as Array<{ id: string; ts: number }>;
    } catch { return []; }
  });
  /* C-12 双端单源（铁律 6 三段式·双写段）: track 双写（localStorage 保底
   * +core KV 权威积累）;读侧 KV 优先——挂载时拉一次 get,有值覆盖本地
   * state（KV 权威数据源）,失败/空回退 localStorage 现源（工单字面
   * 「localStorage 旧源保留读回退」）。切读卡=去本地兜底后 KV 唯一。
   * 上报失败静默（.catch 吞）——不阻断命令执行（工单验收约束）。 */
  useEffect(() => {
    if (!invoke) return;
    let alive = true;
    invoke('cmd_recent_commands_get')
      .then((raw) => {
        if (!alive) return;
        const list = JSON.parse(String(raw)) as Array<{ id: string; ts: number }>;
        if (Array.isArray(list) && list.length > 0) setRecentCommands(list);
      })
      .catch(() => undefined); /* KV 读失败→localStorage 回退（现 state 即本地源） */
    return () => { alive = false; };
  }, [invoke]);
  /** C-06 FIFO 去重 N=8 + C-12 KV 双写（track 上报——LRU 50/计数合并在 core）。 */
  const recordPaletteExec = useCallback((itemId: string) => {
    const ts = Date.now();
    setRecentCommands((prev) => {
      const next = [{ id: itemId, ts }, ...prev.filter((x) => x.id !== itemId)].slice(0, 8);
      try { localStorage.setItem('aurora.recentCommands', JSON.stringify(next)); } catch { /* 配额满静默 */ }
      return next;
    });
    if (invoke) {
      void invoke('cmd_recent_commands_track', { id: itemId, ts })
        .catch(() => undefined); /* 上报失败静默——不阻断命令执行（工单验收） */
    }
  }, [invoke]);

  const openNoteId = useCallback((id: string) => {
    setSelectedId(id);
    setRecentIds((prev) => {
      const next = [id, ...prev.filter((x) => x !== id)].slice(0, 8);
      try { localStorage.setItem('aurora.recentNotes', JSON.stringify(next)); } catch { /* 配额满静默——最近列表非关键面 */ }
      return next;
    });
  }, []);
  const [content, setContent] = useState<NoteContent | null>(null);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<MainView>('notes');
  /* 防悬空：切视图/切笔记强制退出专注（EditorPane 卸载后 Esc 失效） */
  useEffect(() => {
    setFocusMode(false);
  }, [view, selectedId]);
  const [stats, setStats] = useState<{ active: number; done: number; due_today: number } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [results, setResults] = useState<PaletteItem[]>([]);
  /** DK-09：迁移向导开关（内容区条件渲染，不动 MainView 类型面）。 */
  const [wizardOpen, setWizardOpen] = useState(false);
  /* DK-UI-S2 全量导出确认门（aab8997 v1 欠账——明文出库确认归 UI 层） */
  const [exportAll, setExportAll] = useState<{ count: number } | null>(null);
  const [exportAllBusy, setExportAllBusy] = useState(false);
  const [exportAllMsg, setExportAllMsg] = useState<string | null>(null);
  /* DK-2.4：模板列表（palette「从模板创建」动态项——拉一次，容忍陈旧） */
  const [templates, setTemplates] = useState<{ noteId: string; title: string }[]>([]);
  /* DK-2.10：键位表（默认基线+用户覆盖合并——即时生效）；设置面板开关 */
  const [shortcuts, setShortcuts] = useState<ShortcutTable>(DEFAULT_SHORTCUTS);
  const [shortcutSettingsOpen, setShortcutSettingsOpen] = useState(false);
  // DK-44：P2P 配对浮层开关（palette 入口）
  const [pairOpen, setPairOpen] = useState(false);
  // DK-3.3：全局快速捕获浮层开关（系统快捷键 Alt+Shift+N / palette 入口双通道）
  const [quickCapOpen, setQuickCapOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  useQuickCaptureEvent(invoke, () => setQuickCapOpen(true));
  /* DK-3.1：右侧常驻信息面板开关（DK-3.1v2：localStorage 优先+sessionStorage
     兜底迁移读；无值默认开——browser-mock 无存储守卫 try/catch 沿用） */
  const [sidePanelOpen, setSidePanelOpen] = useState<boolean>(() => {
    try {
      const ls = localStorage.getItem('aurora.sidePanel');
      if (ls !== null) return ls !== '0';
      return sessionStorage.getItem('aurora.sidePanel') !== '0';
    } catch {
      return true;
    }
  });
  /* DK-3.1v2：面板宽度（钳制 [220,480] 防挤垮编辑主区；localStorage 持久化） */
  const [sidePanelWidth, setSidePanelWidth] = useState<number>(() => {
    try {
      const n = Number(localStorage.getItem('aurora.sidePanelWidth'));
      return Number.isFinite(n) && n >= 220 && n <= 480 ? n : 300;
    } catch {
      return 300;
    }
  });

  const data = useDataBridge(invoke);

  useEffect(() => {
    // Tauri IPC 探测（与 bootstrap.ts 同语义）; 当前环境回落 browser-mock。
    // 注意：@tauri-apps/api 包在纯浏览器也可 import 成功，但 invoke 底层依赖
    // window.__TAURI_INTERNALS__（Tauri v2 注入）——必须同时检查宿主标志，
    // 否则 invoke 调用期抛错整树白屏（S1 验证中发现的探测缺陷）。
    Promise.all([
      import('@tauri-apps/api/core'),
      Promise.resolve(typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window),
    ])
      .then(([m, hasHost]) => setInvoke(hasHost ? (m.invoke as InvokeFn) : null))
      .catch(() => setInvoke(null));
  }, []);

  useEffect(() => {
    data.listNotes().then(setNotes);
    data.todayStats().then(setStats);
  }, [data]);

  /* A-10: 独立笔记窗口启动路由——#note={id}（cmd_open_note_window 建 URL）。
     选中后清 hash（防刷新重复置顶列表滚动）。 */
  useEffect(() => {
    const m = /^#note=(.+)$/.exec(window.location.hash);
    if (m) {
      const id = decodeURIComponent(m[1]);
      setSelectedId(id);
      setView('notes');
      history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  /* A-10: 未提交编辑关闭确认（禁静默丢弃）——dirty 信号由编辑器 onChange 置/
     persist 链清（window.__auroraDirty）;onCloseRequested prevent+confirm,
     确认后放行二次 close（flag 先清防环）。主窗/独立窗统一注册。 */
  useEffect(() => {
    if (!invoke) return;
    import('@tauri-apps/api/window' as string)
      .then(({ getCurrentWindow }) => getCurrentWindow())
      .then((win) => {
        void win.onCloseRequested(async (e: { preventDefault: () => void }) => {
          const w = window as unknown as { __auroraDirty?: boolean; __auroraSrcDirty?: boolean };
          const dirty = w.__auroraDirty || w.__auroraSrcDirty;
          if (!dirty) return;
          e.preventDefault();
          if (await dialog.ask({ title: '未提交的编辑', message: '有未提交的编辑（可能含源码模式改动）——关闭将丢弃这些内容。确认关闭?', danger: true, confirmLabel: '丢弃并关闭' })) {
            w.__auroraDirty = false;
            w.__auroraSrcDirty = false;
            await win.close();
          }
        });
      })
      .catch(() => { /* browser-mock/导入失败——降级无确认（mock 无真实编辑持久化面） */ });
  }, [invoke]);

  /* ── A-11: 用户自定义主题（白名单覆盖——shared themeVm 双端同源）──── */
  const [themePanelOpen, setThemePanelOpen] = useState(false);
  const [customTheme, setCustomTheme] = useState<Record<string, string>>({});
  const [themeErrs, setThemeErrs] = useState<string[]>([]);
  /* 启动加载+应用（KV theme:user——校验重入,失败静默清回默认）。 */
  useEffect(() => {
    if (!invoke) return;
    invoke('cmd_theme_get')
      .then((r) => {
        const ov = (r as Record<string, string> | null) ?? {};
        setCustomTheme(ov);
        if (Object.keys(ov).length > 0 && validateTheme(ov).ok) applyTheme(ov as Partial<Record<ThemeTokenKey, string>>);
      })
      .catch(() => { /* KV 读失败——默认主题 */ });
  }, [invoke]);
  const tryApplyTheme = (ov: Record<string, string>): boolean => {
    const v = validateTheme(ov as Partial<Record<ThemeTokenKey, string>>);
    setThemeErrs(v.errors);
    if (!v.ok) return false;
    applyTheme(ov as Partial<Record<ThemeTokenKey, string>>);
    invoke?.('cmd_theme_set', { theme: ov }).catch(() => { /* 持久化失败——应用已生效（会话级） */ });
    return true;
  };

  /* DK-2.4：模板列表拉取（invoke 就绪后一次；失败静默——palette 缺项不阻断） */
  useEffect(() => {
    if (!invoke) return;
    invoke('cmd_list_templates')
      .then((r) => setTemplates((r as { noteId: string; title: string }[]) ?? []))
      .catch(() => setTemplates([]));
  }, [invoke]);

  useEffect(() => {
    if (!selectedId) {
      setContent(null);
      return;
    }
    setLoading(true);
    data.getContent(selectedId).then((c) => {
      setContent(c);
      setLoading(false);
    });
  }, [selectedId, data]);

  /* DK-2.10：键位覆盖表加载（读失败走默认——设置面非关键路径） */
  useEffect(() => {
    if (!invoke) return;
    invoke('cmd_get_shortcuts')
      .then((v) => {
        if (v && typeof v === 'object') setShortcuts({ ...DEFAULT_SHORTCUTS, ...(v as ShortcutTable) });
      })
      .catch(() => {});
  }, [invoke]);

  /* DK-2.10：键位消费（表驱动——palette/newNote/today；录入态 modal 自捕获不冲突——其监听在 capture 阶段 stopPropagation） */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (comboMatches(shortcuts.palette ?? 'Mod+K', e)) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
      if (comboMatches(shortcuts.newNote ?? 'Mod+N', e)) {
        e.preventDefault();
        data.createNote('未命名');
      }
      if (comboMatches(shortcuts.today ?? 'Mod+J', e)) {
        e.preventDefault();
        setView('today');
      }
      if (comboMatches(shortcuts.calendar ?? 'Mod+Shift+C', e)) {
        /* A-08: 快捷跳日历（可经 ShortcutSettings 自定义——覆盖表 calendar 键）。 */
        e.preventDefault();
        setView('calendar');
      }
      /* A-03: 块视图 ⇄ 源码模式（可经 ShortcutSettings 自定义——覆盖表 sourceMode 键）。
       * 源码态再按=放弃改动回块视图（未应用内容不落库——禁写库纪律）。
       * 跨组件走 CustomEvent（EditAuroraEditor 内 src 状态机订阅——惯例同 aurora:outline-sync）。 */
      if (comboMatches(shortcuts.sourceMode ?? 'Mod+/', e)) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('aurora:toggle-source-mode'));
      }
      if (e.key === 'Escape') setPaletteOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcuts, data]);

  /** A-09: advanced 原始行（match_source/rrf_score/semantic_hint 徽章面）。 */
  type RawHit = {
    note_id: string;
    title: string;
    snippet: string;
    rrf_score: number;
    match_source: 'bm25' | 'vector' | 'both';
    semantic_hint: string | null;
  };
  /* A-04: 书签操作轻反馈（toast 态——成功可见,禁静默）。 */
  const [bookToast, setBookToast] = useState<string | null>(null);
  useEffect(() => {
    if (!bookToast) return;
    const t = setTimeout(() => setBookToast(null), 1800);
    return () => clearTimeout(t);
  }, [bookToast]);
  /* A-04: 最近一次搜索串（保存 search 书签数据源——runSearch 记）。 */
  const [lastQuery, setLastQuery] = useState('');
  /* A-09: 解析提示（运算符错误/回落——禁静默,palette 透出）。 */
  const [searchWarnings, setSearchWarnings] = useState<string[]>([]);
  const searchNotes = useCallback(
    async (q: string, mode?: string): Promise<RawHit[]> => {
      if (invoke) {
        try {
          const r = (await invoke('cmd_search_advanced', {
            query: q,
            mode: mode ?? null,
          })) as { hits: RawHit[]; warnings: string[] };
          setSearchWarnings(r.warnings ?? []);
          return r.hits ?? [];
        } catch {
          /* fallthrough to mock */
        }
      }
      // mock: 本地标题过滤（match_source=bm25——演示数据明示,非伪装语义命中）
      setSearchWarnings([]);
      return notes
        .filter((n) => n.title.includes(q))
        .map((n, i) => ({
          note_id: n.note_id,
          title: n.title,
          snippet: '（演示数据）',
          rrf_score: 1 - i * 0.1,
          match_source: 'bm25' as const,
          semantic_hint: null,
        }));
    },
    [invoke, notes],
  );

  const runSearch = useCallback(
    async (q: string, semantic?: boolean) => {
      setLastQuery(q);
      const hits = await searchNotes(q, semantic ? 'hybrid' : undefined);
      setResults(
        hits.map((r) => ({
          kind: 'note' as const,
          id: r.note_id,
          title: r.title,
          snippet: r.snippet,
          source: r.match_source,
          semanticHint: r.semantic_hint,
          run: () => openNoteId(r.note_id), // DK-3.2：经 openNoteId 记录最近
        })),
      );
      /* A-09/C-06: 最近使用置顶数据源（≤8 条去重;失败静默——建议面非关键路径） */
      try {
        const key = 'aurora.recentQueries';
        const prev = JSON.parse(localStorage.getItem(key) ?? '[]') as string[];
        const next = [q, ...prev.filter((x) => x !== q)].slice(0, 8);
        localStorage.setItem(key, JSON.stringify(next));
      } catch { /* 隐私模式/配额满——建议面降级 */ }
    },
    [searchNotes, openNoteId],
  );

  // DK-08 §7.3：仅 Wi-Fi 同步开关（tauri 模式可用；mock 模式隐藏）
  const [wifiOnly, setWifiOnly] = useState<boolean | null>(null);
  // DK-48：同步面板浮层开关（badge 三快捷入口 + Palette 条目共用）
  const [queuePanelOpen, setQueuePanelOpen] = useState(false);
  const [conflictPanelOpen, setConflictPanelOpen] = useState(false);
  useEffect(() => {
    if (!invoke) return;
    invoke('cmd_get_wifi_only')
      .then((r) => setWifiOnly(r as boolean))
      .catch(() => setWifiOnly(null));
  }, [invoke]);
  const toggleWifiOnly = useCallback(() => {
    if (!invoke || wifiOnly === null) return;
    const next = !wifiOnly;
    invoke('cmd_set_wifi_only', { on: next })
      .then(() => setWifiOnly(next))
      .catch(() => {});
  }, [invoke, wifiOnly]);

  // DK-44：同步体验三块（状态/离线队列/冲突——tauri 模式可用；mock 模式隐藏）
  const [syncStatus, setSyncStatus] = useState<{
    gate: string;
    wifi_only: boolean;
    queue_len: number;
    pending_artifacts: number;
    pending_semantic: number;
  } | null>(null);
  const refreshSyncStatus = useCallback(() => {
    if (!invoke) return;
    invoke('cmd_sync_status')
      .then((r) => setSyncStatus(r as never))
      .catch(() => setSyncStatus(null));
  }, [invoke]);
  useEffect(() => {
    refreshSyncStatus();
  }, [refreshSyncStatus]);
  const showSyncStatus = useCallback(() => {
    if (!invoke) return;
    invoke('cmd_sync_status')
      .then((r) => {
        const st = r as {
          gate: string;
          wifi_only: boolean;
          queue_len: number;
          pending_artifacts: number;
          pending_semantic: number;
        };
        const gateText =
          st.gate === 'Allow'
            ? '在线（允许同步）'
            : st.gate === 'DeferUntilOnline'
              ? '离线（无网络 — 已推迟）'
              : '门控拦截（仅 Wi-Fi + 计量网络 — 已推迟）';
        const lines = [
          `同步状态：${gateText}`,
          `仅 Wi-Fi：${st.wifi_only ? '开' : '关'}`,
          `离线队列积压：${st.queue_len} 条`,
          `待处理冲突：副本 ${st.pending_artifacts} · 语义 ${st.pending_semantic}`,
        ];
        void dialog.notify({ title: '同步状态', message: lines.join('\n') });
      })
      .catch((e) => { void dialog.notify({ title: '操作失败', message: `查询失败：${String(e)}` }); });
  }, [invoke]);
  // DK-48 深化：原 alert 盲选升级为可视化面板（函数名/条目引用不变）
  const showQueue = useCallback(() => {
    setQueuePanelOpen(true);
  }, []);
  const drainQueue = useCallback(() => {
    if (!invoke) return;
    invoke('cmd_queue_drain')
      .then((r) => {
        const rep = r as { synced_docs: number; failed_docs: string[]; acked_items: number };
        const lines = [
          `补发完成：成功 ${rep.synced_docs} 文档 · ack ${rep.acked_items} 项`,
          rep.failed_docs.length > 0 ? `失败（留队重试）：${rep.failed_docs.join(', ')}` : '无失败项',
        ];
        void dialog.notify({ title: '补发完成', message: lines.join('\n') });
        refreshSyncStatus();
      })
      .catch((e) => { void dialog.notify({ title: '操作失败', message: `补发失败：${String(e)}` }); });
  }, [invoke, refreshSyncStatus]);
  // DK-48 深化：原 alert 盲选升级为逐条决策面板（函数名/条目引用不变）
  const showConflicts = useCallback(() => {
    setConflictPanelOpen(true);
  }, []);
  const resolveFirstConflict = useCallback(() => {
    if (!invoke) return;
    invoke('cmd_conflict_list')
      .then((r) => {
        const items = r as Array<{ kind: string; id: string; doc_id: string; summary: string }>;
        const first = items[0];
        if (!first) {
          void dialog.notify({ title: '提示', message: '无待处理冲突' });
          return;
        }
        if (first.kind === 'artifact') {
          // 真冲突副本：人工调和完成后标记闭环（采纳当前本地方——副本已留存远端路径）
          invoke('cmd_conflict_resolve', { artifact_id: first.id })
            .then(() => {
              void dialog.notify({ title: '提示', message: `冲突已解决（保留本地，远端副本留存）：${first.doc_id}` });
              refreshSyncStatus();
            })
            .catch((e) => { void dialog.notify({ title: '操作失败', message: `解决失败：${String(e)}` }); });
          return;
        }
        // 语义冲突：手动选择策略（LWW 起步——逐条交互升级见后续卡）
        invoke('cmd_conflict_resolve_semantic', {
          conflict_id: first.id,
          resolution: 'LastWriteWins',
        })
          .then(() => {
            void dialog.notify({ title: '提示', message: `语义冲突已解决（按最新写入优先）：${first.doc_id}` });
            refreshSyncStatus();
          })
          .catch((e) => { void dialog.notify({ title: '操作失败', message: `解决失败：${String(e)}` }); });
      })
      .catch((e) => { void dialog.notify({ title: '操作失败', message: `查询失败：${String(e)}` }); });
  }, [invoke, refreshSyncStatus]);

  // DK-45：插件沙箱策略（市场差异化限额宿主入口——tauri 模式可用）
  const showPluginPolicies = useCallback(async () => {
    if (!invoke) return;
    const publishers = (await dialog.input({ title: '插件沙箱策略', label: '插件作者名单（逗号分隔，空=仅查看已配置）', initial: '' })) ?? ''
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    invoke('cmd_list_plugin_policies', { publishers })
      .then((r) => {
        const list = r as Array<{
          publisher: string;
          epoch_deadline_ticks: number;
          max_memory_bytes: number;
          configured: boolean;
        }>;
        if (list.length === 0) {
          void dialog.notify({ title: '提示', message: '插件沙箱策略：无条目（publisher 名单为空）' });
          return;
        }
        const lines = list.map(
          (it) =>
            `${it.publisher}${it.configured ? '' : '（未配置·缺省）'}：${it.epoch_deadline_ticks} ticks（${Math.round(it.max_memory_bytes / 1024 / 1024)} MiB）`,
        );
        void dialog.notify({ title: '插件沙箱策略', message: lines.join('\n') });
      })
      .catch((e) => { void dialog.notify({ title: '操作失败', message: `查询失败：${String(e)}` }); });
  }, [invoke]);
  const setPluginPolicy = useCallback(async () => {
    if (!invoke) return;
    const publisher = await dialog.input({ title: '插件沙箱策略', label: '插件作者（publisher）', initial: '' });
    if (!publisher) return;
    const ticks = Number((await dialog.input({ title: '插件沙箱策略', label: 'epoch deadline ticks（1 tick=10ms；0=回退运行时缺省）', initial: '200' })) ?? '0');
    if (Number.isNaN(ticks) || ticks < 0) return;
    const mib = Number((await dialog.input({ title: '插件沙箱策略', label: '内存上限（MiB；0=回退运行时缺省）', initial: '64' })) ?? '0');
    if (Number.isNaN(mib) || mib < 0) return;
    invoke('cmd_set_plugin_policy', {
      publisher,
      epoch_deadline_ticks: Math.floor(ticks),
      max_memory_bytes: Math.floor(mib) * 1024 * 1024,
    })
      .then(() => { void dialog.notify({ title: '策略已保存', message: `策略已保存：${publisher}（编辑即写，立即生效于后续安装/调用）` }); })
      .catch((e) => { void dialog.notify({ title: '操作失败', message: `保存失败：${String(e)}` }); });
  }, [invoke]);

  // DK-10 切片 3：AI 云策略开关（tauri 模式可用；mock 模式隐藏）
  const [aiDeny, setAiDeny] = useState<boolean | null>(null);
  useEffect(() => {
    if (!invoke) return;
    invoke('cmd_get_ai_cloud_policy')
      .then((r) => setAiDeny(r === 'deny'))
      .catch(() => setAiDeny(null));
  }, [invoke]);
  const toggleAiDeny = useCallback(() => {
    if (!invoke || aiDeny === null) return;
    const next = !aiDeny;
    invoke('cmd_set_ai_cloud_policy', { deny: next })
      .then(() => setAiDeny(next))
      .catch(() => {});
  }, [invoke, aiDeny]);

  // DK-17 S2：备份命令两项（立即备份 / 状态查看；tauri 模式可用）
  const [backupBusy, setBackupBusy] = useState(false);
  const backupNow = useCallback(() => {
    if (!invoke || backupBusy) return;
    setBackupBusy(true);
    invoke('cmd_backup_now')
      .then((r) => {
        const rep = r as { path?: string; sha256_hex?: string } | null;
        void dialog.notify({ title: '备份', message: rep ? `备份完成：${rep.path}` : '备份跳过（详情见日志）' });
      })
      .catch((e) => { void dialog.notify({ title: '操作失败', message: `备份失败：${String(e)}` }); })
      .finally(() => setBackupBusy(false));
  }, [invoke, backupBusy]);
  const showBackupStatus = useCallback(() => {
    if (!invoke) return;
    invoke('cmd_backup_status')
      .then((r) => {
        const st = r as { last_ts: number | null; last_sha: string | null; last_error: string | null };
        const lines = [
          `上次备份：${st.last_ts ? new Date(st.last_ts * 1000).toLocaleString() : '（从未）'}`,
          `SHA-256：${st.last_sha ? st.last_sha.slice(0, 16) + '…' : '—'}`,
          `错误：${st.last_error ?? '无'}`,
        ];
        void dialog.notify({ title: '队列状态', message: lines.join('\n') });
      })
      .catch((e) => { void dialog.notify({ title: '操作失败', message: `查询失败：${String(e)}` }); });
  }, [invoke]);

  // DK-3.2 切片二：palette「最近打开」组——recentIds→标题映射（笔记被删
  // 则跳过——标题清单 notes 里找不到即不展示）。
  const recentItems: PaletteItem[] = useMemo(() => {
    if (recentIds.length === 0) return [];
    const byId = new Map(notes.map((n) => [n.note_id, n]));
    const out: PaletteItem[] = [];
    for (const id of recentIds) {
      const n = byId.get(id);
      if (!n) continue;
      out.push({
        kind: 'note',
        id: `recent:${id}`,
        title: `最近：${n.title || '未命名'}`,
        run: () => openNoteId(id),
      });
    }
    return out;
  }, [recentIds, notes, openNoteId]);

  const builtins: PaletteItem[] = useMemo(
    () => [
      {
        kind: 'command',
        id: 'new-note',
        title: '新建笔记',
        run: () => data.createNote('未命名'),
      },
      {
        kind: 'setting' as const,
        id: 'theme-settings',
        title: '主题设置（A-11 白名单定制）',
        run: () => setThemePanelOpen(true),
      },
      {
        kind: 'command' as const,
        id: 'ai-liquify-review',
        title: 'AI 液化审查（liquify 两段式提交）',
        run: () => setView('liquify'),
      },
      {
        kind: 'command' as const,
        id: 'p2p-pair',
        title: 'P2P 设备配对（直传/补发前置）',
        run: () => setPairOpen(true),
      },
      {
        kind: 'command' as const,
        id: 'fsrs-review',
        title: '开始复习（FSRS 闪卡）',
        run: () => setReviewOpen(true),
      },
      {
        kind: 'command' as const,
        id: 'quick-capture',
        title: '快速捕获（速记落 #capture）',
        run: () => setQuickCapOpen(true),
      },
      {
        kind: 'setting' as const,
        id: 'shortcut-settings',
        title: '快捷键设置（DK-2.10）',
        run: () => setShortcutSettingsOpen(true),
      },
      {
        kind: 'command' as const,
        id: 'capture-clipboard',
        title: '从剪贴板捕获笔记（DK-2.9）',
        run: () => {
          navigator.clipboard
            ?.readText()
            .then((text) => {
              const t = text.trim();
              if (!t) {
                void dialog.notify({ title: '提示', message: '剪贴板为空——无内容可捕获' });
                return;
              }
              const firstLine = t.split('\n')[0].trim().slice(0, 60) || '剪贴板捕获';
              // DK-2.9 v1：捕获=SharePack 复用（cmd_import_share 全纪律建笔记）
              return invoke
                ?.('cmd_import_share', {
                  code: btoa(unescape(encodeURIComponent(JSON.stringify({ title: firstLine, content: t, createdAt: new Date().toISOString() })))),
                })
                .then((r) => {
                  const nid = (r as { note_id?: string }).note_id;
                  if (nid) {
                    // #clipper 标签（追加语义——读旧改新失败静默）
                    invoke?.('cmd_set_note_tags', { noteId: nid, tags: ['clipper'] }).catch(() => {});
                    setSelectedId(nid);
                    setView('notes');
                  }
                })
                .catch((e) => { void dialog.notify({ title: '操作失败', message: `捕获失败：${String(e)}` }); });
            })
            .catch(() => { void dialog.notify({ title: '粘贴失败', message: '剪贴板不可读（权限或非安全上下文）' }); });
        },
      },
      {
        kind: 'command' as const,
        id: 'import-share',
        title: '从分享码导入（DK-2.8）',
        run: async () => {
          const code = await dialog.input({ title: '从分享码导入', label: '粘贴分享码（发布方「分享」生成的字符串）', multiline: true });
          if (!code || !code.trim()) return;
          invoke?.('cmd_import_share', { code: code.trim() })
            .then((r) => {
              const nid = (r as { note_id?: string }).note_id;
              if (nid) {
                setSelectedId(nid);
                setView('notes');
              }
            })
            .catch((e) => { void dialog.notify({ title: '操作失败', message: `导入失败：${String(e)}` }); });
        },
      },
      {
        kind: 'command' as const,
        id: 'share-inbox',
        title: '直传收件箱（DK-2.8v2）',
        run: () => {
          invoke
            ?.('cmd_inbox_list', {})
            .then(async (items) => {
              const list = (items ?? []) as Array<{
                id: string;
                title: string;
                receivedAt: string;
                contentLen: number;
                traced?: boolean;
              }>;
              if (list.length === 0) {
                void dialog.notify({ title: '提示', message: '收件箱为空——配对设备直传的笔记会出现在这里' });
                return;
              }
              // 水印透明性：带溯源标记的条目列表即标注（公平原则——接收端知悉）
              const lines = list.map(
                (it, i) =>
                  `${i + 1}. ${it.title}（${it.contentLen} 字 · ${it.receivedAt
                    .slice(0, 19)
                    .replace('T', ' ')}）${it.traced ? '〔溯源水印〕' : ''}`,
              );
              const pick = await dialog.input({ title: '收件箱', label: `输入序号导入（取消关闭）：\n${lines.join('\n')}`, initial: '1' });
              if (!pick) return;
              const item = list[Number(pick.trim()) - 1];
              if (!item) {
                void dialog.notify({ title: '提示', message: '序号无效' });
                return;
              }
              invoke
                ?.('cmd_inbox_import', { id: item.id })
                .then((r) => {
                  const nid = (r as { note_id?: string }).note_id;
                  const traced = (r as { traced?: boolean }).traced;
                  if (nid) {
                    setSelectedId(nid);
                    setView('notes');
                    if (traced) {
                      // 不阻断——导入完成提示补充水印知悉（内容未嵌标记）
                      window.setTimeout(
                        () => { void dialog.notify({ title: '溯源水印', message: '该副本带溯源水印（随机会话 ID，非身份）——导入已完成' }); },
                        100,
                      );
                    }
                  }
                })
                .catch((e) => { void dialog.notify({ title: '操作失败', message: `导入失败：${String(e)}` }); });
            })
            .catch((e) => { void dialog.notify({ title: '操作失败', message: `收件箱查询失败：${String(e)}` }); });
        },
      },
      {
        kind: 'command' as const,
        id: 'webclipper-config',
        title: 'Web Clipper 配置（DK-2.9）',
        run: () => {
          invoke
            ?.('cmd_capture_bridge_status', {})
            .then((st) => {
              const s = st as { token?: string; running?: boolean; port?: number | null };
              // C-05: prompt 退役——info 对话框展示 token（input 聚焦全选可 Ctrl+C）
              void dialog.input({ title: 'Web Clipper 桥', label: `${s.running ? `运行中 · 端口 ${s.port ?? '?'}` : '未运行——重启应用自动拉起'}\nToken（复制到浏览器扩展）：`, initial: s.token ?? '' });
            })
            .catch((e) => { void dialog.notify({ title: '操作失败', message: `查询失败：${String(e)}` }); });
        },
      },
      {
        kind: 'command' as const,
        id: 'queue-retry',
        title: '同步队列·单条重试（DK-T4）',
        run: () => {
          invoke
            ?.('cmd_queue_list', {})
            .then(async (items) => {
              const list = (items ?? []) as Array<{
                id: string;
                docId: string;
                priority: number;
                attempts: number;
                createdAt: string;
              }>;
              if (list.length === 0) {
                void dialog.notify({ title: '提示', message: '离线队列为空——无需补发' });
                return;
              }
              const lines = list.map(
                (it, i) =>
                  `${i + 1}. ${it.docId.slice(0, 8)}…（${it.attempts} 次尝试 · 优先级 ${it.priority} · ${it.createdAt
                    .slice(0, 19)
                    .replace('T', ' ')}）`,
              );
              const pick = await dialog.input({ title: '离线队列', label: `输入序号重试该条所属笔记的补发（取消关闭）：\n${lines.join('\n')}`, initial: '1' });
              if (!pick) return;
              const item = list[Number(pick.trim()) - 1];
              if (!item) {
                void dialog.notify({ title: '提示', message: '序号无效' });
                return;
              }
              invoke
                ?.('cmd_queue_retry', { docId: item.docId })
                .then((r) => {
                  const acked = (r as { acked_items?: number }).acked_items ?? 0;
                  void dialog.notify({ title: '提示', message: `补发成功——清理 ${acked} 条积压项` });
                })
                .catch((e) => { void dialog.notify({ title: '操作失败', message: `重试失败：${String(e)}` }); });
            })
            .catch((e) => { void dialog.notify({ title: '操作失败', message: `队列查询失败：${String(e)}` }); });
        },
      },
      ...(wifiOnly !== null
        ? [
            {
              kind: 'command' as const,
              id: 'wifi-only',
              title: `仅 Wi-Fi 同步${wifiOnly ? '（已开启 — 点击关闭）' : '（已关闭 — 点击开启）'}`,
              run: toggleWifiOnly,
            },
          ]
        : []),
      ...(aiDeny !== null
        ? [
            {
              kind: 'command' as const,
              id: 'ai-cloud-policy',
              title: `${aiDeny ? '允许' : '禁止'} AI 云端请求（当前${aiDeny ? '已禁止 — 内容不出网' : '已允许 — Ollama 不可用时降级云端'} · 点击切换）`,
              run: toggleAiDeny,
            },
          ]
        : []),
      ...(backupBusy
        ? [
            {
              kind: 'command' as const,
              id: 'backup-now',
              title: '备份中…',
              run: () => {},
            },
          ]
        : [
            {
              kind: 'command' as const,
              id: 'backup-now',
              title: '立即备份（快照到本地 backups/ 目录）',
              run: backupNow,
            },
          ]),
      ...(invoke
        ? [
            {
              kind: 'command' as const,
              id: 'backup-status',
              title: '查看备份状态（水位 / SHA / 错误）',
              run: showBackupStatus,
            },
          ]
        : []),
      ...(invoke && syncStatus
        ? [
            {
              kind: 'command' as const,
              id: 'sync-status',
              title: `同步状态（${
                syncStatus.gate === 'Allow'
                  ? '在线'
                  : syncStatus.gate === 'DeferUntilOnline'
                    ? '离线'
                    : '门控拦截'
              } · 队列 ${syncStatus.queue_len} · 冲突 ${
                syncStatus.pending_artifacts + syncStatus.pending_semantic
              }）`,
              run: showSyncStatus,
            },
            {
              kind: 'command' as const,
              id: 'sync-queue',
              title: `离线队列（积压 ${syncStatus.queue_len} 条）`,
              run: showQueue,
            },
            ...(syncStatus.queue_len > 0
              ? [
                  {
                    kind: 'command' as const,
                    id: 'sync-drain',
                    title: '手动触发补发（离线积压 → 对端）',
                    run: drainQueue,
                  },
                ]
              : []),
            {
              kind: 'command' as const,
              id: 'sync-conflicts',
              title: `冲突处理（待处理 ${
                syncStatus.pending_artifacts + syncStatus.pending_semantic
              }）`,
              run: showConflicts,
            },
            ...(syncStatus.pending_artifacts + syncStatus.pending_semantic > 0
              ? [
                  {
                    kind: 'command' as const,
                    id: 'sync-conflict-resolve',
                    title: '解决最早一条冲突（副本留存/最新写入优先）',
                    run: resolveFirstConflict,
                  },
                ]
              : []),
            {
              kind: 'command' as const,
              id: 'plugin-policy-view',
              title: '插件沙箱策略（查看 per-publisher 限额）',
              run: showPluginPolicies,
            },
            {
              kind: 'command' as const,
              id: 'plugin-policy-set',
              title: '设置插件沙箱策略（编辑即写，市场安装时生效）',
              run: setPluginPolicy,
            },
          ]
        : []),
      {
        kind: 'command',
        id: 'today',
        title: `今日视图${stats ? `（进行中 ${stats.active} · 今日到期 ${stats.due_today}）` : ''}`,
        run: () => setView('today'),
      },
      {
        kind: 'command',
        id: 'tasks',
        title: '待办聚合（全库任务）',
        run: () => setView('tasks'),
      },
      {
        kind: 'command',
        id: 'calendar',
        title: '日历视图（周/月·A-08 双端对称）',
        run: () => setView('calendar'),
      },
      {
        kind: 'command' as const,
        id: 'bookmark-note',
        title: '将当前笔记添加为书签（A-04）',
        run: () => {
          const nid = selectedId;
          if (!nid) return;
          const t = notes.find((n) => n.note_id === nid)?.title ?? '未命名';
          const id = `bm-${nid}-${Date.now()}`;
          invoke?.('cmd_bookmark_add', {
            bookmark: {
              id, workspace_id: null, kind: 'note', target_id: nid, query_json: null,
              title: t, sort_order: -1, created_at: Date.now(),
            },
          }).then(() => setBookToast('已添加书签')).catch(() => {});
        },
      },
      {
        kind: 'command' as const,
        id: 'bookmark-search',
        title: '保存当前搜索为书签（A-04·含 path:/tag: 等运算符）',
        run: () => {
          const q = lastQuery.trim();
          if (!q) return;
          invoke?.('cmd_bookmark_add', {
            bookmark: {
              id: `bm-search-${Date.now()}`, workspace_id: null, kind: 'search',
              target_id: null, query_json: JSON.stringify({ raw: q, rule: null }),
              title: q.length > 24 ? `${q.slice(0, 24)}…` : q,
              sort_order: -1, created_at: Date.now(),
            },
          }).then(() => setBookToast('已保存搜索书签')).catch(() => {});
        },
      },
      {
        kind: 'command' as const,
        id: 'open-note-window',
        title: '在独立窗口打开当前笔记（A-10 多窗口·CRDT 并发合并）',
        run: () => {
          const nid = selectedId;
          if (!nid) return;
          const t = notes.find((n) => n.note_id === nid)?.title ?? '';
          invoke?.('cmd_open_note_window', { noteId: nid, title: t }).catch((e) => {
            void dialog.notify({ title: '独立窗口', message: `独立窗口打开失败：${String(e)}` });
          });
        },
      },
      ...templates.map((t) => ({
        kind: 'command' as const,
        id: `tpl-${t.noteId}`,
        title: `从模板创建：${t.title}`,
        run: async () => {
          const name = await dialog.input({ title: '从模板创建', label: `新笔记标题（模板：${t.title}）`, initial: t.title });
          if (!name || !name.trim() || !invoke) return;
          invoke('cmd_create_from_template', { templateId: t.noteId, title: name.trim() })
            .then((id) => {
              setSelectedId(String(id));
              setView('notes');
            })
            .catch(() => setTemplates(templates));
        },
      })),
    ],
    [
      data,
      stats,
      templates,
      aiDeny,
      toggleAiDeny,
      backupBusy,
      backupNow,
      showBackupStatus,
      invoke,
      syncStatus,
      showSyncStatus,
      showQueue,
      drainQueue,
      showConflicts,
      resolveFirstConflict,
      showPluginPolicies,
      setPluginPolicy,
    ],
  );

  const mode = invoke ? 'tauri' : 'browser-mock';

  return (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        background: tokens.color.bgBase,
        color: tokens.color.textPrimary,
        fontFamily: tokens.typography.family,
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: tokens.spacing.md,
          padding: `${tokens.spacing.sm}px ${tokens.spacing.md}px`,
          background: tokens.color.bgSurface,
          borderBottom: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <strong style={{ fontSize: tokens.typography.heading.size }}>Aurora Note</strong>
        <input
          placeholder="搜索 — Mod+K（口语化可用）"
          onFocus={() => setPaletteOpen(true)}
          readOnly
          aria-label="全局搜索"
          style={{
            flex: 1,
            background: tokens.color.bgElevated,
            border: '1px solid rgba(255,255,255,0.10)',
            borderRadius: tokens.radius.md,
            padding: `${tokens.spacing.sm + 2}px ${tokens.spacing.md}px`,
            color: tokens.color.textPrimary,
            fontSize: tokens.typography.body.size,
            outline: 'none',
          }}
        />
        {view === 'today' && stats && (
          <span style={{ fontSize: tokens.typography.caption.size, color: tokens.color.textSecondary }}>
            今日视图 · 进行中 {stats.active} / 已完成 {stats.done}
          </span>
        )}
        {invoke && (
          <SyncStatusBadge
            invoke={invoke}
            wifiOnly={wifiOnly}
            onToggleWifiOnly={toggleWifiOnly}
            onOpenQueue={showQueue}
            onOpenConflicts={showConflicts}
          />
        )}
      </header>
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {/* R4-2 v2.1：专注模式联动——包裹层 width→0（0.18s 过渡）视觉收起，
            Sidebar 不卸载保滚动位与渲染态 */}
        <div
          style={{
            width: focusMode ? 0 : SIDEBAR_W, // auto 不可动画——两端常量才有过渡
            overflow: 'hidden',
            display: 'flex',
            flexShrink: 0,
            transition: 'width 0.18s ease',
          }}
          aria-hidden={focusMode}
        >
        {bookToast && (
          <div role="status" style={{ position: 'fixed', bottom: 60, left: '50%', transform: 'translateX(-50%)', zIndex: 1200, background: tokens.color.bgElevated, color: tokens.color.textPrimary, padding: '8px 16px', borderRadius: tokens.radius.md, boxShadow: '0 8px 24px rgba(0,0,0,0.4)', fontSize: tokens.typography.caption.size + 1 }}>
            {bookToast}
          </div>
        )}
        <Sidebar
          notes={notes}
          selectedId={selectedId}
          view={view}
          onView={setView}
          onOpenWindow={(noteId, title) => {
            invoke?.('cmd_open_note_window', { noteId, title }).catch((err: unknown) => {
              void dialog.notify({ title: '独立窗口', message: `独立窗口打开失败：${String(err)}` });
            });
          }}
          invoke={invoke}
          onBookmarkToast={(msg) => setBookToast(msg)}
          onSearchJump={(raw) => {
            /* A-04: search 书签→搜索视图+A-09 串预填（palette 打开态链路） */
            setPaletteOpen(true);
            window.dispatchEvent(new CustomEvent('aurora:search-jump', { detail: { query: raw } }));
          }}
          onSelect={(id, kind) => {
            setSelectedId(id);
            setView(kind === 'SmartFolder' ? 'smartfolder' : 'notes');
          }}
          onCreate={() => data.createNote('未命名')}
          onImport={() => setWizardOpen(true)}
          onExportAll={(count) => {
            setExportAllMsg(null);
            setExportAll({ count });
          }}
          bridge={data}
        />
        </div>
        {exportAll !== null && (
          /* DK-UI-S2 全量导出确认门（明文出库知情同意——不拦路径/普通交互） */
          <div
            role="dialog"
            aria-label="全量导出确认"
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0,0,0,0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 60,
            }}
          >
            <div
              style={{
                background: tokens.color.bgElevated,
                border: '1px solid rgba(255,255,255,0.14)',
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.lg,
                display: 'flex',
                flexDirection: 'column',
                gap: tokens.spacing.sm,
                minWidth: 320,
              }}
            >
              <p style={{ margin: 0, fontSize: tokens.typography.heading.size, color: tokens.color.textPrimary }}>
                将导出 {exportAll.count} 篇为明文 Markdown（不含附件/trash 排除）
              </p>
              <p style={{ margin: 0, fontSize: tokens.typography.caption.size, color: tokens.color.textSecondary }}>
                明文出库=用户显式行为；重名自动去重；锁定篇解密失败项跳过（诚实计数）
              </p>
              {exportAllMsg !== null && (
                <p style={{ margin: 0, fontSize: tokens.typography.caption.size, color: tokens.color.textSecondary }}>
                  {exportAllMsg}
                </p>
              )}
              <div style={{ display: 'flex', gap: tokens.spacing.sm }}>
                <button
                  disabled={exportAllBusy}
                  onClick={async () => {
                    if (!invoke) {
                      setExportAllMsg('browser-mock 模式不可用（仅 tauri 模式可导出）');
                      return;
                    }
                    const dir = await dialog.input({ title: '导出全部笔记', label: '导出目录', initial: '~/Downloads/aurora-export' });
                    if (!dir) return;
                    setExportAllBusy(true);
                    setExportAllMsg(null);
                    try {
                      const paths = (await invoke('cmd_export_all_markdown', { destDir: dir })) as string[];
                      setExportAllMsg(`已导出 ${paths.length} 篇 → ${dir}`);
                      setExportAll(null);
                    } catch (e) {
                      setExportAllMsg(`导出失败：${String(e)}`);
                    } finally {
                      setExportAllBusy(false);
                    }
                  }}
                  style={{
                    background: tokens.color.primary,
                    color: ON_PRIMARY_INK,
                    border: 'none',
                    borderRadius: tokens.radius.md,
                    padding: `${tokens.spacing.xs}px ${tokens.spacing.md}px`,
                    fontSize: tokens.typography.caption.size,
                    cursor: exportAllBusy ? 'wait' : 'pointer',
                    minHeight: tokens.a11y.minTouchTarget,
                  }}
                >
                  {exportAllBusy ? '导出中…' : '确认导出全部'}
                </button>
                <button
                  onClick={() => setExportAll(null)}
                  style={{
                    background: 'transparent',
                    color: tokens.color.textSecondary,
                    border: '1px solid rgba(255,255,255,0.12)',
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
          </div>
        )}
        {wizardOpen ? (
          /* DK-09 迁移向导（Bravo 授权切片：仅挂载调用，组件自包含） */
          <main style={{ flex: 1, padding: tokens.spacing.lg, overflowY: 'auto' }}>
            <ImportWizard invoke={invoke} onClose={() => setWizardOpen(false)} />
          </main>
        ) : view === 'canvas' ? (
          /* DK-11 画布视图（第一切片：Canvas2D 骨架，组件自包含） */
          <CanvasView />
        ) : view === 'smartfolder' && selectedId ? (
          /* DK-02 S3 UI 面：智能文件夹求值展示 + 规则编辑（拉模式，打开即求值） */
          <Suspense fallback={<div style={{ padding: 24, color: FALLBACK_GRAY }}>视图加载中…</div>}><SmartFolderView
            invoke={invoke ?? mockSmartFolderInvoke}
            folderId={selectedId}
            folderTitle={notes.find((n) => n.note_id === selectedId)?.title || '智能文件夹'}
            onOpenNote={(nid) => {
              setSelectedId(nid);
              setView('notes');
            }}
          /></Suspense>
        ) : view === 'tasks' ? (
          /* DK-2.2 待办聚合 v2（checkbox 回写——cmd_toggle_task 双条件块定位） */
          <TodoView
            invoke={invoke}
            onOpenNote={(nid) => {
              setSelectedId(nid);
              setView('notes');
            }}
          />
        ) : view === 'calendar' ? (
          /* A-08: 桌面日历——同一 Rust CalendarVm（cmd_calendar_vm）;repeatUtil=shared 单份;
             周视图任务拖拽改期→cmd_reschedule_task（TaskRescheduled 事件）。 */
          <Suspense fallback={<div style={{ padding: 24, color: FALLBACK_GRAY }}>视图加载中…</div>}><CalendarPanel
            invoke={invoke}
            onOpenNote={(nid) => {
              setSelectedId(nid);
              setView('notes');
            }}
          /></Suspense>
        ) : view === 'tags' ? (
          /* DK-2.5 标签面板 v1（聚合+AND/NOT 组合过滤——写通路复用 set_note_tags） */
          <Suspense fallback={<div style={{ padding: 24, color: FALLBACK_GRAY }}>视图加载中…</div>}><TagView
            invoke={invoke}
            onOpenNote={(nid) => {
              setSelectedId(nid);
              setView('notes');
            }}
          /></Suspense>
        ) : view === 'trash' ? (
          /* DK-02 S1 回收站视图（Alpha UI 切片；core 面 Bravo f175692） */
          <Suspense fallback={<div style={{ padding: 24, color: FALLBACK_GRAY }}>视图加载中…</div>}><TrashView invoke={invoke} /></Suspense>
        ) : view === 'liquify' ? (
          /* DK-10 两段式提交审查视图（铁律：AI 不得静默写入——用户逐 op 勾选） */
          <Suspense fallback={<div style={{ padding: 24, color: FALLBACK_GRAY }}>视图加载中…</div>}><LiquifyReview invoke={invoke} /></Suspense>
        ) : view === 'marketplace' ? (
          /* DK-15c：marketplace 徽章面（详情能力展示——列表页/权限切换另卡） */
          <Suspense fallback={<div style={{ padding: 24, color: FALLBACK_GRAY }}>视图加载中…</div>}><MarketplaceView pluginName="demo-plugin" granted={[]} /></Suspense>
        ) : view === 'plugins' ? (
          /* DK-市场卡：已安装插件管理（列表/卸载/invoke 冒烟——安装表单随市场下载器卡） */
          <Suspense fallback={<div style={{ padding: 24, color: FALLBACK_GRAY }}>视图加载中…</div>}><PluginsView invoke={invoke} /></Suspense>
        ) : view === 'collections' ? (
          /* G1-S3：数据库视图（表格 v1——集合 CRUD+行绑定+单元格编辑） */
          <Suspense fallback={<div style={{ padding: 24, color: FALLBACK_GRAY }}>视图加载中…</div>}><CollectionView invoke={invoke} onOpenNote={(id) => { setSelectedId(id); setView('notes'); }} /></Suspense>
        ) : view === 'agent' ? (
          /* DK-10 Agent 会话面板（15min 限时 + Kill-Switch + 审计链查看） */
          <AgentPanel invoke={invoke} />
        ) : view === 'today' ? (
          <main style={{ flex: 1, padding: tokens.spacing.lg }}>
            <h1 style={{ margin: `0 0 ${tokens.spacing.md}px`, fontSize: tokens.typography.title.size }}>
              今日视图
            </h1>
            <TodayDailyNote
              invoke={invoke}
              onOpenNote={(nid) => {
                setSelectedId(nid);
                setView('notes');
              }}
            />
            {stats ? (
              <div style={{ display: 'flex', gap: tokens.spacing.md }}>
                {(
                  [
                    ['进行中', stats.active, tokens.color.warning],
                    ['已完成', stats.done, tokens.color.success],
                    ['今日到期', stats.due_today, tokens.color.danger],
                  ] as const
                ).map(([label, n, c]) => (
                  <div
                    key={label}
                    style={{
                      background: tokens.color.bgSurface,
                      border: '1px solid rgba(255,255,255,0.08)',
                      borderRadius: tokens.radius.lg,
                      padding: tokens.spacing.md,
                      minWidth: 120,
                    }}
                  >
                    <div style={{ fontSize: 28, fontWeight: 700, color: c }}>{n}</div>
                    <div style={{ fontSize: tokens.typography.caption.size, color: tokens.color.textSecondary }}>
                      {label}（图标+文字双载体）
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ color: tokens.color.textSecondary }}>统计加载中…</p>
            )}
            <TodayTaskRows
              invoke={invoke}
              onOpenNote={(noteId) => {
                setSelectedId(noteId);
                setView('notes');
              }}
            />
            <FocusPomodoro invoke={invoke} />
            <WeeklyReview invoke={invoke} />
            <ReviewEntryCard invoke={invoke} onOpen={() => setReviewOpen(true)} />
          </main>
        ) : (
          /* DK-3.1：编辑器 + 右侧常驻信息面板（反链/图谱/待办——可关，
             selectedId 变化联动；面板开关状态 sessionStorage 记忆） */
          <div style={{ flex: 1, display: 'flex', minWidth: 0 }}>
            <EditorPane
              note={content}
              loading={loading}
              invoke={invoke}
              focusMode={focusMode}
              setFocusMode={setFocusMode}
              onSelect={(id) => {
                setSelectedId(id);
                setView('notes');
              }}
              onSelectFolder={(id) => {
                setSelectedId(id);
                setView('notes');
              }}
              persist={{
                loadSnapshot: data.getSnapshot,
                saveSnapshot: data.saveSnapshot,
                saveContent: data.saveContent,
              }}
            />
            {selectedId && sidePanelOpen && (
              <>
              {/* DK-3.1v2：拖拽热区（4px，钳制 [220,480]）——document 级监听
                  防 mousemove 漏事件；拖动中 userSelect:none 防编辑态选中干扰；
                  mouseup 落 localStorage（双写面同开关——迁移期兜底） */}
              <div
                aria-hidden="true"
                style={{
                  width: 4,
                  flexShrink: 0,
                  cursor: 'col-resize',
                  background: 'transparent',
                }}
                onMouseDown={(e) => {
                  e.preventDefault();
                  const startX = e.clientX;
                  const startW = sidePanelWidth;
                  let lastW = startW;
                  const onMove = (ev: MouseEvent) => {
                    lastW = Math.min(480, Math.max(220, startW + (startX - ev.clientX)));
                    setSidePanelWidth(lastW);
                  };
                  const onUp = () => {
                    document.removeEventListener('mousemove', onMove);
                    document.removeEventListener('mouseup', onUp);
                    document.body.style.userSelect = '';
                    try {
                      localStorage.setItem('aurora.sidePanelWidth', String(lastW));
                    } catch { /* 存储不可用忽略 */ }
                  };
                  document.addEventListener('mousemove', onMove);
                  document.addEventListener('mouseup', onUp);
                  document.body.style.userSelect = 'none';
                }}
              />
              <aside
                style={{
                  width: sidePanelWidth,
                  flexShrink: 0,
                  borderLeft: '1px solid rgba(255,255,255,0.08)',
                  padding: tokens.spacing.sm,
                  minHeight: 0,
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    aria-label="关闭信息面板"
                    title="关闭信息面板"
                    onClick={() => {
                      setSidePanelOpen(false);
                      try {
                        localStorage.setItem('aurora.sidePanel', '0');
                        sessionStorage.setItem('aurora.sidePanel', '0');
                      } catch { /* 存储不可用忽略 */ }
                    }}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: tokens.color.textSecondary,
                      cursor: 'pointer',
                      fontSize: 14,
                      padding: '2px 6px',
                    }}
                  >
                    ×
                  </button>
                </div>
                <InfoPanelTabs
                  invoke={invoke}
                  noteId={selectedId}
                  currentContent={content?.content ?? ''}
                  onSelect={(id) => {
                    setSelectedId(id);
                    setView('notes');
                  }}
                />
              </aside>
              </>
            )}
          </div>
        )}
      </div>
      {shortcutSettingsOpen && (
        <ShortcutSettings invoke={invoke} onClose={() => setShortcutSettingsOpen(false)} />
      )}
      {pairOpen && invoke && (
        <PairDialog invoke={invoke} onClose={() => setPairOpen(false)} />
      )}
      {reviewOpen && invoke && (
        <ReviewPanel invoke={invoke} onClose={() => setReviewOpen(false)} />
      )}
      {quickCapOpen && invoke && (
        <QuickCapture invoke={invoke} onClose={() => setQuickCapOpen(false)} />
      )}
      <StatusBar mode={mode} stats={stats} />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        searchNotes={searchNotes}
        searchWarnings={searchWarnings}
        onQuery={runSearch}
        openNote={openNoteId}
        items={[...builtins, ...recentItems, ...results]}
        recentCommands={recentCommands}
        onExecuted={(item) => recordPaletteExec(item.id)}
        onGlobalSearch={(q) => {
          /* C-06: 无结果全局搜索入口——跳搜索视图预填（palette 语义重试面） */
          window.dispatchEvent(new CustomEvent('aurora:search-jump', { detail: { query: q } }));
          setPaletteOpen(false);
        }}
      />
      {/* A-11: 主题设置面板（白名单 12 项+预设+对比度硬约束+导入导出） */}
      {themePanelOpen && (
        <div
          role="dialog"
          aria-label="主题设置"
          style={{
            position: 'fixed', inset: 0, zIndex: 300,
            background: 'rgba(0,0,0,0.55)', display: 'flex',
            alignItems: 'center', justifyContent: 'center',
          }}
          onClick={(e) => { if (e.target === e.currentTarget) setThemePanelOpen(false); }}
        >
          <div
            style={{
              width: 'min(680px, 92vw)', maxHeight: '84vh', overflowY: 'auto',
              background: tokens.color.bgElevated, borderRadius: tokens.radius.lg,
              padding: tokens.spacing.xl, display: 'flex', flexDirection: 'column', gap: tokens.spacing.md,
              border: '1px solid rgba(255,255,255,0.1)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0, fontSize: tokens.typography.heading.size }}>🎨 主题设置（白名单 {THEME_WHITELIST.length} 项）</h2>
              <button onClick={() => setThemePanelOpen(false)} aria-label="关闭" style={{ background: 'transparent', border: 'none', color: tokens.color.textSecondary, cursor: 'pointer', fontSize: 18 }}>✕</button>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {THEME_PRESETS.map((p) => (
                <button
                  key={p.name}
                  onClick={() => { if (tryApplyTheme(p.overrides as Record<string, string>)) { setCustomTheme(p.overrides as Record<string, string>); } }}
                  aria-label={`应用预设 ${p.name}`}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer',
                    fontSize: 12, padding: '4px 12px', borderRadius: 999,
                    border: '1px solid rgba(255,255,255,0.14)', background: 'transparent', color: tokens.color.textPrimary,
                  }}
                >
                  <span style={{
                    width: 14, height: 14, borderRadius: 4, display: 'inline-block',
                    border: '1px solid rgba(255,255,255,0.2)',
                    background: `linear-gradient(135deg, ${(p.overrides.bgBase ?? THEME_DEFAULTS.bgBase)} 50%, ${(p.overrides.primary ?? THEME_DEFAULTS.primary)} 50%)`,
                  }} />
                  {p.name}
                </button>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 6 }}>
              {THEME_WHITELIST.map((k: ThemeTokenKey) => (
                <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: tokens.color.textPrimary }}>
                  <input
                    type="color"
                    aria-label={`自定义 ${k}`}
                    value={(customTheme[k] ?? THEME_DEFAULTS[k]) as string}
                    onChange={(e) => setCustomTheme((t) => ({ ...t, [k]: e.target.value }))}
                  />
                  <span style={{ opacity: 0.85 }}>{k}</span>
                </label>
              ))}
            </div>
            {themeErrs.length > 0 && (
              <div role="alert" style={{ color: tokens.color.danger, fontSize: 12, whiteSpace: 'pre-wrap' }}>
                {themeErrs.join('\n')}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                onClick={() => { if (tryApplyTheme(customTheme)) { /* 应用成功 */ } }}
                style={{ fontSize: 12, padding: '6px 16px', borderRadius: 6, cursor: 'pointer', border: '1px solid rgba(88,166,255,0.4)', background: 'rgba(88,166,255,0.12)', color: tokens.color.primaryBright }}
              >
                应用（对比度校验）
              </button>
              <button
                onClick={() => {
                  clearTheme();
                  setCustomTheme({});
                  setThemeErrs([]);
                  void invoke?.('cmd_theme_set', { theme: {} }).catch(() => undefined);
                }}
                style={{ fontSize: 12, padding: '6px 16px', borderRadius: 6, cursor: 'pointer', border: '1px solid rgba(255,255,255,0.14)', background: 'transparent', color: tokens.color.textSecondary }}
              >
                恢复默认
              </button>
              <button
                onClick={() => {
                  const json = exportThemeJSON(customTheme as Partial<Record<ThemeTokenKey, string>>);
                  void navigator.clipboard?.writeText(json).catch(() => undefined);
                  void dialog.input({ title: '主题 JSON', label: '已尝试复制到剪贴板（input 可手动复制）：', initial: json, multiline: true });
                }}
                style={{ fontSize: 12, padding: '6px 16px', borderRadius: 6, cursor: 'pointer', border: '1px solid rgba(255,255,255,0.14)', background: 'transparent', color: tokens.color.textSecondary }}
              >
                导出 JSON
              </button>
              <button
                onClick={() => {
                  void dialog.input({ title: '导入主题', label: '粘贴主题 JSON:', multiline: true }).then((raw) => {
                  if (!raw) return;
                  const r = importThemeJSON(raw);
                  if (r.overrides) {
                    if (tryApplyTheme(r.overrides as Record<string, string>)) {
                      setCustomTheme(r.overrides as Record<string, string>);
                    }
                  } else {
                    setThemeErrs(r.errors);
                  }
                  });
                }}
                style={{ fontSize: 12, padding: '6px 16px', borderRadius: 6, cursor: 'pointer', border: '1px solid rgba(255,255,255,0.14)', background: 'transparent', color: tokens.color.textSecondary }}
              >
                导入 JSON
              </button>
            </div>
            <div style={{ fontSize: 11, color: tokens.color.textDisabled }}>
              安全纪律: 仅白名单 {THEME_WHITELIST.length} 项令牌可覆盖（其余锁定）;对比度 ≥4.5:1 硬约束;零 CSS 字符串注入。
            </div>
          </div>
        </div>
      )}
      {/* DK-48：同步两面板（独立浮层组件；onChanged 联动 badge 刷新） */}
      {queuePanelOpen && invoke && (
        <QueuePanel
          invoke={invoke}
          onClose={() => setQueuePanelOpen(false)}
          onChanged={refreshSyncStatus}
        />
      )}
      {conflictPanelOpen && invoke && (
        <ConflictReviewPanel
          invoke={invoke}
          onClose={() => setConflictPanelOpen(false)}
          onChanged={refreshSyncStatus}
        />
      )}
      {/* C-05: 命令式对话框唯一挂载点（confirm/prompt/info 全经此呈现） */}
      <DialogHost />
    </div>
  );
}
