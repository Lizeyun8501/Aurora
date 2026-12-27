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
import AICloudEndpointModal from '../../../../apps/desktop/src/components/AICloudEndpointModal';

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

const renderModal = (invoke: ReturnType<typeof mockInvoke> | null) =>
  render(<AICloudEndpointModal invoke={invoke} onClose={() => {}} />);

describe('V31-#1 段③ AICloudEndpointModal 契约', () => {
  beforeEach(() => { ep = DEF; rejectSet = null; rejectGet = null; });

  it('缺省态: 两输入留空（placeholder 示缺省）,当前行「（缺省）」', async () => {
    renderModal(mockInvoke());
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-current')).toHaveTextContent('api.openai.com/v1'));
    expect(screen.getByTestId('ai-endpoint-current')).toHaveTextContent('（缺省）');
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
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-current')).toBeInTheDocument());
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
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-current')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('云端 AI 端点地址'), { target: { value: 'ftp://bad' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('端点须以 http(s):// 开头'));
  });

  it('get reject → fail-visible「读取失败」不造假缺省', async () => {
    rejectGet = '降级模式无 AI 端点面';
    renderModal(mockInvoke());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('降级模式无 AI 端点面'));
    expect(screen.queryByTestId('ai-endpoint-current')).toBeNull();
  });

  it('invoke=null: 「桌面桥不可用」fail-visible', async () => {
    renderModal(null);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('桌面桥不可用'));
  });
});
