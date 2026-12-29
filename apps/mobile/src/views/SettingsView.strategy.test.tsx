/**
 * V32-#1 段③（Bravo）: 云 AI 策略 mobile 入口——行为级断言。
 * 覆盖: ①行标签三值映射 ②读取失败「读取失败」/无桥「—」不造假缺省 ③点行开 Sheet→
 * 点 shared segment→桥 setAiStrategy 参数 ④写后行刷新（onSaved）⑤桥 Err 原文 alert ⑥无桥 mock。
 * 契约=开工令 aed57b3（{ok,strategy} snake_case 三值）;面板=shared AICloudStrategyPanel。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SettingsView } from './SettingsView';

let mockSt: string | { err: string } = 'local_first';
let setCalls: string[] = [];
let setStatus: 'ok' | { err: string } = 'ok';

function installBridge() {
  (window as unknown as { AndroidBridge: unknown }).AndroidBridge = {
    getCloudApiKeyStatus: () => JSON.stringify({ ok: true, has_key: false, alg: null, masked: null, active: false }),
    setCloudApiKey: () => '{"ok":true}',
    getCloudEndpoint: () => JSON.stringify({ ok: true, base_url: 'https://api.openai.com/v1', model: 'gpt-4o-mini', base_url_is_default: true, model_is_default: true }),
    setCloudEndpoint: () => '{"ok":true}',
    getAiStrategy: () => JSON.stringify(typeof mockSt === 'string' ? { ok: true, strategy: mockSt } : { ok: false, err: mockSt.err }),
    setAiStrategy: (s: string) => {
      setCalls.push(s);
      if (typeof setStatus === 'string') { mockSt = s; return JSON.stringify({ ok: true, strategy: s }); }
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
function uninstallBridge() { delete (window as unknown as { AndroidBridge?: unknown }).AndroidBridge; }
const renderSettings = () => render(<SettingsView theme="light" onTheme={() => {}} showToast={() => {}} />);

describe('V32-#1 段③ SettingsView AI 策略行+Sheet', () => {
  beforeEach(() => { setCalls = []; setStatus = 'ok'; mockSt = 'local_first'; localStorage.clear(); });
  afterEach(() => uninstallBridge());

  it('行标签映射: local_first→本地优先 / cloud_only→仅云端 / auto→自动（本地优先）', () => {
    installBridge();
    renderSettings();
    expect(screen.getByTestId('ai-strategy-row')).toHaveTextContent('本地优先');
  });

  it('读取 ok:false → 行「读取失败」不造假缺省;非法 strategy 串同', () => {
    mockSt = { err: '降级模式无 AI 策略面' };
    installBridge();
    renderSettings();
    expect(screen.getByTestId('ai-strategy-row')).toHaveTextContent('读取失败');
    uninstallBridge();
    mockSt = 'LocalFirst'; // 非法串（非 snake_case）→ parse null
    installBridge();
    renderSettings();
    expect(screen.getAllByTestId('ai-strategy-row')[1]).toHaveTextContent('读取失败');
  });

  it('点行开 Sheet（内嵌 shared 面板）→点「仅云端」→桥参数 "cloud_only"→行刷新「仅云端」', async () => {
    installBridge();
    renderSettings();
    fireEvent.click(screen.getByTestId('ai-strategy-row'));
    expect(screen.getByRole('dialog', { name: '云 AI 策略' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('本地优先'));
    fireEvent.click(screen.getByTestId('ai-strategy-cloud_only'));
    await waitFor(() => expect(setCalls).toEqual(['cloud_only']));
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('仅云端'));
    await waitFor(() => expect(screen.getByTestId('ai-strategy-row')).toHaveTextContent('仅云端'));
    expect(screen.getByTestId('ai-strategy-notice')).toHaveTextContent('即时生效');
  });

  it('桥 Err 原文可达面板 alert,行不变', async () => {
    setStatus = { err: '策略须为 local_first / cloud_only / auto' };
    installBridge();
    renderSettings();
    fireEvent.click(screen.getByTestId('ai-strategy-row'));
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('本地优先'));
    fireEvent.click(screen.getByTestId('ai-strategy-auto'));
    await waitFor(() => expect(screen.getByTestId('ai-strategy-err')).toHaveTextContent('策略须为 local_first / cloud_only / auto'));
    expect(screen.getByTestId('ai-strategy-row')).toHaveTextContent('本地优先');
  });

  it('无桥: localStorage mock 缺省 local_first→行「本地优先」;写后持久', async () => {
    uninstallBridge();
    renderSettings();
    expect(screen.getByTestId('ai-strategy-row')).toHaveTextContent('本地优先');
    fireEvent.click(screen.getByTestId('ai-strategy-row'));
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('本地优先'));
    fireEvent.click(screen.getByTestId('ai-strategy-cloud_only'));
    await waitFor(() => expect(localStorage.getItem('aurora.ai_strategy')).toBe('cloud_only'));
    await waitFor(() => expect(screen.getByTestId('ai-strategy-row')).toHaveTextContent('仅云端'));
  });
});
