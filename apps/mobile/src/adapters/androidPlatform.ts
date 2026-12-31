/**
 * Android WebView 平台适配器 — V19 §36.3 正式方案。
 *
 * 数据链路: React → window.AndroidBridge (@JavascriptInterface)
 *         → Java UniffiAppCore → JNI → Rust aurora-mobile-ffi → Core
 *
 * 当运行在浏览器（开发预览）时自动降级为 localStorage mock。
 */

/** V29-#5②: 笔记加密级别设置结果（JSON 桥契约——Err 原文透传）。 */
export interface NoteEncryptionResult {
  ok: boolean;
  err?: string;
}

/** V30-#2 段③: 云端 AI key 状态（desktop CloudKeyStatus snake_case 同契约——
 *  masked=末 4 位掩码;alg=密封算法/降级标识;active=云端 provider 现挂）。 */
export interface CloudKeyStatus {
  has_key: boolean;
  alg: string;
  masked: string;
  active: boolean;
}

/** V30-#2 段③: key 状态读取结果（Err 原文透传——「密钥已存但读取失败」等）。 */
export interface CloudKeyStatusResult {
  ok: boolean;
  status?: CloudKeyStatus;
  err?: string;
}

/** V31-#1 段③: 云端端点（desktop CloudEndpoint snake_case 同契约——有效值,
 *  缺省回填 api.openai.com/v1 + gpt-4o-mini;is_default 对=该字段未自定义）。 */
export interface CloudEndpoint {
  base_url: string;
  model: string;
  base_url_is_default: boolean;
  model_is_default: boolean;
}

export interface CloudEndpointResult {
  ok: boolean;
  endpoint?: CloudEndpoint;
  err?: string;
}

/** V32-#1 段③: AI 策略读结果（策略串 snake_case 三值——契约=shared AiStrategy/parseAiStrategy）。 */
export interface AiStrategyResult {
  ok: boolean;
  strategy?: string;
  err?: string;
}

/** V32-#3: 类型/文案下沉 shared AICloudEndpointPanel——此处再导出（mobile 既有 import 零改,双端同源）。
 *  re-export 不引入本地绑定——本文件消费 CloudEndpointTest 须另 import（tsc TS2304 抓出）。 */
import { DEFAULT_CLOUD_BASE_URL, DEFAULT_CLOUD_MODEL, type CloudEndpointTest } from '@aurora/ui-components';
export { testResultLine, DEFAULT_CLOUD_BASE_URL, DEFAULT_CLOUD_MODEL, type CloudEndpointTest } from '@aurora/ui-components';

export interface NoteSummary {
  id: string;
  /** JNI 侧同义别名（MobileApp 目录树消费 note_id 字段名） */
  note_id: string;
  title: string;
  updatedAt: string;

  /** DK-07: 笔记加密级别（"none" | "aes256gcm"） */
  encryption: string;}

export interface SearchResult {
  noteId: string;
  title: string;
  snippet: string;
  score: number;
}

/** DK-02 尾回收站 S2：回收站条目（MainActivity JSON 字段 camelCase）。 */
export interface TrashedNoteDto {
  noteId: string;
  title: string;
  deletedAtMs: number;
  originPath: string | null;
}

/** DK-CALENDAR-02: 日程事件（与 entity Event JSON 同构——snake_case；
 * start/end=RFC3339 UTC 字符串;repeat 03 卡消费）。 */
export interface CalEvent {
  id: string;
  title: string;
  start: string;
  end: string | null;
  all_day: boolean;
  location: string | null;
  note_id: string | null;
  color: number;
  /** 03: 重复规则（None=单次）。 */
  repeat?: {
    freq: 'daily' | 'weekly' | 'monthly' | 'yearly';
    interval: number;
    until: string | null;
    by_weekday?: number[] | null;
    day_of_month?: number | null;
    count?: number | null;
    lunar_month?: number | null;
    lunar_day?: number | null;
  } | null;
  /** 04: 提醒规则（方案 B 裁决 10-30——多档;None/空=不提醒。
   * alarm_level: 0=通知 1=闹钟级。调度全原生 ReminderScheduler
   * （AlarmManager——杀进程可响）;本层只透传。 */
  reminders?: ReminderSetting[] | null;
}

/** CALENDAR-04: 单档提醒（offset_min 相对 start 提前分钟;0=准时）。 */
export interface ReminderSetting {
  offset_min: number;
  alarm_level: number;
}

interface AndroidBridge {
  // A-08: task 域 + CalendarVm（Java 壳 MainActivity.taskSync 等——双端对称）
  taskSync?(tasksJson: string): string;
  /** C-08 切读: VM 全量（真桥=core build_calendar_vm;桥缺则 platform 层
   *  mock 拼装同契约——localStorage 双源 snake 形,E2E 全链走切读后形态）。 */
  calendarVm?(): string;
  taskReschedule?(taskId: string, newDue: string): boolean;
  /** F-03: 依赖三方法（真桥字符串返回 "ok"/错误消息;get 返回 JSON 数组）。 */
  taskSetDependency?(taskId: string, dependsOn: string): string;
  taskRemoveDependency?(taskId: string, dependsOn: string): string;
  taskGetDependencies?(taskId: string): string;
  /** F-11: 插件市场（真桥=Marketplace 注册表;mock=localStorage
   *  aurora.plugins 条目同契约 snake 形——E2E 可造数）。列表/详情两面。 */
  marketplaceList?(): string;
  marketplaceGet?(id: string): string;
  /** F-01: 发布防护四命令（真桥=ShareCommands 两段式;mock=内存 map——
   *  E2E 可全链。intent→token 对象;commit(token)→ok/error;state/unpublish）。 */
  publishIntent?(noteId: string): string;
  publishCommit?(tokenJson: string): string;
  publishState?(noteId: string): string;
  publishUnpublish?(noteId: string): void;
  /** C-13: 附件 base64 通道（失败/未装配返空串——JSON DTO 契约同桌面）。 */
  readAttachmentBase64?(attachmentId: string, rangeStart: number, rangeLen: number): string;
  // A-09: 高级搜索（5 运算符+徽章面——与桌面 cmd_search_advanced 同源）
  /** F-08 段③: mode 可选（null/undefined=纯 BM25;"hybrid" 移动无向量建置→
   * Rust 侧降级 BM25+warnings 显式提示——向后兼容追加）。 */
  advancedSearch?(query: string, mode?: string): string;
  // C-02: NL 日期多词预览（chip 群——与桌面 cmd_preview_due_multi 同源;失败 "[]"）
  previewDueMulti?(text: string): string;
  // A-05: 块引用解析（status 三态 JSON——与桌面 cmd_resolve_block_ref 同源;anchor 空串=无锚点）
  resolveBlockRef?(noteId: string, anchor: string): string;
  // A-05: 面包屑（{id,title}[] JSON——core 单一递归源,双端共用 VM）
  breadcrumb?(noteId: string): string;
  // A-06: 消费挂起 intent 队列（系统分享/URL scheme——JSON 数组拉取）
  consumePendingIntents?(): string;
  // A-06: 分享图片 base64（WebView file:// 禁用——data URL 预览通道）
  readSharedImage?(path: string): string;
  // A-06: 小组件手动刷新（任务态变更即时推——DoD <1s 通道二）
  refreshWidget?(): void;
  // B-01: Agent 真实推理链（session 三+chat+liquify——桌面同源;chat Err=ERR: 前缀）
  agentSessionCreate?(): string | undefined; // 无桥 undefined（AgentView 短路=不伪造会话）
  agentSessionKill?(sessionId: string, reason: string): boolean;
  agentSessionStatus?(sessionId: string): string | undefined;
  agentChat?(sessionId: string, messagesJson: string): string | undefined;
  /** V33-#4（开工令 1c12205）: 上次 AI 调用元数据 JSON `{ok,provider,latency_ms,strategy,at_unix}` / `{ok:false,err}`。 */
  getAiLastMeta?(): string;
  aiLiquifyList?(): string;
  aiLiquifyCommit?(proposalId: string, selectedJson: string): string;
  // A-04: 书签四命令（与桌面 cmd_bookmark_* 同源;list 含死链 stale 态）
  bookmarkAdd?(bookmarkJson: string): string;
  bookmarkList?(): string;
  bookmarkRemove?(id: string): string;
  bookmarkReorder?(idsJson: string, titlePatch: string | null): string;
  init(dataDir: string): string;
  listNotes(): string;
  createNote(title: string): string;
  getNoteContent(noteId: string): string;
  /** V26 M2/DK-06: 周回顾汇总 JSON — (estimate/actual/deviation/tasks) */
  todayFocusSummary(): string;
  /** DK-07 S4 + V29-#5②: 笔记加密切换 — JSON 串 `{"ok":true}` /
   *  `{"ok":false,"err":"<原文>"}`（Java 壳 JSONObject 同形;非法级别/不存在/降级
   *  均 ok:false 带因——解析由 platform 层收口为 NoteEncryptionResult） */
  setNoteEncryption(noteId: string, level: string): string;
  /** V30-#2 段③: 云端 AI key 状态 JSON 串 `{has_key,alg,masked,active}`（desktop
   *  CloudKeyStatus snake_case 同契约）;读取失败 `{err}`;Java 壳 JSONObject 同形。 */
  getCloudApiKeyStatus(): string;
  /** V30-#2 段③: 设置/清（空串=清）云端 key——JSON `{"ok":true}` / `{"ok":false,"err"}`（热替换同会话生效）。 */
  setCloudApiKey(key: string): string;
  /** V31-#1 段③: 云端端点状态 JSON `{ok,base_url,model,base_url_is_default,model_is_default}`
   *  / `{ok:false,err}`（desktop CloudEndpoint snake_case 同契约）。 */
  getCloudEndpoint(): string;
  /** V31-#1 段③: 设置端点——**空串=回缺省**;JSON `{"ok":true}` / `{"ok":false,"err"}`。 */
  setCloudEndpoint(baseUrl: string, model: string): string;
  /** V32-#1 段③: AI 策略读 JSON `{ok,strategy}`（snake_case 三值）/ `{ok:false,err}`。 */
  getAiStrategy(): string;
  /** V32-#1 段③: 设置策略 JSON `{ok,strategy}` / `{ok:false,err}`（非法/降级 Err 在 core 侧）。 */
  setAiStrategy(strategy: string): string;
  /** V32-#2 段③: 端点测试连接 JSON `{ok,latency_ms,status,err}` / `{ok:false,err}`（空串=当前生效端点）。 */
  testCloudEndpoint(baseUrl: string, model: string): string;
  /** DK-08 §7.3: 仅 Wi-Fi 同步开关（未初始化/异常 = false 不限制） */
  getWifiOnly(): boolean;
  setWifiOnly(on: boolean): void;
  saveNoteContent(noteId: string, content: string): number;
  deleteNote(noteId: string): number;
  searchNotes(query: string): string;
  isFallback(): boolean;
  // ProseMirror + Loro 编辑器（V19 §35 DEV-009）
  getNoteSnapshot(noteId: string): string;
  saveNoteSnapshot(noteId: string, snapshotBase64: string): boolean;
  listSnapshots(noteId: string): string;
  getSnapshotContent(noteId: string, version: number): string | null;
  // P2P 同步（V19 §31 DEV-005 — iroh QUIC + NAT 穿透）
  startSyncEngine(): string;
  getSyncLocalAddr(): string;
  syncNote(peerAddrJson: string, noteId: string): string;
  startAcceptSync(noteId: string): boolean;
  closeSyncEngine(): void;
  // DK-49：移动端同步数据面七函数（JSON 透传，与桌面 DTO 同构）
  syncStatus(): string;
  queueList(): string;
  queueDrain(): string;
  conflictList(): string;
  conflictResolve(artifactId: string): boolean;
  conflictResolveSemantic(conflictId: string, resolution: string): boolean;
  // DK-02 尾回收站 S2（JSON 串惯例——searchNotes 同模式）
  listTrashed(): string;
  restoreNote(noteId: string): boolean;
  purgeNote(noteId: string): boolean;
  purgeExpired(days: number): number;
  // DK-CALENDAR-02: Event 四方法（JSON 串惯例）
  listEvents(): string;
  upsertEvent(eventJson: string): string;
  deleteEvent(eventId: string): boolean;
  queryEvents(fromMs: number, toMs: number): string;
  /** CALENDAR-04: 事件写后提醒重扫（AlarmManager 补注册;mock 无桥=空操作）。 */
  refreshReminders(): boolean;
  // ===== E25（TA 17:32）: 导出真文件——SAF 目录选取+默认位+写文件 =====
  /** 当前导出目录显示名（未选=默认 Download/AuroraExports）。 */
  getExportDirLabel(): string;
  /** 系统目录选取器（结果经 window.__onExportDirPicked 回推）。 */
  pickExportDir(): void;
  /** 清回默认目录。 */
  resetExportDir(): void;
  /** 真文件导出（自定义目录直写/默认 Download/兜底系统另存面板;回推 __onExportDone）。 */
  exportFile(filename: string, mime: string, text: string): void;
}

/** P2P 同步结果报告。 */
export interface P2pSyncReport {
  success: boolean;
  sentBytes: number;
  receivedBytes: number;
  remotePeer: string;
  error: string;
}

// ---------------------------------------------------------------------------
// DK-49：同步数据面 DTO（与桌面 SyncStatusDto/QueueItemDto/DrainReportDto/
// ConflictDto 逐字段同构 — DK-50 三组件移植的契约面）
// ---------------------------------------------------------------------------

/** 同步状态聚合（gate 三态：Allow / DeferUntilUnmetered / DeferUntilOnline）。 */
export interface SyncStatus {
  gate: string;
  wifi_only: boolean;
  queue_len: number;
  pending_artifacts: number;
  pending_semantic: number;
}

/** 离线队列条目。 */
export interface SyncQueueItem {
  id: string;
  doc_id: string;
  priority: number;
  attempts: number;
  created_at: string;
}

/** 补发结果报告（failed_docs 不可丢）。 */
export interface SyncDrainReport {
  synced_docs: number;
  failed_docs: string[];
  acked_items: number;
}

/** 待处理冲突行（kind: artifact=真冲突副本 / semantic=语义冲突）。 */
export interface SyncConflictItem {
  kind: 'artifact' | 'semantic';
  id: string;
  doc_id: string;
  summary: string;
  created_at: string;
}

declare global {
  interface Window {
    AndroidBridge?: AndroidBridge;
  }
}

function bridge(): AndroidBridge | undefined {
  return typeof window !== 'undefined' ? window.AndroidBridge : undefined;
}

/** F-03 mock: dep 图可达性（from 沿边能否到 target——环检测用）。 */
function reaches(deps: Record<string, string[]>, from: string, target: string, seen: Set<string>): boolean {
  if (from === target) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  for (const next of deps[from] ?? []) {
    if (reaches(deps, next, target, seen)) return true;
  }
  return false;
}

/** 是否运行在 Android WebView 内。 */
export function isAndroid(): boolean {
  return bridge() !== undefined;
}

// ---------------------------------------------------------------------------
// localStorage mock — 浏览器开发预览用
// ---------------------------------------------------------------------------

interface StoredNote {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
}

// DK-05M：无桥（file://）环境快照 mock —— 空 LoroDoc snapshot 常量（node loro-crdt export 生成）
const EMPTY_SNAPSHOT_B64 =
  'bG9ybwAAAAAAAAAAAAAAAFMuDPwAAy8AAABMT1JPAAAAAgB2dgAAAAEAAgDnYslsAQAAAAUAAAACAGZyAAIAdnbb2MnIFgAAAAAAAAAAAAAA';
const snapKey = (id: string) => `aurora.snap.${id}`;
const mockGetSnapshot = (id: string): string | null => {
  try {
    return localStorage.getItem(snapKey(id));
  } catch {
    return null;
  }
};
const mockSaveSnapshot = (id: string, b64: string): boolean => {
  try {
    localStorage.setItem(snapKey(id), b64);
    return true;
  } catch {
    return false;
  }
};

function mockNotes(): StoredNote[] {
  try {
    return JSON.parse(localStorage.getItem('aurora.notes') ?? '[]') as StoredNote[];
  } catch {
    return [];
  }
}

function mockSave(notes: StoredNote[]): void {
  localStorage.setItem('aurora.notes', JSON.stringify(notes));
}

// ---------------------------------------------------------------------------
// DK-49：同步数据面 mock 内存态 + 调用录制（DoD3 — 前端开发不依赖真机；
// 录制数组供测试断言「回放」，setMockSyncState 供场景注入）
// ---------------------------------------------------------------------------

interface MockSyncState {
  wifiOnly: boolean;
  queue: SyncQueueItem[];
  conflicts: SyncConflictItem[];
}

const mockSyncState: MockSyncState = { wifiOnly: false, queue: [], conflicts: [] };

/** mock 模式下 7 调用录制（method + args — 回放断言用）。 */
export const mockSyncCalls: Array<{ method: string; args?: unknown }> = [];

/** 测试/开发注入 mock 场景（覆盖内存态 — 不影响真机 bridge 路径）。 */
export function setMockSyncState(state: Partial<MockSyncState>): void {
  Object.assign(mockSyncState, state);
}

/** 清空录制并重置内存态（测试隔离用）。 */
export function resetMockSync(): void {
  mockSyncCalls.length = 0;
  mockSyncState.wifiOnly = false;
  mockSyncState.queue = [];
  mockSyncState.conflicts = [];
}

// ---------------------------------------------------------------------------
// 平台 API — 与 Rust CoreAPI 对齐 (V19 §36.3)
// ---------------------------------------------------------------------------

export const platform = {
  /**
   * C-13: 读附件（真桥→readAttachmentBase64 JSON;mock→localStorage
   * `aurora.attachments` 按 id 取——E2E mock 全链: 三类 MIME 预览可验）。
   * 失败空串→null（调用方按契约空态/错误条——禁静默假数据）。
   */
  readAttachment(
    attachmentId: string,
    range?: { start: number; len: number },
  ): { attachment_id: string; note_id: string; file_name: string; mime: string; size: number; data_base64: string; range: [number, number] | null } | null {
    const b = bridge();
    const rs = range ? Math.max(1, Math.floor(range.start)) : 0;
    const rl = range ? Math.max(1, Math.floor(range.len)) : 0;
    if (b?.readAttachmentBase64) {
      const raw = b.readAttachmentBase64(attachmentId, rs, rl);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    }
    // mock 路径: localStorage aurora.attachments = [{...dto}...]（base64 预置）
    try {
      const all = JSON.parse(localStorage.getItem('aurora.attachments') ?? '[]') as Array<{
        attachment_id: string; note_id: string; file_name: string; mime: string;
        size: number; data_base64: string;
      }>;
      const a = all.find((x) => x.attachment_id === attachmentId);
      if (!a) return null;
      let data = a.data_base64;
      let rng: [number, number] | null = null;
      if (range) {
        // base64 切片: 按字节解码后切片再编码（文本类预览按需取片）
        const bin = atob(a.data_base64);
        const start = Math.min(range.start, bin.length);
        const end = Math.min(start + range.len, bin.length);
        const slice = bin.slice(start, end);
        data = btoa(slice);
        rng = [start, slice.length];
      }
      return { ...a, data_base64: data, range: rng };
    } catch {
      return null;
    }
  },

  /** C-02: NL 日期多词预览（core due_parse_multi 同源;无桥/失败=[] 零 chip） */
  previewDueMulti(text: string): Array<{ due_ts: number; start: number; end: number; matched_text: string; human: string; semantic: string }> {
    const b = bridge();
    if (b?.previewDueMulti) {
      try {
        return JSON.parse(b.previewDueMulti(text)) as Array<{ due_ts: number; start: number; end: number; matched_text: string; human: string; semantic: string }>;
      } catch {
        return [];
      }
    }
    return []; // mock/无桥=零 chip（DoD: 界面干净——不用假数据占位）
  },

  init(dataDir: string): boolean {
    const b = bridge();
    if (b) return b.init(dataDir) === 'ok';
    return true; // mock 模式永远成功
  },

  isFallback(): boolean {
    return bridge()?.isFallback() ?? false;
  },

  /** DK-07 + V29-#5②: 设置笔记加密级别——JSON `{ok,err?}` 透传（Err 原文可达
   *  toast——此前 bool 吞原文致「锁定失败」泛化）;fail-closed 不变: 无桥/解析
   *  失败/非法级别均 `{ok:false}` 带因,永不抛到视图层。 */
  setNoteEncryption(noteId: string, level: 'none' | 'aes256gcm'): NoteEncryptionResult {
    const b = bridge();
    if (!b) return { ok: false, err: '无原生桥（预览/降级模式）' };
    try {
      const r = JSON.parse(b.setNoteEncryption(noteId, level)) as Partial<NoteEncryptionResult>;
      if (r && r.ok === true) return { ok: true };
      return { ok: false, err: typeof r?.err === 'string' && r.err ? r.err : '未知原因（桥返回缺 err）' };
    } catch (e) {
      return { ok: false, err: `桥调用失败：${e instanceof Error ? e.message : String(e)}` };
    }
  },

  /** V30-#2 段③: 云端 key 状态——真桥 JSON 透传（Leo 455bc28 实形: 顶层
   *  `{ok,has_key,alg|null,masked|null,active}` / `{ok:false,err}`——Err 原文）;
   *  mock 路径读 localStorage `aurora.ai_key`（vitest/E2E 可预置三态）;无桥/无 key=未配置。 */
  getCloudApiKeyStatus(): CloudKeyStatusResult {
    const b = bridge();
    if (b?.getCloudApiKeyStatus) {
      try {
        const r = JSON.parse(b.getCloudApiKeyStatus()) as Record<string, unknown>;
        if (!r || typeof r !== 'object') return { ok: false, err: '桥返回非对象' };
        if (r.ok === false || (typeof r.err === 'string' && r.err)) {
          return { ok: false, err: typeof r.err === 'string' && r.err ? r.err : '未知原因（桥返回缺 err）' };
        }
        return {
          ok: true,
          status: {
            has_key: r.has_key === true,
            alg: typeof r.alg === 'string' ? r.alg : '',
            masked: typeof r.masked === 'string' ? r.masked : '',
            active: r.active === true,
          },
        };
      } catch (e) {
        return { ok: false, err: `桥调用失败：${e instanceof Error ? e.message : String(e)}` };
      }
    }
    try {
      const k = localStorage.getItem('aurora.ai_key') ?? '';
      const alg = localStorage.getItem('aurora.ai_key_alg') ?? '';
      return {
        ok: true,
        status: { has_key: k.length > 0, alg, masked: k.length > 0 ? `••••${k.slice(-4)}` : '', active: k.length > 0 },
      };
    } catch {
      return { ok: true, status: { has_key: false, alg: '', masked: '', active: false } };
    }
  },

  /** V30-#2 段③: 设置/清云端 key（空串=清;热替换同会话生效）——JSON 透传;mock 路径
   *  写 localStorage `aurora.ai_key`。永不抛到视图层。 */
  setCloudApiKey(key: string): NoteEncryptionResult {
    const b = bridge();
    if (b?.setCloudApiKey) {
      try {
        const r = JSON.parse(b.setCloudApiKey(key)) as Partial<NoteEncryptionResult>;
        if (r && r.ok === true) return { ok: true };
        return { ok: false, err: typeof r?.err === 'string' && r.err ? r.err : '未知原因（桥返回缺 err）' };
      } catch (e) {
        return { ok: false, err: `桥调用失败：${e instanceof Error ? e.message : String(e)}` };
      }
    }
    try {
      if (key) {
        localStorage.setItem('aurora.ai_key', key);
        localStorage.setItem('aurora.ai_key_alg', 'dek-v1'); // Leo 455bc28 实值（DEK 保管库密封——非 mock 字样）
      } else {
        localStorage.removeItem('aurora.ai_key');
        localStorage.removeItem('aurora.ai_key_alg');
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, err: `存储失败：${e instanceof Error ? e.message : String(e)}` };
    }
  },

  /** V31-#1 段③: 云端端点——真桥 JSON 透传（Leo 段① 形: 顶层 ok+四字段平铺 /
   *  ok:false+err）;mock 读 localStorage `aurora.ai_endpoint`（缺省回填常量）。 */
  getCloudEndpoint(): CloudEndpointResult {
    const b = bridge();
    if (b?.getCloudEndpoint) {
      try {
        const r = JSON.parse(b.getCloudEndpoint()) as Record<string, unknown>;
        if (!r || typeof r !== 'object') return { ok: false, err: '桥返回非对象' };
        if (r.ok === false || (typeof r.err === 'string' && r.err)) {
          return { ok: false, err: typeof r.err === 'string' && r.err ? r.err : '未知原因（桥返回缺 err）' };
        }
        return {
          ok: true,
          endpoint: {
            base_url: typeof r.base_url === 'string' ? r.base_url : DEFAULT_CLOUD_BASE_URL,
            model: typeof r.model === 'string' ? r.model : DEFAULT_CLOUD_MODEL,
            base_url_is_default: r.base_url_is_default === true,
            model_is_default: r.model_is_default === true,
          },
        };
      } catch (e) {
        return { ok: false, err: `桥调用失败：${e instanceof Error ? e.message : String(e)}` };
      }
    }
    try {
      const bu = localStorage.getItem('aurora.ai_endpoint_base') ?? '';
      const mo = localStorage.getItem('aurora.ai_endpoint_model') ?? '';
      return {
        ok: true,
        endpoint: {
          base_url: bu || DEFAULT_CLOUD_BASE_URL,
          model: mo || DEFAULT_CLOUD_MODEL,
          base_url_is_default: !bu,
          model_is_default: !mo,
        },
      };
    } catch {
      return { ok: true, endpoint: { base_url: DEFAULT_CLOUD_BASE_URL, model: DEFAULT_CLOUD_MODEL, base_url_is_default: true, model_is_default: true } };
    }
  },

  /** V31-#1 段③: 设置端点（空串=回缺省——core 侧校验 https 前缀+热替换）;
   *  mock 写 localStorage。永不抛到视图层。 */
  setCloudEndpoint(baseUrl: string, model: string): NoteEncryptionResult {
    const b = bridge();
    if (b?.setCloudEndpoint) {
      try {
        const r = JSON.parse(b.setCloudEndpoint(baseUrl, model)) as Partial<NoteEncryptionResult>;
        if (r && r.ok === true) return { ok: true };
        return { ok: false, err: typeof r?.err === 'string' && r.err ? r.err : '未知原因（桥返回缺 err）' };
      } catch (e) {
        return { ok: false, err: `桥调用失败：${e instanceof Error ? e.message : String(e)}` };
      }
    }
    try {
      if (baseUrl) localStorage.setItem('aurora.ai_endpoint_base', baseUrl);
      else localStorage.removeItem('aurora.ai_endpoint_base');
      if (model) localStorage.setItem('aurora.ai_endpoint_model', model);
      else localStorage.removeItem('aurora.ai_endpoint_model');
      return { ok: true };
    } catch (e) {
      return { ok: false, err: `存储失败：${e instanceof Error ? e.message : String(e)}` };
    }
  },

  /** V32-#1 段③: AI 策略——真桥 JSON 透传（Leo 段① 形 `{ok,strategy}` / `{ok:false,err}`）;
   *  mock 读 localStorage `aurora.ai_strategy`（无值=缺省 local_first）。 */
  getAiStrategy(): AiStrategyResult {
    const b = bridge();
    if (b?.getAiStrategy) {
      try {
        const r = JSON.parse(b.getAiStrategy()) as Record<string, unknown>;
        if (!r || typeof r !== 'object') return { ok: false, err: '桥返回非对象' };
        if (r.ok === false || (typeof r.err === 'string' && r.err)) {
          return { ok: false, err: typeof r.err === 'string' && r.err ? r.err : '未知原因（桥返回缺 err）' };
        }
        if (typeof r.strategy !== 'string') return { ok: false, err: '桥返回缺 strategy' };
        return { ok: true, strategy: r.strategy };
      } catch (e) {
        return { ok: false, err: `桥调用失败：${e instanceof Error ? e.message : String(e)}` };
      }
    }
    try {
      return { ok: true, strategy: localStorage.getItem('aurora.ai_strategy') || 'local_first' };
    } catch {
      return { ok: true, strategy: 'local_first' };
    }
  },

  /** V32-#1 段③: 设置策略（非法值 Err 在 core 侧,未写）;mock 写 localStorage。永不抛视图层。 */
  setAiStrategy(strategy: string): AiStrategyResult {
    const b = bridge();
    if (b?.setAiStrategy) {
      try {
        const r = JSON.parse(b.setAiStrategy(strategy)) as Record<string, unknown>;
        if (r && r.ok === true) return { ok: true, strategy: typeof r.strategy === 'string' ? r.strategy : strategy };
        return { ok: false, err: typeof r?.err === 'string' && r.err ? r.err : '未知原因（桥返回缺 err）' };
      } catch (e) {
        return { ok: false, err: `桥调用失败：${e instanceof Error ? e.message : String(e)}` };
      }
    }
    try {
      localStorage.setItem('aurora.ai_strategy', strategy);
      return { ok: true, strategy };
    } catch (e) {
      return { ok: false, err: `存储失败：${e instanceof Error ? e.message : String(e)}` };
    }
  },

  /** V32-#2 段③: 端点测试——真桥 JSON 透传;mock 无网络——localStorage `aurora.ai_endpoint_test_mock`
   *  为 JSON 结果串（测可控）,缺省「失败 · 无响应 · mock 无网络」。 */
  testCloudEndpoint(baseUrl: string, model: string): CloudEndpointTest {
    const b = bridge();
    if (b?.testCloudEndpoint) {
      try {
        const r = JSON.parse(b.testCloudEndpoint(baseUrl, model)) as Record<string, unknown>;
        if (typeof r.ok === 'boolean') {
          return {
            ok: r.ok === true,
            latency_ms: typeof r.latency_ms === 'number' ? r.latency_ms : 0,
            status: typeof r.status === 'number' ? r.status : null,
            err: typeof r.err === 'string' ? r.err : null,
          };
        }
        return { ok: false, latency_ms: 0, status: null, err: typeof r?.err === 'string' && r.err ? r.err : '桥返回缺 ok' };
      } catch (e) {
        return { ok: false, latency_ms: 0, status: null, err: `桥调用失败：${e instanceof Error ? e.message : String(e)}` };
      }
    }
    try {
      const raw = localStorage.getItem('aurora.ai_endpoint_test_mock');
      if (raw) {
        const r = JSON.parse(raw) as CloudEndpointTest;
        return { ok: r.ok, latency_ms: r.latency_ms ?? 0, status: r.status ?? null, err: r.err ?? null };
      }
    } catch { /* fallthrough */ }
    return { ok: false, latency_ms: 0, status: null, err: 'mock 无网络' };
  },

  /** Agent 会话三法（B-01 期 AgentView 已消费、FFI/Java 壳/JS 桥三层齐——**本层从未实现=断链**
   *  12-30 V33-#1 测抓出: 真机 AgentView 永远「会话未建立」）。JSON 透传;无桥 undefined→
   *  AgentView `?.()` 短路=保持 idle 空态（不伪造会话/回复,B-01 红线）。
   *  session 形: `{id, deadline_secs}`;status 形: `{killed, expired, remaining_secs}`;chat 返
   *  纯文本或 `ERR:<kind>`。 */
  agentSessionCreate(): string | undefined {
    return bridge()?.agentSessionCreate?.();
  },
  agentSessionStatus(sessionId: string): string | undefined {
    return bridge()?.agentSessionStatus?.(sessionId);
  },
  agentChat(sessionId: string, messagesJson: string): string | undefined {
    return bridge()?.agentChat?.(sessionId, messagesJson);
  },

  /** V33-#4 段③: 上次调用元数据——真桥 JSON 透传;无桥读 localStorage `aurora.ai_last_meta`
   *  （测可控）;缺省 `{"ok":false,"err":"尚无 AI 调用"}`（如实——不伪造「云端」）。 */
  getAiLastMeta(): string {
    const b = bridge();
    if (b?.getAiLastMeta) {
      try { return b.getAiLastMeta(); } catch (e) {
        return JSON.stringify({ ok: false, err: `桥调用失败：${e instanceof Error ? e.message : String(e)}` });
      }
    }
    return localStorage.getItem('aurora.ai_last_meta') ?? JSON.stringify({ ok: false, err: '尚无 AI 调用' });
  },

  listNotes(): NoteSummary[] {
    const b = bridge();
    if (b) {
      try {
        // E28a 修: 桥 JSON 字段=id（Java 侧 o.put("id")）——as 直通致 note_id 缺失
        // （真机/桥 mock 双环境 NotesView.n.note_id=undefined→僵尸过滤误杀树+孤儿区全列）;
        // 显式映射 id→note_id（无桥 mock 路径既有惯例对齐）
        const raw = JSON.parse(b.listNotes()) as Array<{ id: string; title: string; updatedAt: number | string; encryption?: string }>;
        return raw.map((o) => ({ id: o.id, note_id: o.id, title: o.title, updatedAt: String(o.updatedAt), encryption: o.encryption ?? 'none' }));
      } catch {
        return [];
      }
    }
    return mockNotes().map(({ id, title, updatedAt }) => ({ id, note_id: id, title, updatedAt, encryption: 'none' }));
  },

  createNote(title: string): string | null {
    const b = bridge();
    if (b) {
      const id = b.createNote(title);
      return id || null;
    }
    const notes = mockNotes();
    const note: StoredNote = {
      id: `note-${Date.now()}`,
      title,
      content: '',
      updatedAt: new Date().toISOString(),
    };
    notes.unshift(note);
    mockSave(notes);
    mockSaveSnapshot(note.id, EMPTY_SNAPSHOT_B64); // DK-05M：新建笔记即建空快照（rich 模式使能）
    return note.id;
  },

  getNoteContent(noteId: string): string {
    const b = bridge();
    if (b) return b.getNoteContent(noteId) ?? '';
    return mockNotes().find((n) => n.id === noteId)?.content ?? '';
  },
  /** V26 M2/DK-06: 周回顾汇总（fallback 返回 null — UI 降级本地计算） */
  todayFocusSummary(): { estimate: number; actual: number; deviation: number | null; tasks: number } | null {
    const b = bridge();
    if (!b) return null;
    try {
      const o = JSON.parse(b.todayFocusSummary());
      if (typeof o.estimate === 'number' && typeof o.actual === 'number') return o;
      return null;
    } catch {
      return null;
    }
  },

  saveNoteContent(noteId: string, content: string): boolean {
    const b = bridge();
    if (b) return b.saveNoteContent(noteId, content) === 0;
    const notes = mockNotes();
    const n = notes.find((x) => x.id === noteId);
    if (n) {
      n.content = content;
      n.updatedAt = new Date().toISOString();
      mockSave(notes);
      return true;
    }
    return false;
  },

  deleteNote(noteId: string): boolean {
    const b = bridge();
    if (b) return b.deleteNote(noteId) === 0;
    // mock 软删快照（S2-B）: 恢复面保原 id/内容
    try {
      const n = mockNotes().find((x) => x.id === noteId);
      if (n) {
        const snaps = JSON.parse(localStorage.getItem('aurora.trashSnap') ?? '{}') as Record<string, { title: string; content: string; updatedAt: string }>;
        snaps[noteId] = { title: (n as { title?: string }).title ?? '', content: (n as { content?: string }).content ?? '', updatedAt: String(Date.now()) };
        localStorage.setItem('aurora.trashSnap', JSON.stringify(snaps));
      }
    } catch { /* 防御 */ }
    mockSave(mockNotes().filter((n) => n.id !== noteId));
    return true;
  },

  searchNotes(query: string): SearchResult[] {
    const b = bridge();
    if (b) {
      try {
        return JSON.parse(b.searchNotes(query)) as SearchResult[];
      } catch {
        return [];
      }
    }
    const q = query.toLowerCase();
    return mockNotes()
      .filter((n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q))
      .map((n) => ({
        noteId: n.id,
        title: n.title,
        snippet: n.content.slice(0, 80),
        score: 1,
      }));
  },

  // -------------------------------------------------------------------------
  // DK-08 §7.3 仅 Wi-Fi 同步 — mock 模式恒 false（不限制）+ 无操作
  // -------------------------------------------------------------------------

  getWifiOnly(): boolean {
    return bridge()?.getWifiOnly() ?? false;
  },

  setWifiOnly(on: boolean): void {
    try {
      bridge()?.setWifiOnly(on);
    } catch {
      // 浏览器 mock / 桥异常：静默无操作
    }
  },

  // -------------------------------------------------------------------------
  // DK-49：同步数据面七函数（bridge 优先 + mock 内存态降级 — 录制模式）
  // -------------------------------------------------------------------------

  /** 函数 1：同步状态聚合。桥异常/mock = 内存态聚合（gate=DeferUntilOnline）。 */
  syncStatus(): SyncStatus {
    const b = bridge();
    if (b) {
      try {
        return JSON.parse(b.syncStatus()) as SyncStatus;
      } catch {
        /* fallthrough to mock */
      }
    }
    mockSyncCalls.push({ method: 'syncStatus' });
    return {
      gate: 'DeferUntilOnline',
      wifi_only: mockSyncState.wifiOnly,
      queue_len: mockSyncState.queue.length,
      pending_artifacts: mockSyncState.conflicts.filter((c) => c.kind === 'artifact').length,
      pending_semantic: mockSyncState.conflicts.filter((c) => c.kind === 'semantic').length,
    };
  },

  /** 函数 2：离线队列明细。桥异常/mock = 内存队列。 */
  queueList(): SyncQueueItem[] {
    const b = bridge();
    if (b) {
      try {
        return JSON.parse(b.queueList()) as SyncQueueItem[];
      } catch {
        return [];
      }
    }
    mockSyncCalls.push({ method: 'queueList' });
    return [...mockSyncState.queue];
  },

  /** 函数 3：手动补发。桥错误返回 {error}；mock = 消耗内存队列出报告。 */
  queueDrain(): SyncDrainReport | { error: string } {
    const b = bridge();
    if (b) {
      try {
        return JSON.parse(b.queueDrain()) as SyncDrainReport | { error: string };
      } catch {
        return { error: 'queue drain failed' };
      }
    }
    mockSyncCalls.push({ method: 'queueDrain' });
    const report: SyncDrainReport = {
      synced_docs: mockSyncState.queue.length,
      failed_docs: [],
      acked_items: mockSyncState.queue.length,
    };
    mockSyncState.queue = [];
    return report;
  },

  /** 函数 4：待处理冲突合并视图。桥异常/mock = 内存冲突表。 */
  conflictList(): SyncConflictItem[] {
    const b = bridge();
    if (b) {
      try {
        return JSON.parse(b.conflictList()) as SyncConflictItem[];
      } catch {
        return [];
      }
    }
    mockSyncCalls.push({ method: 'conflictList' });
    return [...mockSyncState.conflicts];
  },

  /** 函数 5：真冲突副本闭环。桥失败/mock 未命中返回 false。 */
  conflictResolve(artifactId: string): boolean {
    const b = bridge();
    if (b) {
      try {
        return b.conflictResolve(artifactId) === true;
      } catch {
        return false;
      }
    }
    mockSyncCalls.push({ method: 'conflictResolve', args: artifactId });
    const before = mockSyncState.conflicts.length;
    mockSyncState.conflicts = mockSyncState.conflicts.filter(
      (c) => !(c.kind === 'artifact' && c.id === artifactId),
    );
    return mockSyncState.conflicts.length < before;
  },

  /** 函数 6：语义冲突解决。桥失败/mock 未命中返回 false。 */
  conflictResolveSemantic(conflictId: string, resolution: string): boolean {
    const b = bridge();
    if (b) {
      try {
        return b.conflictResolveSemantic(conflictId, resolution) === true;
      } catch {
        return false;
      }
    }
    mockSyncCalls.push({ method: 'conflictResolveSemantic', args: { conflictId, resolution } });
    const before = mockSyncState.conflicts.length;
    mockSyncState.conflicts = mockSyncState.conflicts.filter(
      (c) => !(c.kind === 'semantic' && c.id === conflictId),
    );
    return mockSyncState.conflicts.length < before;
  },

  // -------------------------------------------------------------------------
  // ProseMirror + Loro 编辑器（V19 §35 DEV-009）
  // -------------------------------------------------------------------------

  /** 获取笔记 Loro 快照（base64）。无桥/失败返回 null。 */
  getNoteSnapshot(noteId: string): string | null {
    const b = bridge()?.getNoteSnapshot(noteId);
    if (b !== undefined && b !== null) return b;
    return mockGetSnapshot(noteId); // DK-05M：无桥快照 mock（file:// rich 模式）
  },

  /** 保存 Loro 快照（base64，CRDT 合并语义）。 */
  saveNoteSnapshot(noteId: string, snapshotBase64: string): boolean {
    const b = bridge();
    if (b) return b.saveNoteSnapshot(noteId, snapshotBase64);
    return mockSaveSnapshot(noteId, snapshotBase64); // DK-05M：无桥快照 mock
  },

  listSnapshots(noteId: string): string {
    return bridge()?.listSnapshots(noteId) ?? '[]';
  },

  getSnapshotContent(noteId: string, version: number): string | null {
    return bridge()?.getSnapshotContent(noteId, version) ?? null;
  },

  // -------------------------------------------------------------------------
  // P2P 同步（V19 §31 DEV-005）— 仅 Android 桥可用；浏览器 mock 不支持
  // -------------------------------------------------------------------------

  /** 启动同步引擎，返回本机端点地址 JSON（null = 不可用/启动失败）。 */
  startSyncEngine(): string | null {
    return bridge()?.startSyncEngine() ?? null;
  },

  /** 获取本机端点地址 JSON。 */
  getSyncLocalAddr(): string | null {
    return bridge()?.getSyncLocalAddr() ?? null;
  },

  /** 与对端同步指定笔记（阻塞直至完成）。 */
  syncNote(peerAddrJson: string, noteId: string): P2pSyncReport | null {
    const b = bridge();
    if (!b) return null;
    try {
      return JSON.parse(b.syncNote(peerAddrJson, noteId)) as P2pSyncReport;
    } catch {
      return null;
    }
  },

  /** 启动接收循环（对端发起时自动合并+持久化）。 */
  startAcceptSync(noteId: string): boolean {
    return bridge()?.startAcceptSync(noteId) ?? false;
  },

  /** 关闭同步引擎。 */
  closeSyncEngine(): void {
    bridge()?.closeSyncEngine();
  },

  // -------------------------------------------------------------------------
  // DK-02 尾回收站 S2：四方法（真桥 JSON 串 / mock localStorage 降级）
  // -------------------------------------------------------------------------

  listTrashed(): TrashedNoteDto[] {
    const b = bridge();
    if (b) {
      try {
        return JSON.parse(b.listTrashed()) as TrashedNoteDto[];
      } catch {
        return [];
      }
    }
    try {
      return JSON.parse(localStorage.getItem('aurora.trash') ?? '[]') as TrashedNoteDto[];
    } catch {
      return [];
    }
  },

  restoreNote(noteId: string): boolean {
    const b = bridge();
    if (b) return b.restoreNote(noteId);
    // mock 真恢复（S2-B）: 软删前快照（notes 快照 aurora.trashTrashSnap）重建原 id 笔记
    const trashed = this.listTrashed();
    const hit = trashed.find((t) => t.noteId === noteId);
    if (!hit) return false;
    try {
      const snaps = JSON.parse(localStorage.getItem('aurora.trashSnap') ?? '{}') as Record<string, { title: string; content: string; updatedAt: string }>;
      const snap = snaps[noteId];
      if (snap) {
        const notes = mockNotes();
        if (!notes.some((n) => n.id === noteId)) {
          notes.push({ id: noteId, title: snap.title, content: snap.content, updatedAt: snap.updatedAt } as never);
          mockSave(notes);
        }
        delete snaps[noteId];
        localStorage.setItem('aurora.trashSnap', JSON.stringify(snaps));
      }
    } catch { /* 防御——快照缺失时仅清列表 */ }
    localStorage.setItem('aurora.trash', JSON.stringify(trashed.filter((t) => t.noteId !== noteId)));
    return true;
  },

  purgeNote(noteId: string): boolean {
    const b = bridge();
    if (b) return b.purgeNote(noteId);
    const trashed = this.listTrashed();
    if (!trashed.some((t) => t.noteId === noteId)) return false;
    localStorage.setItem(
      'aurora.trash',
      JSON.stringify(trashed.filter((t) => t.noteId !== noteId)),
    );
    return true;
  },

  purgeExpired(days: number): number {
    const b = bridge();
    if (b) return b.purgeExpired(days);
    const trashed = this.listTrashed();
    const cutoff = days === 0 ? Number.MAX_SAFE_INTEGER : Date.now() - days * 86400_000;
    const keep = trashed.filter((t) => t.deletedAtMs > cutoff);
    localStorage.setItem('aurora.trash', JSON.stringify(keep));
    return trashed.length - keep.length;
  },

  // -------------------------------------------------------------------------
  // DK-CALENDAR-02: Event 四方法（真桥 JSON 串 / mock localStorage 降级——
  // Playwright 全链路走 mock 路径: 新建→角标→日轴块→编辑→删除）
  // -------------------------------------------------------------------------

  /** C-08: mock VM 拼装（真桥缺位时——localStorage 权威源按
   *  build_calendar_vm 契约组装 snake 形;与 vmTaskToTs 解包互逆,
   *  E2E mock 全链即切读后形态真值）。 */
  calendarVm(): string {
    const b = bridge();
    if (b?.calendarVm) return b.calendarVm();
    try {
      const ts = JSON.parse(localStorage.getItem('aurora.tasks') ?? '[]') as Array<Record<string, unknown>>;
      const tasks = ts.map((t) => ({
        id: t.id, text: t.text, status: t.status,
        due: t.due ?? null, note_id: t.noteId ?? null,
        created_at: t.createdAt,
        priority: t.priority ?? null,
        ext: {
          estimate_minutes: t.estimateMinutes ?? null,
          actual_minutes: t.actualMinutes ?? null,
          parent_task_id: t.parentTaskId ?? null,
          progress: t.progress ?? null,
        },
      }));
      const events = JSON.parse(localStorage.getItem('aurora.events') ?? '[]');
      return JSON.stringify({ events, tasks });
    } catch {
      return '{"events":[],"tasks":[]}';
    }
  },

  // ===== F-11: 插件市场（真桥优先;mock=localStorage aurora.plugins 同契约）=====
  marketplaceList(): string {
    const b = bridge();
    if (b?.marketplaceList) return b.marketplaceList();
    return localStorage.getItem('aurora.plugins') ?? '[]';
  },

  marketplaceGet(id: string): string {
    const b = bridge();
    if (b?.marketplaceGet) return b.marketplaceGet(id);
    try {
      const arr = JSON.parse(localStorage.getItem('aurora.plugins') ?? '[]') as Array<Record<string, unknown>>;
      const hit = arr.find((x) => x.id === id);
      return hit ? JSON.stringify(hit) : '';
    } catch {
      return '';
    }
  },

  // ===== F-01: 发布防护（真桥优先;mock=内存 map 两段式同契约）=====
  _pubState: {} as Record<string, boolean>,
  _pubTokens: {} as Record<string, { note_id: string; issued_at_ms: number; nonce: string } | null>,

  publishIntent(noteId: string): string {
    const b = bridge();
    if (b?.publishIntent) return b.publishIntent(noteId);
    // mock: 默认 deny-all（private 禁出——fail-closed 同真桥 DenyAllWs）
    return JSON.stringify({ error: 'private 工作区笔记禁止公开发布（加密区禁出——防护 3）' });
  },

  publishCommit(tokenJson: string): string {
    const b = bridge();
    if (b?.publishCommit) return b.publishCommit(tokenJson);
    return JSON.stringify({ error: '防护域未装配（mock deny-all）' });
  },

  publishState(noteId: string): string {
    const b = bridge();
    if (b?.publishState) return b.publishState(noteId);
    return JSON.stringify({ published: false });
  },

  publishUnpublish(noteId: string): void {
    const b = bridge();
    if (b?.publishUnpublish) b.publishUnpublish(noteId);
  },

  // ===== F-03: 任务依赖（真桥优先;mock 走 localStorage deps 形——E2E 可全链）=====
  taskSetDependency(taskId: string, dependsOn: string): string {
    const b = bridge();
    if (b?.taskSetDependency) return b.taskSetDependency(taskId, dependsOn);
    try {
      const tasks = JSON.parse(localStorage.getItem('aurora.tasks') ?? '[]') as Array<{ id: string }>;
      if (!tasks.some((t) => t.id === taskId)) return `任务不存在：${taskId}`;
      if (!tasks.some((t) => t.id === dependsOn)) return `任务不存在：${dependsOn}`;
      if (taskId === dependsOn) return `自依赖拒绝：${taskId} 不能依赖自身`;
      const deps = JSON.parse(localStorage.getItem('aurora.taskDeps') ?? '{}') as Record<string, string[]>;
      const list = deps[taskId] ?? [];
      // mock 环检测（一条边成环即拒——同内核语义的可测子集）
      if (list.includes(dependsOn)) return 'ok';
      const back = deps[dependsOn] ?? [];
      if (back.includes(taskId) || reaches(deps, dependsOn, taskId, new Set())) {
        return `依赖成环拒绝：${taskId} → ${dependsOn} → ${taskId}`;
      }
      deps[taskId] = [...list, dependsOn];
      localStorage.setItem('aurora.taskDeps', JSON.stringify(deps));
      return 'ok';
    } catch (e) {
      return `依赖设置异常: ${e}`;
    }
  },

  taskRemoveDependency(taskId: string, dependsOn: string): string {
    const b = bridge();
    if (b?.taskRemoveDependency) return b.taskRemoveDependency(taskId, dependsOn);
    try {
      const deps = JSON.parse(localStorage.getItem('aurora.taskDeps') ?? '{}') as Record<string, string[]>;
      const list = deps[taskId] ?? [];
      if (list.length === 0) return 'ok';
      deps[taskId] = list.filter((d) => d !== dependsOn);
      if (deps[taskId].length === 0) delete deps[taskId];
      localStorage.setItem('aurora.taskDeps', JSON.stringify(deps));
      return 'ok';
    } catch (e) {
      return `依赖移除异常: ${e}`;
    }
  },

  taskGetDependencies(taskId: string): string {
    const b = bridge();
    if (b?.taskGetDependencies) return b.taskGetDependencies(taskId);
    try {
      const deps = JSON.parse(localStorage.getItem('aurora.taskDeps') ?? '{}') as Record<string, string[]>;
      return JSON.stringify(deps[taskId] ?? []);
    } catch {
      return '[]';
    }
  },

  listEvents(): CalEvent[] {
    const b = bridge();
    if (b) {
      try {
        return JSON.parse(b.listEvents()) as CalEvent[];
      } catch {
        return [];
      }
    }
    try {
      return JSON.parse(localStorage.getItem('aurora.events') ?? '[]') as CalEvent[];
    } catch {
      return [];
    }
  },

  upsertEvent(event: CalEvent): string {
    const b = bridge();
    if (b) {
      /* 11-04 21:22 ② 真机保存失败根修: core Event serde 必填 created_at/updated_at——
         TS 新建日程无这两字段,桥 json 解析直接失败（静默返 ''=UI 无感丢）。
         桥序列化前补: created_at 保留原值（编辑链）,updated_at 恒新。 */
      const legacy = (event as unknown as { created_at?: string; updated_at?: string });
      const nowIso = new Date().toISOString();
      const full = { ...event, created_at: legacy.created_at ?? nowIso, updated_at: nowIso };
      return b.upsertEvent(JSON.stringify(full));
    }
    // mock 与 core::event_store 语义对齐（对向复核补）:
    // 空标题 A04 拒 / end<start 拒 / 幽灵更新 NoteNotFound 拒——均返 ''。
    if (!event.title.trim()) return '';
    const s = Date.parse(event.start);
    const e = event.end ? Date.parse(event.end) : s;
    if (Number.isNaN(s) || e < s) return '';
    const events = this.listEvents();
    if (!event.id) {
      event = { ...event, id: `ev-${Date.now()}-${Math.floor(Math.random() * 1e4)}` };
    } else if (!events.some((x) => x.id === event.id)) {
      return ''; // 幽灵更新 fail-closed（core NoteNotFound 同语义）
    }
    const idx = events.findIndex((e2) => e2.id === event.id);
    if (idx >= 0) events[idx] = event;
    else events.push(event);
    localStorage.setItem('aurora.events', JSON.stringify(events));
    return event.id;
  },

  /** CALENDAR-04: 事件写后提醒重扫（真桥→AlarmManager 补注册;mock 返 true 空操作）。 */
  refreshReminders(): boolean {
    const b = bridge();
    if (b) {
      try {
        return b.refreshReminders() === true;
      } catch {
        return false;
      }
    }
    return true; // mock: 调度原生面不存在（真机验收面）
  },

  deleteEvent(eventId: string): boolean {
    const b = bridge();
    if (b) return b.deleteEvent(eventId);
    const events = this.listEvents();
    localStorage.setItem(
      'aurora.events',
      JSON.stringify(events.filter((e) => e.id !== eventId)),
    );
    return true;
  },

  queryEvents(fromMs: number, toMs: number): CalEvent[] {
    const b = bridge();
    if (b) {
      try {
        return JSON.parse(b.queryEvents(fromMs, toMs)) as CalEvent[];
      } catch {
        return [];
      }
    }
    // mock 侧同 core 语义: 交叠命中（start < to && (end|start) > from）
    return this.listEvents().filter((e) => {
      const s = Date.parse(e.start);
      if (Number.isNaN(s) || s >= toMs) return false;
      const endMs = e.end ? Date.parse(e.end) : s;
      return (Number.isNaN(endMs) ? s : endMs) > fromMs;
    });
  },
};
