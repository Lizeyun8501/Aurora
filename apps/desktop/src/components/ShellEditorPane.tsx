/**
 * U-01 拆分⑤: 编辑器域——EditorPane（正文面板壳）+ FlashcardRow（卡片
 * 复习）+ TagsRow（标签行）+ ShareRow（F-01 防护接线前身的分享行）。
 * 从 DesktopShell 抽离;NoteContent 类型壳 export 反向引用。
 */
import React, { useCallback, useEffect, useState } from 'react';
import tokens from '../design/tokens';
import { dialog, Skeleton } from '@aurora/ui-components';
import type { InvokeFn } from './ShellAgentReview';
import { Breadcrumb } from './ShellAttachments';
import { type NoteContent } from './DesktopShell';
import CoverHeader from './CoverHeader';
import { EditAuroraEditor } from './ShellEditAuroraEditor';
import { AttachmentStrip } from './ShellAttachments';
import { ExportMarkdownGate } from './ShellInfoPanels';
import { HOTKEY_VIOLET } from './DesktopShell';


export function EditorPane(props: {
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
      <main style={{ flex: 1, padding: tokens.spacing.lg, color: tokens.color.fgSecondary }}>
        <Skeleton rows={6} />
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
          color: tokens.color.fgSecondary,
        }}
      >
        <span style={{ fontSize: 40 }}>🌙</span>
        <p style={{ margin: 0, fontSize: tokens.typography.heading.size, color: tokens.color.fgPrimary }}>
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
            border: '1px solid rgba(255,255,255,0.14)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
            background: 'transparent',
            color: tokens.color.fgSecondary,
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
          color: tokens.color.fgPrimary,
        }}
      >
        {note.title || '未命名'}
      </h1>
      <p
        style={{
          margin: `0 0 ${tokens.spacing.lg}px`,
          fontSize: tokens.typography.caption.size,
          color: tokens.color.fgSecondary,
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
              border: '1px solid rgba(255,255,255,0.12)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
              background: 'transparent',
              color: tokens.color.fgSecondary,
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
export function FlashcardRow({ note, invoke }: { note: NoteContent; invoke: InvokeFn | null }): React.ReactElement {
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
          background: 'rgba(163,113,247,0.16)', /* u02-allow: 稀有 rgba */
          border: '1px solid rgba(163,113,247,0.4)', /* u02-allow: 稀有 rgba */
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
          background: 'rgba(163,113,247,0.10)', /* u02-allow: 稀有 rgba */
          border: '1px solid rgba(163,113,247,0.3)', /* u02-allow: 稀有 rgba */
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
export function TagsRow(props: { note: NoteContent; invoke: InvokeFn | null }): React.ReactElement {
  const { note, invoke } = props;
  const tags = note.tags ?? [];
  const chip = (t: string): React.ReactElement => (
    <span
      key={t}
      style={{
        fontSize: 11,
        padding: '2px 8px',
        borderRadius: tokens.radius.sm,
        border: '1px solid rgba(255,255,255,0.12)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
        background: tokens.color.bgSurface,
        color: tokens.color.fgSecondary,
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
        <span style={{ fontSize: 11, color: tokens.color.fgDisabled }}>无标签</span>
      )}
      <button
        aria-label="编辑标签"
        title="编辑标签"
        onClick={edit}
        style={{
          border: '1px dashed rgba(255,255,255,0.2)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
          background: 'transparent',
          color: tokens.color.fgSecondary,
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
export function ShareRow(props: { note: NoteContent; invoke: InvokeFn | null }): React.ReactElement {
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
    border: '1px solid rgba(255,255,255,0.12)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
    background: 'transparent',
    color: tokens.color.fgSecondary,
    borderRadius: tokens.radius.sm,
    fontSize: 12,
    padding: '4px 12px',
    cursor: 'pointer',
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: tokens.spacing.sm, marginTop: tokens.spacing.sm }}>
      {/* DK-水印：默认关——显式勾选才嵌入溯源标记（语义边界见 TraceMark） */}
      <label title="嵌入随机会话 ID（非身份）+本机留档——接收副本间可证同源；默认关闭" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: tokens.color.fgSecondary, cursor: 'pointer' }}>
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
        <span style={{ fontSize: 11, color: tokens.color.fgSecondary }} aria-live="polite">
          {msg}
        </span>
      )}
    </div>
  );
}

