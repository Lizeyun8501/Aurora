// V28-B1: 笔记加密操作件行为级测试（徽章三态/菜单 label 切换/写参数断言/
// Err 横幅回调/键盘可达——任务书「UI vitest 徽章三态+菜单项 label 切换」+E2E 段
// （菜单点击→注入写函数参数断言=invoke mock 等价面——PW 真机另由 TA 冒烟）。
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { NoteActionsMenu, EncryptionBadge, EncErrBanner, isEncLevel } from '../views/NoteActionsMenu';
import type { WriteEncryptionFn } from '../views/NoteActionsMenu';

const mk = (impl?: WriteEncryptionFn) => vi.fn<WriteEncryptionFn>(impl ?? (async () => undefined));

describe('V28-B1 NoteActionsMenu', () => {
  it('徽章三态: aes256gcm 显「已加密」role=status / none 不显 / null（未知）不显', () => {
    const { unmount } = render(<EncryptionBadge level="aes256gcm" />);
    expect(screen.getByRole('status', { name: '已加密' })).toBeTruthy();
    expect(screen.getByTestId('enc-badge').textContent).toContain('已加密');
    unmount();
    const r2 = render(<EncryptionBadge level="none" />);
    expect(r2.container.querySelector('[data-testid="enc-badge"]')).toBeNull();
    r2.unmount();
    const r3 = render(<EncryptionBadge level={null} />);
    expect(r3.container.querySelector('[data-testid="enc-badge"]')).toBeNull();
  });

  it('V29-#5① compact 变体: 仅锁形无 live region（移动列表 N 行禁 N 个 status）+title 同文;none/null 仍不显', () => {
    const { unmount } = render(<EncryptionBadge level="aes256gcm" compact />);
    const el = screen.getByTestId('enc-badge');
    expect(el.textContent).toBe('🔒');
    expect(el.getAttribute('role')).toBeNull();
    expect(el.getAttribute('aria-label')).toBe('已加密');
    expect(el.getAttribute('title')).toBe('加密笔记 — 锁定态搜索/导出不可见');
    expect(screen.queryByRole('status')).toBeNull();
    unmount();
    const r2 = render(<EncryptionBadge level="none" compact />);
    expect(r2.container.querySelector('[data-testid="enc-badge"]')).toBeNull();
    r2.unmount();
    const r3 = render(<EncryptionBadge level={null} compact />);
    expect(r3.container.querySelector('[data-testid="enc-badge"]')).toBeNull();
  });

  it('菜单 label 按级别切换: none→「锁定笔记」/ aes256gcm→「解锁笔记」/ null→禁用', async () => {
    const w = mk();
    const r = render(<NoteActionsMenu noteId="n1" level="none" onLevelChange={vi.fn()} onError={vi.fn()} writeEncryption={w} />);
    expect(screen.queryByTestId('enc-badge')).toBeNull();
    fireEvent.click(screen.getByTestId('note-actions-btn'));
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(screen.getByRole('menuitem').textContent).toContain('锁定笔记');
    r.unmount();
    const r2 = render(<NoteActionsMenu noteId="n1" level="aes256gcm" onLevelChange={vi.fn()} onError={vi.fn()} writeEncryption={w} />);
    expect(screen.getByTestId('enc-badge')).toBeTruthy();
    fireEvent.click(screen.getByTestId('note-actions-btn'));
    expect(screen.getByRole('menuitem').textContent).toContain('解锁笔记');
    r2.unmount();
    render(<NoteActionsMenu noteId="n1" level={null} onLevelChange={vi.fn()} onError={vi.fn()} writeEncryption={w} />);
    fireEvent.click(screen.getByTestId('note-actions-btn'));
    expect(screen.getByRole('menuitem').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('menuitem').textContent).toContain('查询中');
  });

  it('写参数断言: 点「锁定」→writeEncryption(note_id, "aes256gcm")+onLevelChange 回调+菜单关', async () => {
    const w = mk();
    const onChange = vi.fn();
    render(<NoteActionsMenu noteId="n-42" level="none" onLevelChange={onChange} onError={vi.fn()} writeEncryption={w} />);
    fireEvent.click(screen.getByTestId('note-actions-btn'));
    fireEvent.click(screen.getByTestId('enc-toggle'));
    await waitFor(() => expect(w).toHaveBeenCalledTimes(1));
    expect(w).toHaveBeenCalledWith('n-42', 'aes256gcm');
    expect(onChange).toHaveBeenCalledWith('aes256gcm');
    expect(screen.queryByRole('menu')).toBeNull();
    // aria-expanded 回落（键盘可达态）
    expect(screen.getByTestId('note-actions-btn').getAttribute('aria-expanded')).toBe('false');
  });

  it('锁态 Err: 写 reject→onError(原文)+onLevelChange 不调（徽章不假变）', async () => {
    const w = mk(async () => { throw new Error('vault not initialized'); });
    const onChange = vi.fn();
    const onError = vi.fn();
    render(<NoteActionsMenu noteId="n1" level="none" onLevelChange={onChange} onError={onError} writeEncryption={w} />);
    fireEvent.click(screen.getByTestId('note-actions-btn'));
    fireEvent.click(screen.getByTestId('enc-toggle'));
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError).toHaveBeenCalledWith('Error: vault not initialized');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Escape 关+焦点回按钮;横幅手关', async () => {
    const w = mk();
    render(<NoteActionsMenu noteId="n1" level="none" onLevelChange={vi.fn()} onError={vi.fn()} writeEncryption={w} />);
    const btn = screen.getByTestId('note-actions-btn');
    fireEvent.click(btn);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(btn);
    const onClose = vi.fn();
    render(<EncErrBanner msg="保管库已锁定，先解锁再改加密" onClose={onClose} />);
    expect(screen.getByRole('alert').textContent).toContain('保管库已锁定');
    fireEvent.click(screen.getByLabelText('关闭提示'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('isEncLevel 值域守卫', () => {
    expect(isEncLevel('none')).toBe(true);
    expect(isEncLevel('aes256gcm')).toBe(true);
    expect(isEncLevel('AES256GCM')).toBe(false);
    expect(isEncLevel(undefined)).toBe(false);
  });
});
