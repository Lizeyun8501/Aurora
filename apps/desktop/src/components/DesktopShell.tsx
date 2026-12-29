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
import React, { useCallback, useEffect, useMemo, useState, Suspense } from 'react';
import tokens from '../design/tokens';
import {
  THEME_WHITELIST, THEME_DEFAULTS, THEME_PRESETS,
  validateTheme, applyTheme, clearTheme, exportThemeJSON, importThemeJSON,
  type ThemeTokenKey,
  DialogHost, shellGridColumns, contentGridColumns } from '@aurora/ui-components';
import { dialog } from '@aurora/ui-components'; // A-11: 主题 VM（白名单+对比度——双端同源）+C-05 DialogHost

import CommandPalette, { type PaletteItem } from './CommandPalette';
import { AgentPanel, FocusPomodoro, ReviewEntryCard, WeeklyReview } from './ShellAgentReview';
import { TodayTaskRows } from './ShellToday';
import { Sidebar } from './ShellSidebar';
import { EditorPane } from './ShellEditorPane';
import { InfoPanelTabs } from './ShellInfoPanels';
import ImportWizard from './ImportWizard';
// B-02 切片四: 重视图 React.lazy（首屏 bundle 只载 Shell+notes/today——
// 按需 chunk;Suspense 兜底占位零闪烁——纯加载策略,零行为变化）
const CanvasView = React.lazy(() => import('./CanvasView'));
const TrashView = React.lazy(() => import('./TrashView'));
const SmartFolderView = React.lazy(() => import('./SmartFolderView'));
const TodoView = React.lazy(() => import('./TodoView'));
const CalendarPanel = React.lazy(() => import('./CalendarPanel')); // A-08: 桌面日历视图（双端对称）
const TagView = React.lazy(() => import('./TagView'));
import ShortcutSettings from './ShortcutSettings';
import AICloudKeyModal from './AICloudKeyModal';
import AICloudEndpointModal from './AICloudEndpointModal';
import AICloudStrategyModal from './AICloudStrategyModal';
import { DEFAULT_SHORTCUTS, comboMatches, type ShortcutTable } from '../shortcuts';
import TodayDailyNote from './TodayDailyNote';
const LiquifyReview = React.lazy(() => import('./LiquifyReview'));
import PairDialog from './PairDialog';
import QuickCapture, { useQuickCaptureEvent } from './QuickCapture';
import ReviewPanel from './ReviewPanel';
const CollectionView = React.lazy(() => import('./CollectionView'));
// DK-48 同步体验三组件（badge 常驻 + 两面板浮层；数据面只读消费）
import SyncStatusBadge from './SyncStatusBadge';
import QueuePanel from './QueuePanel';
import ConflictReviewPanel from './ConflictReviewPanel';
const MarketplaceView = React.lazy(() => import('./MarketplaceView'));
const PluginsView = React.lazy(() => import('./PluginsView'));
/* F-08 段②: 全局搜索视图（lazy——徽章+双模式+降级态;jump 预填） */
const SearchView = React.lazy(() => import('./SearchView'));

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
export interface NoteTreeNode extends TreeNodeFlat {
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
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// ADR-006（B-03）: 令牌纪律——专属扩展色常量化（非 tokens 12 键的语义域;
// 禁新增裸 hex——ADR §5）
export const HOTKEY_VIOLET = tokens.color.accentViolet; // U-01①: ReviewEntryCard 跨文件共享
export const HOTKEY_INK = tokens.color.fgOnAccent; // U-01①: 快捷键底墨水（ShellAgentReview 共享）
export const FALLBACK_GRAY = tokens.color.fgFallbackGray;
export const ON_PRIMARY_INK = tokens.color.fgOnPrimary; // U-01③: ShellSidebar 共享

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
  | 'calendar' // A-08: 桌面日历视图
  | 'search'; // F-08 段②: 全局搜索视图（palette jump 落地真页面）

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
export function useDataBridge(invoke: InvokeFn | null) {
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

export const SIDEBAR_W = 248; // U-01③: ShellSidebar 共享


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
        borderTop: '1px solid rgba(255,255,255,0.08)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
        fontSize: tokens.typography.caption.size,
        color: tokens.color.fgSecondary,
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
  /* F-08 段②: 全局搜索跳入（palette「进入全局搜索」→ 真页面;预填串随 jump 携带） */
  const [searchJumpQuery, setSearchJumpQuery] = useState('');
  useEffect(() => {
    const onJump = (e: Event) => {
      const q = ((e as CustomEvent).detail?.query as string) ?? '';
      setSearchJumpQuery(q);
      setView('search');
    };
    window.addEventListener('aurora:search-jump', onJump);
    return () => window.removeEventListener('aurora:search-jump', onJump);
  }, []);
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
  const [aiKeyOpen, setAiKeyOpen] = useState(false); // V29-#1 3b: 云 AI 密钥 modal
  const [aiEpOpen, setAiEpOpen] = useState(false); // V31-#1 段③: 云 AI 端点 modal
  const [aiStOpen, setAiStOpen] = useState(false); // V32-#1 段③: 云 AI 策略 modal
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
        id: 'global-search',
        title: '全局搜索（混合检索——关键词+语义 RRF）',
        run: () => {
          /* F-08: 正向入口（jump 预填链外）——空串起手,SearchView 聚焦输入框 */
          setSearchJumpQuery('');
          setView('search');
        },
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
        kind: 'setting' as const,
        id: 'ai-cloud-key',
        title: '云 AI 密钥（设置）',
        run: () => setAiKeyOpen(true),
      },
      {
        kind: 'setting' as const,
        id: 'ai-cloud-endpoint',
        title: '云 AI 端点（设置）',
        run: () => setAiEpOpen(true),
      },
      {
        kind: 'setting' as const,
        id: 'ai-cloud-strategy',
        title: '云 AI 策略（设置）',
        run: () => setAiStOpen(true),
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
        color: tokens.color.fgPrimary,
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
          borderBottom: '1px solid rgba(255,255,255,0.08)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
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
            border: '1px solid rgba(255,255,255,0.10)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
            borderRadius: tokens.radius.md,
            padding: `${tokens.spacing.sm + 2}px ${tokens.spacing.md}px`,
            color: tokens.color.fgPrimary,
            fontSize: tokens.typography.body.size,
            outline: 'none',
          }}
        />
        {view === 'today' && stats && (
          <span style={{ fontSize: tokens.typography.caption.size, color: tokens.color.fgSecondary }}>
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
      <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: shellGridColumns() }}>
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
          <div role="status" style={{ position: 'fixed', bottom: 60, left: '50%', transform: 'translateX(-50%)', zIndex: 1200, background: tokens.color.bgElevated, color: tokens.color.fgPrimary, padding: '8px 16px', borderRadius: tokens.radius.md, boxShadow: '0 8px 24px rgba(0,0,0,0.4)', fontSize: tokens.typography.caption.size + 1 }}> /* u02-allow: 黑色系阴影 alpha */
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
              background: 'rgba(0,0,0,0.45)', /* u02-allow: 黑色系阴影 alpha */
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 60,
            }}
          >
            <div
              style={{
                background: tokens.color.bgElevated,
                border: '1px solid rgba(255,255,255,0.14)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.lg,
                display: 'flex',
                flexDirection: 'column',
                gap: tokens.spacing.sm,
                minWidth: 320,
              }}
            >
              <p style={{ margin: 0, fontSize: tokens.typography.heading.size, color: tokens.color.fgPrimary }}>
                将导出 {exportAll.count} 篇为明文 Markdown（不含附件/trash 排除）
              </p>
              <p style={{ margin: 0, fontSize: tokens.typography.caption.size, color: tokens.color.fgSecondary }}>
                明文出库=用户显式行为；重名自动去重；锁定篇解密失败项跳过（诚实计数）
              </p>
              {exportAllMsg !== null && (
                <p style={{ margin: 0, fontSize: tokens.typography.caption.size, color: tokens.color.fgSecondary }}>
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
                    background: tokens.color.accentPrimary,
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
        ) : view === 'search' ? (
          /* F-08 段②: 全局搜索——cmd_search_advanced 同源（A-09 链）;徽章三态+
             双模式切换+降级态（hybrid 不可达→显式回退 BM25）;palette jump 预填。 */
          <Suspense fallback={<div style={{ padding: 24, color: FALLBACK_GRAY }}>视图加载中…</div>}><SearchView
            invoke={invoke}
            openNote={(nid) => {
              setSelectedId(nid);
              setView('notes');
            }}
            initialQuery={searchJumpQuery}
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
                    ['进行中', stats.active, tokens.color.semanticWarning],
                    ['已完成', stats.done, tokens.color.semanticSuccess],
                    ['今日到期', stats.due_today, tokens.color.semanticDanger],
                  ] as const
                ).map(([label, n, c]) => (
                  <div
                    key={label}
                    style={{
                      background: tokens.color.bgSurface,
                      border: '1px solid rgba(255,255,255,0.08)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
                      borderRadius: tokens.radius.lg,
                      padding: tokens.spacing.md,
                      minWidth: 120,
                    }}
                  >
                    <div style={{ fontSize: 28, fontWeight: 700, color: c }}>{n}</div>
                    <div style={{ fontSize: tokens.typography.caption.size, color: tokens.color.fgSecondary }}>
                      {label}（图标+文字双载体）
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ color: tokens.color.fgSecondary }}>统计加载中…</p>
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
          <div style={{ flex: 1, minWidth: 0, display: 'grid', gridTemplateColumns: contentGridColumns(sidePanelOpen) }}>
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
                  borderLeft: '1px solid rgba(255,255,255,0.08)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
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
                      color: tokens.color.fgSecondary,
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
      {aiKeyOpen && <AICloudKeyModal invoke={invoke} onClose={() => setAiKeyOpen(false)} />}
      {aiEpOpen && <AICloudEndpointModal invoke={invoke} onClose={() => setAiEpOpen(false)} />}
      {aiStOpen && <AICloudStrategyModal invoke={invoke} onClose={() => setAiStOpen(false)} />}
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
            background: 'rgba(0,0,0,0.55)', display: 'flex', /* u02-allow: 黑色系阴影 alpha */
            alignItems: 'center', justifyContent: 'center',
          }}
          onClick={(e) => { if (e.target === e.currentTarget) setThemePanelOpen(false); }}
        >
          <div
            style={{
              width: 'min(680px, 92vw)', maxHeight: '84vh', overflowY: 'auto',
              background: tokens.color.bgElevated, borderRadius: tokens.radius.lg,
              padding: tokens.spacing.xl, display: 'flex', flexDirection: 'column', gap: tokens.spacing.md,
              border: '1px solid rgba(255,255,255,0.1)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0, fontSize: tokens.typography.heading.size }}>🎨 主题设置（白名单 {THEME_WHITELIST.length} 项）</h2>
              <button onClick={() => setThemePanelOpen(false)} aria-label="关闭" style={{ background: 'transparent', border: 'none', color: tokens.color.fgSecondary, cursor: 'pointer', fontSize: 18 }}>✕</button>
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
                    border: '1px solid rgba(255,255,255,0.14)', background: 'transparent', color: tokens.color.fgPrimary, /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
                  }}
                >
                  <span style={{
                    width: 14, height: 14, borderRadius: 4, display: 'inline-block',
                    border: '1px solid rgba(255,255,255,0.2)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
                    background: `linear-gradient(135deg, ${(p.overrides.bgBase ?? THEME_DEFAULTS.bgBase)} 50%, ${(p.overrides.accentPrimary ?? THEME_DEFAULTS.accentPrimary)} 50%)`,
                  }} />
                  {p.name}
                </button>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 6 }}>
              {THEME_WHITELIST.map((k: ThemeTokenKey) => (
                <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: tokens.color.fgPrimary }}>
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
              <div role="alert" style={{ color: tokens.color.semanticDanger, fontSize: 12, whiteSpace: 'pre-wrap' }}>
                {themeErrs.join('\n')}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                onClick={() => { if (tryApplyTheme(customTheme)) { /* 应用成功 */ } }}
                style={{ fontSize: 12, padding: '6px 16px', borderRadius: 6, cursor: 'pointer', border: '1px solid rgba(88,166,255,0.4)', background: 'rgba(88,166,255,0.12)', color: tokens.color.accentPrimaryBright }} /* u02-allow: 链接蓝系 alpha */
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
                style={{ fontSize: 12, padding: '6px 16px', borderRadius: 6, cursor: 'pointer', border: '1px solid rgba(255,255,255,0.14)', background: 'transparent', color: tokens.color.fgSecondary }} /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
              >
                恢复默认
              </button>
              <button
                onClick={() => {
                  const json = exportThemeJSON(customTheme as Partial<Record<ThemeTokenKey, string>>);
                  void navigator.clipboard?.writeText(json).catch(() => undefined);
                  void dialog.input({ title: '主题 JSON', label: '已尝试复制到剪贴板（input 可手动复制）：', initial: json, multiline: true });
                }}
                style={{ fontSize: 12, padding: '6px 16px', borderRadius: 6, cursor: 'pointer', border: '1px solid rgba(255,255,255,0.14)', background: 'transparent', color: tokens.color.fgSecondary }} /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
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
                style={{ fontSize: 12, padding: '6px 16px', borderRadius: 6, cursor: 'pointer', border: '1px solid rgba(255,255,255,0.14)', background: 'transparent', color: tokens.color.fgSecondary }} /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
              >
                导入 JSON
              </button>
            </div>
            <div style={{ fontSize: 11, color: tokens.color.fgDisabled }}>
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
