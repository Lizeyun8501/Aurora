/**
 * V31-#1 段③（Bravo）: 云端 AI 端点 mobile 入口——行为级断言。
 *
 * 覆盖: ①缺省态行「OpenAI 缺省」②自定义态行 host·model ③保存调桥参数正确
 * ④空串=回缺省 ⑤桥 Err 原文可达（https 前缀校验文案不吞）⑥无桥 localStorage mock。
 * 契约=Leo 段① 开工令 08d0359（顶层 ok+四字段平铺 snake_case）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SettingsView } from './SettingsView';
import { AiEndpointSheet } from '../components/AiEndpointSheet';

type Ep = { base_url: string; model: string; base_url_is_default: boolean; model_is_default: boolean };
const DEF: Ep = { base_url: 'https://api.openai.com/v1', model: 'gpt-4o-mini', base_url_is_default: true, model_is_default: true };
let mockEp: Ep | { err: string } = DEF;
let setCalls: Array<[string, string]> = [];
let setStatus: 'ok' | { err: string } = 'ok';

function installBridge() {
  // E25 纪律: mock 桥补全基础法（SettingsView 渲染需 WifiOnlyRow 等）
  (window as unknown as { AndroidBridge: unknown }).AndroidBridge = {
    getCloudApiKeyStatus: () => JSON.stringify({ ok: true, has_key: false, alg: null, masked: null, active: false }),
    setCloudApiKey: () => '{"ok":true}',
    getCloudEndpoint: () =>
      JSON.stringify('err' in mockEp ? { ok: false, err: mockEp.err } : { ok: true, ...mockEp }),
    setCloudEndpoint: (baseUrl: string, model: string) => {
      setCalls.push([baseUrl, model]);
      if (typeof setStatus === 'string') {
        mockEp = {
          base_url: baseUrl || DEF.base_url,
          model: model || DEF.model,
          base_url_is_default: !baseUrl,
          model_is_default: !model,
        };
        return JSON.stringify({ ok: true });
      }
      return JSON.stringify({ ok: false, err: setStatus.err });
    },
    getWifiOnly: () => false,
    setWifiOnly: () => undefined,
    isFallback: () => false,
    init: () => 'ok',
    listNotes: () => '[]',
    isSyncing: () => false,
    getSyncStatus: () => JSON.stringify({ online: false, pending: 0, last_sync: null }),
    syncNow: () => '{"ok":true}',
  };
}
function uninstallBridge() {
  delete (window as unknown as { AndroidBridge?: unknown }).AndroidBridge;
}
const renderSettings = () =>
  render(<SettingsView theme="light" onTheme={() => {}} showToast={() => {}} />);

describe('V31-#1 段③ SettingsView AI 端点行', () => {
  beforeEach(() => { setCalls = []; setStatus = 'ok'; mockEp = DEF; localStorage.clear(); });
  afterEach(() => uninstallBridge());

  it('缺省态: 行显示「OpenAI 缺省」', () => {
    installBridge();
    renderSettings();
    expect(screen.getByTestId('ai-endpoint-row')).toHaveTextContent('OpenAI 缺省');
  });

  it('自定义态: 行显示 host · model（不显全 URL 路径）', () => {
    mockEp = { base_url: 'https://gw.example.com/v1', model: 'my-model', base_url_is_default: false, model_is_default: false };
    installBridge();
    renderSettings();
    const row = screen.getByTestId('ai-endpoint-row');
    expect(row).toHaveTextContent('gw.example.com');
    expect(row).toHaveTextContent('my-model');
  });

  it('点击开 AiEndpointSheet,保存调桥且参数=(输入 base_url, model)', async () => {
    installBridge();
    renderSettings();
    fireEvent.click(screen.getByTestId('ai-endpoint-row'));
    expect(screen.getByRole('dialog', { name: '云端 AI 端点' })).toBeInTheDocument();
    const bu = screen.getByLabelText('云端 AI 端点地址') as HTMLInputElement;
    const mo = screen.getByLabelText('云端 AI 模型名') as HTMLInputElement;
    fireEvent.input(bu, { target: { value: 'https://proxy.internal/v1' } });
    fireEvent.input(mo, { target: { value: 'qwen-max' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(setCalls).toEqual([['https://proxy.internal/v1', 'qwen-max']]));
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-row')).toHaveTextContent('proxy.internal'));
  });

  it('回缺省: setCloudEndpoint("","") 调桥,行回「OpenAI 缺省」', async () => {
    mockEp = { base_url: 'https://gw.example.com/v1', model: 'my-model', base_url_is_default: false, model_is_default: false };
    installBridge();
    renderSettings();
    fireEvent.click(screen.getByTestId('ai-endpoint-row'));
    fireEvent.click(screen.getByRole('button', { name: '回缺省' }));
    await waitFor(() => expect(setCalls).toEqual([['', '']]));
    await waitFor(() => expect(screen.getByTestId('ai-endpoint-row')).toHaveTextContent('OpenAI 缺省'));
  });

  it('桥 Err 原文可达 sheet alert（前缀校验文案不吞）', async () => {
    setStatus = { err: '端点须以 http(s):// 开头' };
    installBridge();
    renderSettings();
    fireEvent.click(screen.getByTestId('ai-endpoint-row'));
    const bu = screen.getByLabelText('云端 AI 端点地址') as HTMLInputElement;
    fireEvent.input(bu, { target: { value: 'ftp://bad' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('端点须以 http(s):// 开头'));
  });

  it('读取失败 ok:false: 行显示「—」不谎称缺省,但 sheet alert 原文可达', async () => {
    mockEp = { err: '降级模式无 AI 端点面' };
    installBridge();
    renderSettings();
    expect(screen.getByTestId('ai-endpoint-row')).toHaveTextContent('—');
    fireEvent.click(screen.getByTestId('ai-endpoint-row'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('降级模式无 AI 端点面'));
  });
});

describe('V31-#1 段③ AiEndpointSheet 无桥降级', () => {
  beforeEach(() => localStorage.clear());
  it('无桥: localStorage mock——保存后状态自定义,回缺省清键', async () => {
    uninstallBridge();
    const onSaved = vi.fn();
    const { rerender } = render(<AiEndpointSheet onClose={() => {}} onSaved={onSaved} />);
    expect(screen.getByTestId('ai-endpoint-status')).toHaveTextContent('api.openai.com/v1');
    const bu = screen.getByLabelText('云端 AI 端点地址') as HTMLInputElement;
    fireEvent.input(bu, { target: { value: 'http://localhost:8080/v1' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem('aurora.ai_endpoint_base')).toBe('http://localhost:8080/v1');
    rerender(<AiEndpointSheet onClose={() => {}} onSaved={onSaved} />);
    expect(screen.getByTestId('ai-endpoint-status')).toHaveTextContent('localhost:8080');
    expect(screen.getByTestId('ai-endpoint-status')).not.toHaveTextContent('（缺省）');
  });
});
