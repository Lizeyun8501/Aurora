/**
 * DK-02 S1 回收站视图（Alpha UI 切片）——core 面见 bravo f175692。
 *
 * - 恢复 = NoteCreated 重放驱动投影/索引重建（Bravo 裁决：投影禁改零触碰）；
 * - 彻底删除 = purge（不可逆——confirm 门 + 附件级联回归）；
 * - browser-mock 模式（invoke = null）显示提示态（core 命令仅 tauri 模式可用）。
 */
import { useCallback, useEffect, useState } from 'react';
import tokens from '../design/tokens';
import { dialog } from '@aurora/ui-components';

interface TrashItem {
  note_id: string;
  deleted_at_ms: number;
  title: string;
}

type InvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

const btn = {
  background: tokens.color.bgElevated,
  color: tokens.color.fgPrimary,
  border: '1px solid rgba(255,255,255,0.12)', /* u02-allow: 白色系装饰 alpha */
  borderRadius: tokens.radius.md,
  padding: `${tokens.spacing.xs + 2}px ${tokens.spacing.sm + 2}px`,
  fontSize: tokens.typography.caption.size,
  cursor: 'pointer',
  minHeight: 32,
} as const;

export default function TrashView({ invoke }: { invoke: InvokeFn | null }): React.ReactElement {
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    if (!invoke) return;
    invoke('cmd_list_trashed')
      .then((r) => {
        setItems(r as TrashItem[]);
        setError(null);
      })
      .catch((e) => {
        setItems(null);
        setError(String(e));
      });
  }, [invoke]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const restore = useCallback(
    (it: TrashItem) => {
      if (!invoke || busyId) return;
      setBusyId(it.note_id);
      invoke('cmd_restore_note', { noteId: it.note_id })
        .then(() => refresh())
        .catch((e) => setError(String(e)))
        .finally(() => setBusyId(null));
    },
    [invoke, busyId, refresh],
  );

  /** DK-02 S2 批量恢复：allSettled 逐条 restore（文件夹整树按序恢复，父归位后子回原位）。 */
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const restoreSelected = useCallback(() => {
    if (!invoke || busyId || selected.size === 0) return;
    setBusyId('__batch__');
    const ids = [...selected];
    Promise.allSettled(ids.map((id) => invoke('cmd_restore_note', { noteId: id }))).then((results) => {
      const ok = results.filter((r) => r.status === 'fulfilled').length;
      const fail = results.length - ok;
      if (fail === 0) void dialog.notify({ title: '恢复完成', message: `已恢复 ${ok} 条。` });
      else void dialog.notify({ title: '恢复完成', message: `恢复完成：成功 ${ok} 条，失败 ${fail} 条。` });
      setSelected(new Set());
      refresh();
      setBusyId(null);
    });
  }, [invoke, busyId, selected, refresh]);

  const toggleSel = (id: string): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const purge = useCallback(
    (it: TrashItem) => {
      if (!invoke || busyId) return;
      void dialog.ask({
        title: '彻底删除',
        message: `彻底删除「${it.title}」？此操作不可恢复。`,
        danger: true,
        confirmLabel: '彻底删除',
      }).then((ok) => {
        if (!ok) return;
        setBusyId(it.note_id);
        invoke('cmd_purge_note', { noteId: it.note_id })
          .then(() => refresh())
          .catch((e) => setError(String(e)))
          .finally(() => setBusyId(null));
      });
    },
    [invoke, busyId, refresh],
  );

  return (
    <main style={{ flex: 1, padding: tokens.spacing.lg, overflowY: 'auto' }} aria-label="回收站">
      <h1 style={{ margin: `0 0 ${tokens.spacing.md}px`, fontSize: tokens.typography.title.size }}>
        回收站
      </h1>
      {invoke && (
        <div style={{ display: 'flex', alignItems: 'center', gap: tokens.spacing.sm, marginBottom: tokens.spacing.sm }}>
          <button
            style={btn}
            disabled={busyId !== null}
            onClick={async () => {
              setBusyId('__purge__');
              try {
                const out = (await invoke('cmd_purge_expired_trash', { days: 30 })) as string[];
                void dialog.notify({ title: '清理完成', message: `已清理 ${out.length} 条超期回收站项（30 天前）` });
                await refresh();
              } catch (e) {
                setError(String(e));
              }
              setBusyId(null);
            }}
          >
            清理 30 天前过期项
          </button>
          <span style={{ fontSize: tokens.typography.caption.size, color: tokens.color.fgSecondary }}>
            DK-17：超期标记全 purge（物理删，不可逆）
          </span>
        </div>
      )}
      {!invoke ? (
        <p style={{ color: tokens.color.fgSecondary }} role="status">
          回收站需要桌面端模式（tauri）。
        </p>
      ) : error !== null ? (
        <p style={{ color: tokens.color.semanticWarning }} role="alert">
          回收站加载失败：{error}
        </p>
      ) : items !== null && items.length === 0 ? (
        <p style={{ color: tokens.color.fgSecondary }} role="status">
          回收站为空。
        </p>
      ) : items === null ? (
        <p style={{ color: tokens.color.fgSecondary }} role="status">
          加载中…
        </p>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: tokens.spacing.sm, marginBottom: tokens.spacing.sm }}>
            <button
              style={btn}
              onClick={restoreSelected}
              disabled={busyId !== null || selected.size === 0}
              aria-label={`恢复选中的 ${selected.size} 条笔记`}
            >
              恢复选中（{selected.size}）
            </button>
            <button
              style={btn}
              onClick={() => setSelected(items ? new Set(items.map((i) => i.note_id)) : new Set())}
              disabled={items === null || items.length === 0}
              aria-label="全选"
            >
              全选
            </button>
            <button style={btn} onClick={() => setSelected(new Set())} disabled={selected.size === 0} aria-label="清空选择">
              清空选择
            </button>
          </div>
          <ul role="list" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: tokens.spacing.xs }}>
          {items.map((it) => (
            <li
              key={it.note_id}
              role="listitem"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: tokens.spacing.sm,
                padding: tokens.spacing.sm,
                background: tokens.color.bgElevated,
                borderRadius: tokens.radius.md,
                border: '1px solid rgba(255,255,255,0.08)', /* u02-allow: 白色系装饰 alpha */
              }}
            >
              <input
                type="checkbox"
                checked={selected.has(it.note_id)}
                onChange={() => toggleSel(it.note_id)}
                aria-label={`选择笔记 ${it.title}`}
                style={{ width: 16, height: 16, cursor: 'pointer' }}
              />
              <span style={{ flex: 1, color: tokens.color.fgPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {it.title || '（无标题）'}
              </span>
              <span style={{ color: tokens.color.fgSecondary, fontSize: tokens.typography.caption.size }}>
                {new Date(it.deleted_at_ms).toLocaleString()}
              </span>
              <button
                style={btn}
                onClick={() => restore(it)}
                disabled={busyId !== null}
                aria-label={`恢复笔记 ${it.title}`}
              >
                恢复
              </button>
              <button
                style={{ ...btn, color: tokens.color.semanticWarning }}
                onClick={() => purge(it)}
                disabled={busyId !== null}
                aria-label={`彻底删除笔记 ${it.title}`}
              >
                彻底删除
              </button>
            </li>
          ))}
        </ul>
        </>
      )}
    </main>
  );
}
