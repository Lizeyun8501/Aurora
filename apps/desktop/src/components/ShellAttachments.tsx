/**
 * U-01 拆分④: 附件域——AttachmentItem（文件卡/图片内联）+
 * AttachmentPreviewOverlay（DK-05 预览浮层）+ AttachmentStrip（C-13
 * 正文引用条）+ Breadcrumb（A-05 面包屑）。从 DesktopShell 抽离。
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import tokens from '../design/tokens';
import { dialog, AttachmentPreview, type PreviewAttachmentDto } from '@aurora/ui-components';
import type { InvokeFn } from './ShellAgentReview';
import { formatBytes, type ReadAttachment, extractAttachmentRefs, type TreeNodeFlat } from './DesktopShell';


/** 单个附件项：加载 `attachment://{id}` → 图片内联 / 文件卡 */
export function AttachmentItem(props: { invoke: InvokeFn | null; id: string; label: string; isImage: boolean }) {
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
          color: tokens.color.fgSecondary,
          fontSize: tokens.typography.caption.size,
        }}
      >
        附件不可读: {label}（{error}）
      </div>
    );
  }
  if (!data) {
    return (
      <div style={{ color: tokens.color.fgSecondary, fontSize: tokens.typography.caption.size }}>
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
        <figcaption style={{ color: tokens.color.fgSecondary, fontSize: tokens.typography.caption.size, display: 'flex', gap: tokens.spacing.xs, alignItems: 'center' }}>
          {data.file_name} · {formatBytes(data.size)}
          <button
            type="button"
            onClick={() => setPreviewing(true)}
            aria-label={`预览附件 ${data.file_name}（缩放/旋转/原图）`}
            style={{ fontSize: 11, padding: '1px 8px', borderRadius: 999, border: '1px solid rgba(88,166,255,0.4)', background: 'rgba(88,166,255,0.12)', color: tokens.color.accentPrimaryBright, cursor: 'pointer' }} /* u02-allow: 链接蓝系 alpha */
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
          color: tokens.color.accentFocus ?? tokens.color.fgPrimary,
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
        style={{ fontSize: 11, padding: '1px 8px', borderRadius: 999, border: '1px solid rgba(88,166,255,0.4)', background: 'rgba(88,166,255,0.12)', color: tokens.color.accentPrimaryBright, cursor: 'pointer' }} /* u02-allow: 链接蓝系 alpha */
      >
        🔍 预览
      </button>
      {previewOverlay}
    </span>
  );
}

/** A-02: 预览器 overlay 桥（tauri invoke → ReadAttachmentFn;Office 导出+系统打开挂真实命令）。 */
export function AttachmentPreviewOverlay(props: {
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
export function AttachmentStrip(props: { invoke: InvokeFn | null; content: string }) {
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
export function Breadcrumb({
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
              color: tokens.color.fgSecondary,
              cursor: c.note_id ? 'pointer' : 'default',
              textDecoration: c.note_id ? 'underline dotted' : 'none',
            }}
            title={c.note_id ? `跳转目录：${c.title}` : undefined}
          >
            {c.title}
          </span>
          <span style={{ color: tokens.color.fgSecondary, margin: '0 6px', opacity: 0.5 }}>/</span>
        </span>
      ))}
      <span style={{ color: tokens.color.accentPrimaryBright }}>{byId.get(noteId)?.title ?? ''}</span>
    </nav>
  );
}
