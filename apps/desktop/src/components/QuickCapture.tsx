/**
 * DK-3.3：全局快速捕获浮层 — 系统级快捷键（Alt+Shift+N）触发弹速记窗。
 *
 * 链路：Rust global-shortcut 插件 emit `quick-capture` 事件 → 本浮层弹起
 * → textarea 速记 → cmd_import_share（SharePack 复用——与 2.9 剪贴板
 * 捕获同链）落库+#capture 标签（首行截断 title 沿用 v1 语义）。
 *
 * R3-1：NL 日期实时预览——输入 debounce 250ms invoke `cmd_preview_due`
 * （core `due_parse` 单一权威），命中片段 chip 标注（「📅 明天 09:00 ·
 * 已识别」）；v1 边界：chip 预览不做框内 overlay 高亮（字节 span 已就绪，
 * overlay 是 v2 感知升级项）；browser-mock 静默降级。
 *
 * v1 边界：固定键 Alt+Shift+N（系统级键与应用内快捷键表域不同，v2 打通）；
 * 全局键注册失败降级（palette「快速捕获」入口同链可用）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import tokens from '../design/tokens';
import type { InvokeFn } from './DesktopShell';
import { DueChipPreview, type DueChip } from '@aurora/ui-components';

export const QUICK_CAPTURE_EVENT = 'quick-capture';

/** R3-1：cmd_preview_due 返回面（core DueParse span + human）。 */
export interface DuePreview {
  due_ts: number;
  start: number;
  end: number;
  human: string;
}

interface Props {
  invoke: InvokeFn;
  onClose: () => void;
}

export default function QuickCapture({ invoke, onClose }: Props) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<DuePreview | null>(null);
  // C-02: 多词 chip 群+移除集（移除后不写回 due——DoD 2）
  const [chips, setChips] = useState<DueChip[]>([]);
  const [removed, setRemoved] = useState<ReadonlySet<number>>(new Set());
  const taRef = useRef<HTMLTextAreaElement>(null);

  // 挂载即聚焦（速记场景零摩擦）
  useEffect(() => {
    taRef.current?.focus();
  }, []);

  // R3-1：NL 日期实时预览（debounce 250ms；空串即清；invoke 失败静默——预览非权威）
  useEffect(() => {
    if (!text.trim()) {
      setPreview(null);
      setChips([]); // C-02: 空输入清 chip 群（DoD: 界面干净）
      return;
    }
    // C-02: 150ms 防抖（DoD: 150-300ms 内出 chip）——multi 优先,
    // 命令面缺失（旧后端）退化 v1 单 chip;invoke 失败静默（mock 环境）
    const timer = setTimeout(() => {
      invoke('cmd_preview_due_multi', { text })
        .then((r) => {
          const cs = (r as DueChip[] | null) ?? [];
          setChips(cs);
          setRemoved(new Set());
          // v1 单 chip 兼容（高亮层 span 语义保留:多词时高亮首段）
          if (cs.length > 0) {
            setPreview({ due_ts: cs[0].due_ts, start: cs[0].start, end: cs[0].end, human: cs[0].human });
          } else {
            setPreview(null);
          }
        })
        .catch(() => {
          setChips([]);
          invoke('cmd_preview_due', { text })
            .then((r) => setPreview((r as DuePreview | null) ?? null))
            .catch(() => setPreview(null)); // mock/降级静默
        });
    }, 150);
    return () => clearTimeout(timer);
  }, [text, invoke]);

  /* A-12 ②: 落点双通道——默认当日 journal（10-21 设计审阅裁决:快速捕获
   * 落当日 journal 而非 #capture 页）;「捕获到 Inbox」保留旧路径（不破坏
   * 既有用户习惯——工单原文）。daily 链=ensure_daily_note（Auto 幂等建）→
   * cmd_get_note 读 content→时间戳引块追加（landShare 惯例格式）→
   * cmd_update_note 写回（WritePath 正门,禁绕过）。 */
  const save = useCallback(async (target: 'daily' | 'inbox' = 'daily') => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    setErr(null);
    const firstLine = t.split('\n')[0].trim().slice(0, 60) || '快速捕获';
    try {
      if (target === 'daily') {
        const now = new Date();
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const dd = String(now.getDate()).padStart(2, '0');
        const date = `${now.getFullYear()}-${mm}-${dd}`;
        const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        const dr = (await invoke('cmd_daily_note_open', { date })) as {
          note_id: string | null;
        };
        if (!dr.note_id) {
          setErr('每日笔记已关闭（模式 off）——改用「捕获到 Inbox」或开启每日笔记');
          return;
        }
        const frag = `> ⚡ [快速捕获] ${time}\n> ${t.replace(/\n/g, '\n> ')}`;
        const prev = ((await invoke('cmd_get_note', { id: dr.note_id })) as {
          content?: string;
        } | null)?.content ?? '';
        const next = `${prev}${prev.endsWith('\n') || prev === '' ? '' : '\n'}\n${frag}\n`;
        await invoke('cmd_update_note', { note_id: dr.note_id, content: next });
        setMsg('已落当日笔记（journal）');
        setTimeout(onClose, 500);
        return;
      }
      const r = (await invoke('cmd_import_share', {
        code: btoa(
          unescape(
            encodeURIComponent(
              JSON.stringify({
                title: firstLine,
                content: t,
                createdAt: new Date().toISOString(),
              }),
            ),
          ),
        ),
      })) as { note_id?: string };
      if (r.note_id) {
        // #capture 标签（追加语义——失败静默不阻断）
        invoke('cmd_set_note_tags', { noteId: r.note_id, tags: ['capture'] }).catch(() => {});
        setMsg('已捕获（#capture Inbox）');
        setTimeout(onClose, 500);
      } else {
        setErr('捕获失败：无返回 note_id');
      }
    } catch (e) {
      setErr(`捕获失败：${String(e)}`);
    } finally {
      setBusy(false);
    }
  }, [text, busy, invoke, onClose]);

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(8, 12, 18, 0.6)', /* u02-allow: 稀有 rgba */
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '18vh',
        zIndex: 2100,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: tokens.color.bgSurface,
          border: '1px solid rgba(255,255,255,0.12)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
          borderRadius: tokens.radius.md,
          padding: tokens.spacing.md,
          width: 560,
          maxWidth: '92vw',
        }}
      >
        <div style={{ fontSize: 13, color: tokens.color.fgSecondary, marginBottom: 6 }}>
          快速捕获{' '}
          <span style={{ color: tokens.color.fgDisabled }}>
            （Alt+Shift+N 唤起 · Cmd/Ctrl+Enter 落当日笔记 · Esc 关闭）
          </span>
        </div>
        {/* R4-3：镜像高亮层——textarea 透明化叠于高亮 div 之上（同字体/
            padding/行高同步渲染；span=char offset——Array.from 切 code point） */}
        <div style={{ position: 'relative', width: '96%' }}>
          {preview && (
            <div
              aria-hidden
              style={{
                position: 'absolute',
                inset: 0,
                padding: 8,
                fontFamily: tokens.typography.mono,
                fontSize: 13,
                lineHeight: '19px',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                overflow: 'hidden',
                pointerEvents: 'none',
                color: 'transparent',
                border: '1px solid transparent',
                borderRadius: tokens.radius.sm,
              }}
            >
              {(() => {
                const chars = Array.from(text);
                const before = chars.slice(0, preview.start).join('');
                const hit = chars.slice(preview.start, preview.end).join('');
                const after = chars.slice(preview.end).join('');
                return (
                  <>
                    {before}
                    <mark
                      style={{
                        background: 'rgba(88,166,255,0.32)', /* u02-allow: 链接蓝系 alpha */
                        color: 'transparent',
                        borderRadius: 3,
                      }}
                    >
                      {hit}
                    </mark>
                    {after}
                  </>
                );
              })()}
            </div>
          )}
          <textarea
            ref={taRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void save('daily');
              }
              if (e.key === 'Escape') onClose();
            }}
            rows={4}
            placeholder="想到什么写什么——第一行作标题"
            style={{
              width: '100%',
              fontFamily: tokens.typography.mono,
              fontSize: 13,
              lineHeight: '19px',
              background: tokens.color.bgBase,
              color: tokens.color.fgPrimary,
              border: '1px solid rgba(255,255,255,0.16)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
              borderRadius: tokens.radius.sm,
              padding: 8,
              resize: 'vertical',
              position: 'relative',
              zIndex: 1,
            }}
          />
        </div>
        {err && (
          <div role="alert" style={{ color: '#f88', fontSize: 13, marginTop: 4 }}> /* u02-allow: 稀有 hex */
            {err}
          </div>
        )}
        {/* C-02: 多时间词 chip 群——语义标注+可移除+可校正（点开原生
            datetime-local 即日期选择器——校正后仍不动输入文本,只更新
            该 chip 的 human/due_ts;移除=从写回 due 集合剔除） */}
        <DueChipPreview
          chips={chips}
          removed={removed}
          onRemove={(i) => {
            setRemoved(new Set(removed).add(i));
          }}
          onCorrect={(i) => {
            // 校正入口:原生 datetime-local 弹出（轻量——不做自绘 picker）
            const inp = document.createElement('input');
            inp.type = 'datetime-local';
            inp.value = new Date(chips[i].due_ts).toISOString().slice(0, 16);
            inp.onchange = () => {
              const v = inp.value ? new Date(inp.value).getTime() : chips[i].due_ts;
              setChips((cs) => cs.map((c, j) => (j === i ? { ...c, due_ts: v, human: new Date(v).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) } : c)));
            };
            inp.style.position = 'fixed';
            inp.style.opacity = '0';
            document.body.appendChild(inp);
            inp.showPicker?.();
            inp.addEventListener('blur', () => setTimeout(() => inp.remove(), 500));
          }}
        />
        {/* v1 兼容:multi 面缺失（旧后端/multi 零命中+单命令命中）单 chip 保留 */}
        {chips.length === 0 && preview && (
          <div
            data-testid="due-preview-chip"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              marginTop: 6,
              padding: '3px 10px',
              borderRadius: tokens.radius.sm,
              background: 'rgba(88,166,255,0.14)', /* u02-allow: 链接蓝系 alpha */
              border: '1px solid rgba(88,166,255,0.35)', /* u02-allow: 链接蓝系 alpha */
              color: tokens.color.semanticInfoBlue,
              fontSize: 12,
            }}
          >
            <span aria-hidden>📅</span>
            <span style={{ fontWeight: 600 }}>{preview.human}</span>
            <span style={{ color: 'rgba(138,184,255,0.7)' }}>· 已识别截止时间</span> /* u02-allow: 信息蓝软底 alpha */
          </div>
        )}
        {msg && (
          <div style={{ color: tokens.color.accentPrimaryBright, fontSize: 13, marginTop: 4 }}>{msg}</div>
        )}
        <div style={{ textAlign: 'right', marginTop: 6, display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button
            disabled={busy || !text.trim()}
            onClick={() => void save('inbox')}
            title="保留旧通道——新笔记+#capture 标签（Inbox 收集习惯）"
            style={{
              background: 'transparent',
              border: '1px solid rgba(255,255,255,0.16)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
              borderRadius: tokens.radius.sm,
              color: tokens.color.fgSecondary,
              cursor: busy || !text.trim() ? 'not-allowed' : 'pointer',
              padding: '4px 14px',
              fontSize: 13,
            }}
          >
            捕获到 Inbox
          </button>
          <button
            disabled={busy || !text.trim()}
            onClick={() => void save('daily')}
            style={{
              background: tokens.color.accentPrimary,
              border: 'none',
              borderRadius: tokens.radius.sm,
              color: tokens.color.fgPrimary,
              cursor: busy || !text.trim() ? 'not-allowed' : 'pointer',
              padding: '4px 14px',
              fontSize: 13,
            }}
          >
            {busy ? '…' : '落今日笔记'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 事件监听挂载（DesktopShell 用——mock/browser-mock 环境静默降级）。 */
export function useQuickCaptureEvent(invoke: InvokeFn | null, onOpen: () => void): void {
  useEffect(() => {
    if (!invoke) return; // mock 模式无 tauri 事件面
    let un: (() => void) | undefined;
    listen(QUICK_CAPTURE_EVENT, () => onOpen())
      .then((f) => {
        un = f as unknown as () => void;
      })
      .catch(() => {}); // 非 tauri 环境（browser-mock）静默
    return () => un?.();
  }, [invoke, onOpen]);
}
