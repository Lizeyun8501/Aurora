/**
 * V33-#1（Bravo · 12-30/31 窗口期切片）: desktop LiquifyReview「云端未配置」引导——行为级。
 * 真因: CloudOnly 无 key Err 常量「仅云端模式但云端未配置——请先设置云 AI 密钥」原文可达
 * LiquifyReview error,原仅直显零「去设置」入口→引导两按钮开 key/strategy modal（自包含）。
 * 注: 真实路径为 commit/reject 命令 reject;list reject 同走 error 面——测借 list reject 驱动。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import LiquifyReview from '../../../../apps/desktop/src/components/LiquifyReview';

const CLOUD_ERR = '仅云端模式但云端未配置——请先设置云 AI 密钥';
let listReject: string | null = null;
let metaRet: unknown = null; // null=reject「尚无 AI 调用」（契约形）;对象=Ok 线
function mockInvoke() {
  return vi.fn(async (cmd: string): Promise<unknown> => {
    if (cmd === 'cmd_ai_list_liquify_proposals') {
      if (listReject) throw new Error(listReject);
      return [];
    }
    if (cmd === 'cmd_ai_last_meta') {
      if (metaRet) return metaRet;
      throw new Error('尚无 AI 调用');
    }
    throw new Error(`unexpected ${cmd}`);
  });
}
const renderLq = () => render(<LiquifyReview invoke={mockInvoke()} />);

describe('V33-#1 LiquifyReview 云端未配置引导', () => {
  beforeEach(() => { listReject = null; metaRet = null; });

  it('Err 含「云端未配置」→引导行+两按钮;点「设置云 AI 密钥」开 key modal（dialog 云 AI 密钥设置）', async () => {
    listReject = CLOUD_ERR;
    renderLq();
    await waitFor(() => expect(screen.getByTestId('liquify-err')).toHaveTextContent(CLOUD_ERR));
    expect(screen.getByTestId('liquify-cloud-hint')).toHaveTextContent('仅云端');
    fireEvent.click(screen.getByRole('button', { name: '设置云 AI 密钥' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: '云 AI 密钥设置' })).toBeInTheDocument());
  });

  it('点「切换策略」开 strategy modal（dialog 云 AI 策略设置）', async () => {
    listReject = CLOUD_ERR;
    renderLq();
    await waitFor(() => expect(screen.getByTestId('liquify-cloud-hint')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '切换策略' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: '云 AI 策略设置' })).toBeInTheDocument());
  });

  it('其他 Err（非云端未配置）→原文直显零引导', async () => {
    listReject = '降级模式无 AI 液化面';
    renderLq();
    await waitFor(() => expect(screen.getByTestId('liquify-err')).toHaveTextContent('降级模式无 AI 液化面'));
    expect(screen.queryByTestId('liquify-cloud-hint')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('正常态（list 成功空）→零 error 零引导', async () => {
    renderLq();
    await waitFor(() => expect(screen.getByText(/暂无提案/)).toBeInTheDocument());
    expect(screen.queryByTestId('liquify-err')).toBeNull();
    expect(screen.queryByTestId('liquify-cloud-hint')).toBeNull();
  });
});

describe('V33-#4 调用面元数据小字（段③ desktop）', () => {
  beforeEach(() => { listReject = null; metaRet = null; });

  it('callMetaLine 纯函数: Ok 云端 1234ms 仅云端→「上次 AI 调用 · 云端 · 1.2s · 仅云端」;本地无策略缀;err 原文', async () => {
    const mod = await import('../views/AiCallMeta');
    expect(mod.callMetaLine({ ok: true, provider: 'cloud', latency_ms: 1234, strategy: 'cloud_only' })).toBe('上次 AI 调用 · 云端 · 1.2s · 仅云端');
    expect(mod.callMetaLine({ ok: true, provider: 'local', latency_ms: 300, strategy: 'local_first' })).toBe('上次 AI 调用 · 本地 · 0.3s');
    expect(mod.callMetaLine({ ok: false, err: '尚无 AI 调用' })).toBe('尚无 AI 调用');
    // 对接核抓出（Leo 634d6f3 实签名）: 失败记录 ok:false 带 provider/latency 无 err——原实现误显「尚无」
    expect(mod.callMetaLine({ ok: false, provider: 'cloud', latency_ms: 2000, strategy: 'local_first' })).toBe('上次 AI 调用 · 云端 · 2.0s · 失败');
  });

  it('cmd_ai_last_meta Ok→小字「云端 · 1.2s」;reject「尚无 AI 调用」→灰字原文（不伪造「云端」）', async () => {
    metaRet = { ok: true, provider: 'cloud', latency_ms: 1234, strategy: 'cloud_only', at_unix: 1735689600 };
    renderLq();
    await waitFor(() => expect(screen.getByTestId('liquify-last-meta')).toHaveTextContent('上次 AI 调用 · 云端 · 1.2s'));
  });

  it('reject「尚无 AI 调用」→灰字原文', async () => {
    renderLq();
    await waitFor(() => expect(screen.getByTestId('liquify-last-meta')).toHaveTextContent('尚无 AI 调用'));
    expect(screen.queryByText(/云端 ·/)).toBeNull();
  });
});
