// V29-#1 段三 3a: 云 AI 密钥面板行为级测试——三态状态行/掩码契约（DOM 零全 key）/
// 写入单向（保存后输入清空）/清除仅 has_key 可用/Err 原文 alert 不吞/键盘 Enter 保存。
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AICloudKeyPanel, cloudKeyStatusLine } from '../views/AICloudKeyPanel';
import type { CloudKeyStatus, WriteCloudKeyFn } from '../views/AICloudKeyPanel';

const st = (o: Partial<CloudKeyStatus>): CloudKeyStatus => ({ has_key: false, alg: null, masked: null, ...o });
const kc = st({ has_key: true, alg: 'keychain-v1', masked: 'wxyz' });
const vault = st({ has_key: true, alg: 'dek-v1', masked: 'wxyz' });

describe('V29-#1 3a AICloudKeyPanel', () => {
  it('三态状态行: kc→系统钥匙串 / vault→本地保管库+不可用披露 / 未设 / 读取失败→err 态（不造假未设）', async () => {
    const w = vi.fn<WriteCloudKeyFn>(async () => undefined);
    const r1 = render(<AICloudKeyPanel readStatus={async () => kc} writeKey={w} />);
    expect(await screen.findByText(/已存于系统钥匙串（尾号 wxyz）/)).toBeTruthy();
    expect(screen.getByRole('status')).toBeTruthy();
    r1.unmount();
    const r2 = render(<AICloudKeyPanel readStatus={async () => vault} writeKey={w} />);
    expect(await screen.findByText(/本地保管库（加密）——系统钥匙串不可用/)).toBeTruthy();
    r2.unmount();
    const r3 = render(<AICloudKeyPanel readStatus={async () => st({})} writeKey={w} />);
    expect(await screen.findByText('未设置')).toBeTruthy();
    expect(screen.getByLabelText('清除已存密钥').hasAttribute('disabled')).toBe(true);
    r3.unmount();
    render(<AICloudKeyPanel readStatus={async () => null} writeKey={w} />);
    expect(await screen.findByText(/密钥状态读取失败/)).toBeTruthy();
  });

  it('cloudKeyStatusLine 纯函数四分支+未知 alg 兜底', () => {
    expect(cloudKeyStatusLine(null).kind).toBe('err');
    expect(cloudKeyStatusLine(st({})).kind).toBe('none');
    expect(cloudKeyStatusLine(kc).kind).toBe('kc');
    expect(cloudKeyStatusLine(vault).kind).toBe('vault');
    expect(cloudKeyStatusLine(st({ has_key: true, alg: 'x9', masked: 'ab' })).text).toContain('存储形 x9');
  });

  it('掩码契约: DOM 仅含尾 4 位——全 key 零出现（status 类型无全 key 字段+UI 只显 masked）', async () => {
    const w = vi.fn<WriteCloudKeyFn>(async () => undefined);
    const { container } = render(<AICloudKeyPanel readStatus={async () => st({ has_key: true, alg: 'keychain-v1', masked: 'wxyz' })} writeKey={w} />);
    await screen.findByText(/尾号 wxyz/);
    expect(container.textContent).not.toContain('sk-proj');
    expect(container.textContent).not.toContain('FULLSECRET');
  });

  it('保存: writeKey(原值)+输入清空+显示态复位+状态刷新;清除: writeKey("")', async () => {
    const FULL = 'sk-test-key-abcd';
    let cur: CloudKeyStatus = st({});
    const w = vi.fn<WriteCloudKeyFn>(async (k) => { cur = k ? st({ has_key: true, alg: 'keychain-v1', masked: 'abcd' }) : st({}); });
    render(<AICloudKeyPanel readStatus={async () => cur} writeKey={w} />);
    await screen.findByText('未设置');
    fireEvent.change(screen.getByLabelText('API 密钥'), { target: { value: FULL } });
    fireEvent.click(screen.getByText('显示'));
    expect(screen.getByLabelText('API 密钥').getAttribute('type')).toBe('text');
    fireEvent.click(screen.getByText('保存'));
    await waitFor(() => expect(w).toHaveBeenCalledWith(FULL));
    await screen.findByText(/尾号 abcd/);
    const inp = screen.getByLabelText('API 密钥') as HTMLInputElement;
    expect(inp.value).toBe('');
    expect(inp.getAttribute('type')).toBe('password');
    fireEvent.click(screen.getByLabelText('清除已存密钥'));
    await waitFor(() => expect(w).toHaveBeenCalledWith(''));
    await screen.findByText('未设置');
  });

  it('Err 原文 alert 不吞（vault 锁定）+输入保留供重试+Enter 键盘保存', async () => {
    const w = vi.fn<WriteCloudKeyFn>(async () => { throw new Error('vault locked'); });
    render(<AICloudKeyPanel readStatus={async () => st({})} writeKey={w} />);
    await screen.findByText('未设置');
    fireEvent.change(screen.getByLabelText('API 密钥'), { target: { value: 'k1' } });
    fireEvent.keyDown(screen.getByLabelText('API 密钥'), { key: 'Enter' });
    await screen.findByRole('alert');
    expect(screen.getByRole('alert').textContent).toContain('vault locked');
    expect((screen.getByLabelText('API 密钥') as HTMLInputElement).value).toBe('k1');
    expect(screen.getByText('未设置')).toBeTruthy(); // 状态不假变
  });
});
