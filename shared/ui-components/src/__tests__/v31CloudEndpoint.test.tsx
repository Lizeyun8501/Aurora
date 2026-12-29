/**
 * V31-#1 段③（Bravo · TA 12-27「执行 V31」一元门）: desktop 云 AI 端点 modal 契约测。
 *
 * 组件落 apps/desktop（宿主适配——照 AICloudKeyModal 壳形,D-01 纪律消费方）,
 * 测落 shared/__tests__（CI「TS typecheck & vitest」job 跑 `--root shared/ui-components`;
 * desktop 无独立 vitest——v29/v30 云 key 测同位先例）。
 * mock invoke 契约=开工令 08d0359: cmd_get_ai_cloud_endpoint → 四字段 snake_case;
 * cmd_set_ai_cloud_endpoint {baseUrl, model}（空串=回缺省;校验 Err reject 原文）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AICloudEndpointModal, { type InvokeFn } from '../../../../apps/desktop/src/components/AICloudEndpointModal';

type Ep = { base_url: string; model: string; base_url_is_default: boolean; model_is_default: boolean };
const DEF: Ep = { base_url: 'https://api.openai.com/v1', model: 'gpt-4o-mini', base_url_is_default: true, model_is_default: true };
let ep: Ep = DEF;
let rejectSet: string | null = null;
let rejectGet: string | null = null;

function mockInvoke() {
  return vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    if (cmd === 'cmd_get_ai_cloud_endpoint') {
      if (rejectGet) throw new Error(rejectGet);
      return { ...ep };
    }
    if (cmd === 'cmd_set_ai_cloud_endpoint') {
      if (rejectSet) throw new Error(rejectSet);
      const baseUrl = String(args?.baseUrl ?? '');
      const model = String(args?.model ?? '');
      ep = { base_url: baseUrl || DEF.base_url, model: model || DEF.model, base_url_is_default: !baseUrl, model_is_default: !model };
      return null;
    }
    throw new Error(`unexpected cmd ${cmd}`);
  });
}

// 参数按 modal InvokeFn 注解（非 ReturnType<typeof mockInvoke>——否则 V32-#2 describe 的
// mockInv 联合返回 Mock 不可赋,TS2345;CI typecheck -ws 抓出,本机 desktop tsc 不含 shared __tests__=盲区）
const renderModal = (invoke: InvokeFn | null) =>
  render(<AICloudEndpointModal invoke={invoke} onClose={() => {}} />);

describe('V31-#1 段③ AICloudEndpointModal 契约', () => {
  beforeEach(() => { ep = DEF; rejectSet = null; rejectGet = null; });

  it('缺省态: 两输入留空（placeholder 示缺省）,当前行「（缺省）」', async () => {
    renderModal(mockInvoke());
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-status')).toHaveTextContent('api.openai.com/v1'));
    expect(screen.getByTestId('ai-endpoint-status')).toHaveTextContent('（缺省）');
    expect((screen.getByLabelText('云端 AI 端点地址') as HTMLInputElement).value).toBe('');
  });

  it('自定义态: 输入回填自定义值', async () => {
    ep = { base_url: 'https://gw.example.com/v1', model: 'my-model', base_url_is_default: false, model_is_default: false };
    renderModal(mockInvoke());
    await waitFor(() => expect((screen.getByLabelText('云端 AI 端点地址') as HTMLInputElement).value).toBe('https://gw.example.com/v1'));
    expect((screen.getByLabelText('云端 AI 模型名') as HTMLInputElement).value).toBe('my-model');
  });

  it('保存: invoke cmd_set_ai_cloud_endpoint 参数={baseUrl, model} 原样', async () => {
    const inv = mockInvoke();
    renderModal(inv);
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-status')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('云端 AI 端点地址'), { target: { value: 'https://proxy.internal/v1' } });
    fireEvent.change(screen.getByLabelText('云端 AI 模型名'), { target: { value: 'qwen-max' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(inv).toHaveBeenCalledWith('cmd_set_ai_cloud_endpoint', { baseUrl: 'https://proxy.internal/v1', model: 'qwen-max' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('端点已保存'));
  });

  it('回缺省按钮: 缺省态 disabled（无可回）', async () => {
    renderModal(mockInvoke());
    await waitFor(() => expect(screen.getByRole('button', { name: '回缺省' })).toBeDisabled());
  });

  it('回缺省: 自定义态可点,参数双空串', async () => {
    ep = { base_url: 'https://gw.example.com/v1', model: 'm', base_url_is_default: false, model_is_default: false };
    const inv = mockInvoke();
    renderModal(inv);
    await waitFor(() => expect(screen.getByRole('button', { name: '回缺省' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '回缺省' }));
    await waitFor(() => expect(inv).toHaveBeenCalledWith('cmd_set_ai_cloud_endpoint', { baseUrl: '', model: '' }));
  });

  it('set reject（前缀校验）→ alert 原文不吞', async () => {
    rejectSet = '端点须以 http(s):// 开头';
    renderModal(mockInvoke());
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-status')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('云端 AI 端点地址'), { target: { value: 'ftp://bad' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('端点须以 http(s):// 开头'));
  });

  it('get reject → fail-visible「读取失败」不造假缺省（V32-#3 壳化后读面统一文案;Err 原文在 set/test 面）', async () => {
    rejectGet = '降级模式无 AI 端点面';
    renderModal(mockInvoke());
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-load-err')).toHaveTextContent('读取失败'));
    expect(screen.queryByTestId('ai-endpoint-status')).toBeNull();
  });

  it('invoke=null: 读面「读取失败」fail-visible;保存→alert「桌面桥不可用」原文', async () => {
    renderModal(null);
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-load-err')).toHaveTextContent('读取失败'));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-err')).toHaveTextContent('桌面桥不可用'));
  });
});

describe('V32-#2 段③ AICloudEndpointModal 测试连接', () => {
  let testRet: { ok: boolean; latency_ms: number; status: number | null; err: string | null } = { ok: true, latency_ms: 120, status: 200, err: null };
  let rejectTest: string | null = null;
  let calls: Array<[string | null, string | null]> = [];
  function mockInv(): (cmd: string, args?: Record<string, unknown>) => Promise<unknown> {
    // 显式注解: 联合返回（Ep|CloudEndpointTest）对 InvokeFn `Promise<unknown>` 的 Mock 参数形
    // `|undefined` 差致 TS2345（CI typecheck -ws 抓出;本机 desktop tsc 不含 shared __tests__=盲区）
    return vi.fn(async (cmd: string, args?: Record<string, unknown>): Promise<unknown> => {
      if (cmd === 'cmd_get_ai_cloud_endpoint') return { ...DEF };
      if (cmd === 'cmd_test_ai_cloud_endpoint') {
        if (rejectTest) throw new Error(rejectTest);
        calls.push([args?.baseUrl as string | null, args?.model as string | null]);
        return { ...testRet };
      }
      throw new Error(`unexpected ${cmd}`);
    });
  }
  beforeEach(() => { calls = []; rejectTest = null; testRet = { ok: true, latency_ms: 120, status: 200, err: null }; });

  it('testResultLine 纯函数: ok→「连通 · ms」;401→「失败 · HTTP 401 · err」;超时 status null→「无响应」', async () => {
    const mod = await import('../../../../apps/desktop/src/components/AICloudEndpointModal');
    expect(mod.testResultLine({ ok: true, latency_ms: 320, status: 200, err: null })).toBe('✓ 连通 · 320ms');
    expect(mod.testResultLine({ ok: false, latency_ms: 90, status: 401, err: 'Unauthorized' })).toBe('✗ 失败 · HTTP 401 · Unauthorized');
    expect(mod.testResultLine({ ok: false, latency_ms: 5003, status: null, err: 'timed out' })).toBe('✗ 失败 · 无响应 · timed out');
    expect(mod.testResultLine({ ok: false, latency_ms: 1, status: null, err: null })).toBe('✗ 失败 · 无响应');
  });

  it('点「测试连接」: 参数=输入框值 trim（未保存）;结果行「连通 · 120ms」', async () => {
    const inv = mockInv();
    renderModal(inv);
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-status')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('云端 AI 端点地址'), { target: { value: 'https://proxy.internal/v1' } });
    fireEvent.change(screen.getByLabelText('云端 AI 模型名'), { target: { value: 'qwen' } });
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));
    await waitFor(() => expect(calls).toEqual([['https://proxy.internal/v1', 'qwen']]));
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-test')).toHaveTextContent('连通 · 120ms'));
    expect(inv).not.toHaveBeenCalledWith('cmd_set_ai_cloud_endpoint', expect.anything()); // 纯探测不写
  });

  it('输入框留空: 参数双 null=测当前生效端点;失败行 HTTP 401 + err 原文', async () => {
    testRet = { ok: false, latency_ms: 80, status: 401, err: 'Unauthorized' };
    mockInv();
    renderModal(mockInv());
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-status')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));
    await waitFor(() => expect(calls).toEqual([[null, null]]));
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-test')).toHaveTextContent('失败 · HTTP 401 · Unauthorized'));
  });

  it('test reject（前缀校验/降级）→ alert 原文,无结果行', async () => {
    rejectTest = '端点须以 http(s):// 开头';
    renderModal(mockInv());
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-status')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('云端 AI 端点地址'), { target: { value: 'ftp://x' } });
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('端点须以 http(s):// 开头'));
    expect(screen.queryByTestId('ai-endpoint-test')).toBeNull();
  });
});
