// V30-#1 段③ UI 壳: 激活行三态契约（active true=即时生效 / false=重启后激活 /
// undefined=宿主未实现段③→不显,零破坏）+ 无 key 恒不显 + DOM 全 key 零出现。
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AICloudKeyPanel, cloudKeyActiveLine } from '../views/AICloudKeyPanel';
import type { CloudKeyStatus, WriteCloudKeyFn } from '../views/AICloudKeyPanel';

const st = (o: Partial<CloudKeyStatus>): CloudKeyStatus => ({ has_key: false, alg: null, masked: null, ...o });

describe('V30-#1 cloudKeyActiveLine 三态', () => {
  it('纯函数: null/无 key/undefined→null; true→即时生效; false→重启后激活', () => {
    expect(cloudKeyActiveLine(null)).toBeNull();
    expect(cloudKeyActiveLine(st({}))).toBeNull();
    expect(cloudKeyActiveLine(st({ has_key: true, alg: 'keychain-v1', masked: 'wxyz' }))).toBeNull(); // undefined=段③未实现
    expect(cloudKeyActiveLine(st({ has_key: true, alg: 'keychain-v1', masked: 'wxyz', active: true }))).toContain('已激活（即时生效）');
    expect(cloudKeyActiveLine(st({ has_key: true, alg: 'dek-v1', masked: 'wxyz', active: false }))).toContain('重启后激活');
    expect(cloudKeyActiveLine(st({ has_key: false, alg: null, masked: null, active: true }))).toBeNull(); // 无 key 恒 null
  });

  it('面板: active=true 显激活行 / undefined 不显（零破坏,v29 面板既有 11 测语义不变）/ 无 key+active 不显', async () => {
    const w = vi.fn<WriteCloudKeyFn>(async () => undefined);
    const r1 = render(<AICloudKeyPanel readStatus={async () => st({ has_key: true, alg: 'keychain-v1', masked: 'wxyz', active: true })} writeKey={w} />);
    expect(await screen.findByTestId('ai-key-active')).toBeTruthy();
    expect(screen.getByTestId('ai-key-active').textContent).toContain('已激活（即时生效）');
    expect(screen.getByTestId('ai-key-status').textContent).toContain('已存于系统钥匙串'); // 存储行不变
    r1.unmount();
    const r2 = render(<AICloudKeyPanel readStatus={async () => st({ has_key: true, alg: 'keychain-v1', masked: 'wxyz' })} writeKey={w} />);
    await screen.findByText(/已存于系统钥匙串/);
    expect(screen.queryByTestId('ai-key-active')).toBeNull();
    r2.unmount();
    render(<AICloudKeyPanel readStatus={async () => st({ active: true })} writeKey={w} />);
    await screen.findByText('未设置');
    expect(screen.queryByTestId('ai-key-active')).toBeNull();
  });

  it('掩码契约延伸: 激活态 DOM 亦零全 key（active 不引入 key 字段）', async () => {
    const w = vi.fn<WriteCloudKeyFn>(async () => undefined);
    const { container } = render(<AICloudKeyPanel readStatus={async () => st({ has_key: true, alg: 'keychain-v1', masked: 'wxyz', active: true })} writeKey={w} />);
    await screen.findByTestId('ai-key-active');
    expect(container.textContent).not.toContain('sk-');
  });
});
