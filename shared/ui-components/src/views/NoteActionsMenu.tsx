/**
 * V28-B1: 笔记加密操作件（NoteActionsMenu + EncryptionBadge + EncErrBanner）。
 * DK-07 桌面对齐收口——笔记级「锁定/解锁」入口;D-01 纪律: 每能力≥1 真实消费方。
 *
 * shared 定位: 纯展示+注入式（宿主注入读写函数——desktop=tauri invoke 适配;
 * mobile=桥;mock=直返——ReadAttachmentFn 同型惯例）。业务文案（锁态分流）属宿主
 * ——onError 收宿主已分流文案。样式=CSS 类+var(--xxx, fallback)（EmptyState 同形,
 * u02-allow fallback 降级保险形态 ADR-006 §5）。
 *
 * 键盘可达: ⋯按钮 aria-haspopup/expanded（原生 button）;项原生 button
 * role=menuitem;Escape 关+焦点回按钮;外点关。未知级别（查询失败）=禁用项
 * +徽章不显（未知不造假）。
 */
import { useEffect, useRef, useState, type ReactElement, type KeyboardEvent } from 'react';

/** 加密级别值域（core write_path 二值既定——本层不改）。 */
export type EncLevel = 'none' | 'aes256gcm';

export function isEncLevel(v: unknown): v is EncLevel {
  return v === 'none' || v === 'aes256gcm';
}

/** 宿主注入: 查当前笔记级别（失败→null;未知不造假）。 */
export type ReadEncryptionFn = (noteId: string) => Promise<EncLevel | null>;
/** 宿主注入: 写级别（失败 throw——宿主 invoke reject 透传,本件不吞）。 */
export type WriteEncryptionFn = (noteId: string, level: EncLevel) => Promise<void>;

/** 加密徽章（四态口径: 加密态=status 族非 error;未加密/未知不显——增量元素）。
 *  V29-#5①: `compact` 变体=移动列表行同件接入——仅锁形 glyph、无 role（列表 N 行
 *  禁 N 个 live region——静态指示器仅 aria-label+title,与移动原内联 span 视觉/语义
 *  零变;桌面 InfoPanel 单徽章维持 status）。 */
export function EncryptionBadge(
  props: { level: EncLevel | null; compact?: boolean },
): ReactElement | null {
  if (props.level !== 'aes256gcm') return null;
  if (props.compact) {
    return (
      <span
        aria-label="已加密"
        title="加密笔记 — 锁定态搜索/导出不可见"
        data-testid="enc-badge"
        className="aurora-enc-badge aurora-enc-badge--compact"
      >
        🔒
      </span>
    );
  }
  return (
    <span role="status" aria-label="已加密" data-testid="enc-badge" className="aurora-enc-badge">
      🔒 已加密
    </span>
  );
}

/** 横幅（锁态/Err——role=alert 催促感知;手关 ×,不自清——错误信息用户需读）。 */
export function EncErrBanner(props: { msg: string; onClose: () => void }): ReactElement {
  return (
    <div role="alert" data-testid="enc-err-banner" className="aurora-enc-banner">
      <span style={{ flex: 1 }}>{props.msg}</span>
      <button
        type="button"
        aria-label="关闭提示"
        onClick={props.onClose}
        className="aurora-enc-banner-close"
      >
        ×
      </button>
    </div>
  );
}

export function NoteActionsMenu(props: {
  noteId: string;
  level: EncLevel | null;
  onLevelChange: (l: EncLevel) => void;
  onError: (banner: string) => void;
  writeEncryption: WriteEncryptionFn;
}): ReactElement {
  const { noteId, level, onLevelChange, onError, writeEncryption } = props;
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (btnRef.current && !btnRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const target: EncLevel | null =
    level === null ? null : level === 'aes256gcm' ? 'none' : 'aes256gcm';

  const act = async () => {
    if (!target) return;
    setOpen(false);
    btnRef.current?.focus();
    try {
      await writeEncryption(noteId, target);
      onLevelChange(target);
    } catch (e) {
      onError(String(e));
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !open) return;
    e.preventDefault();
    setOpen(false);
    btnRef.current?.focus();
  };

  const label =
    level === null
      ? '锁定笔记（加密级别查询中…）'
      : level === 'aes256gcm'
        ? '解锁笔记（改为明文）'
        : '锁定笔记（AES-256-GCM）';

  return (
    <div className="aurora-enc-wrap">
      <EncryptionBadge level={level} />
      <button
        ref={btnRef}
        type="button"
        aria-label="笔记操作"
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="note-actions-btn"
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onKey}
        className="aurora-enc-more"
      >
        ⋯
      </button>
      {open && (
        <div role="menu" aria-label="笔记操作" data-testid="note-actions-menu" onKeyDown={onKey} className="aurora-enc-menu">
          <button
            type="button"
            role="menuitem"
            disabled={target === null}
            aria-disabled={target === null}
            data-testid="enc-toggle"
            onClick={act}
            className="aurora-enc-item"
          >
            {label}
          </button>
        </div>
      )}
      <style>{`
        .aurora-enc-wrap { position: relative; display: inline-flex; align-items: center; gap: 6px; }
        .aurora-enc-badge { display: inline-flex; gap: 4px; align-items: center; padding: 1px 8px; border-radius: 10px; font-size: 11px; color: var(--success, #3ddb8e); border: 1px solid var(--success, #3ddb8e); white-space: nowrap; } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-enc-more { background: transparent; border: none; color: var(--text-secondary, #9aa7b4); cursor: pointer; font-size: 14px; padding: 2px 6px; } /* u02-allow: CSS 变量 fallback 降级保险值（var 缺失兜底——ADR-006 §5） */
        .aurora-enc-menu { position: absolute; top: 100%; right: 0; z-index: 40; min-width: 220px; background: var(--bg-elevated, #1d2633); border: 1px solid var(--text-tertiary, #5a6672); border-radius: 8px; padding: 4px; box-shadow: 0 8px 24px rgba(0,0,0,0.35); /* u02-allow: 黑色系装饰 alpha */ }
        .aurora-enc-item { display: block; width: 100%; text-align: left; background: transparent; border: none; color: var(--text-primary, #e8edf2); padding: 6px 10px; font-size: 13px; cursor: pointer; } /* u02-allow: CSS 变量 fallback 降级保险值（var 缺失兜底——ADR-006 §5） */
        .aurora-enc-item[aria-disabled="true"] { cursor: not-allowed; color: var(--text-tertiary, #5a6672); } /* u02-allow: CSS 变量 fallback 降级保险值（var 缺失兜底——ADR-006 §5） */
        .aurora-enc-banner { display: flex; align-items: center; gap: 8px; margin: 4px 0; padding: 4px 8px; font-size: 12px; color: var(--danger, #e85d5d); border: 1px solid var(--danger, #e85d5d); border-radius: 6px; } /* u02-allow: CSS 变量 fallback 降级保险值（var 缺失兜底——ADR-006 §5） */
        .aurora-enc-banner-close { background: transparent; border: none; color: var(--text-secondary, #9aa7b4); cursor: pointer; } /* u02-allow: CSS 变量 fallback 降级保险值（var 缺失兜底——ADR-006 §5） */
      `}</style>
    </div>
  );
}
