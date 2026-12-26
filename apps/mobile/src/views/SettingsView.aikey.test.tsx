/**
 * V30-#2 段③（Bravo）: 云端 AI key mobile 入口——行为级断言。
 *
 * 覆盖: ①未配置/已配置/已激活三态渲染 ②保存/清除走桥且参数正确（mock
 * window.AndroidBridge）③桥 Err 原文可达（不吞）④清后回未配置。
 * 断言语义=desktop AICloudKeyModal 同契约（snake_case CloudKeyStatus）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SettingsView } from './SettingsView';
import { AiKeySheet } from '../components/AiKeySheet';

type Status = { has_key: boolean; alg: string; masked: string; active: boolean };
let mockStatus: Status | { err: string } = { has_key: false, alg: '', masked: '', active: false };
let setCalls: string[] = [];
let setStatus: 'ok' | { err: string } = 'ok';

function installBridge() {
  // E25 纪律: mock 桥必须补全基础法（缺 getWifiOnly 等即 SettingsView 渲染崩——
  // 首跑 5 败=TypeError getWifiOnly is not a function 实证）。
  (window as unknown as { AndroidBridge: unknown }).AndroidBridge = {
    // 真形（Leo 455bc28）: `{ok:true,has_key,alg,masked,active}` / `{ok:false,err}`
    getCloudApiKeyStatus: () =>
      JSON.stringify('err' in mockStatus ? { ok: false, err: mockStatus.err } : { ok: true, ...mockStatus }),
    setCloudApiKey: (key: string) => {
      setCalls.push(key);
      if (typeof setStatus === 'string') {
        mockStatus = key
          ? { has_key: true, alg: 'dek-v1', masked: `••••${key.slice(-4)}`, active: true }
          : { has_key: false, alg: '', masked: '', active: false };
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

describe('V30-#2 段③ SettingsView AI key 三态', () => {
  beforeEach(() => { setCalls = []; setStatus = 'ok'; localStorage.clear(); });
  afterEach(() => { uninstallBridge(); vi.restoreAllMocks(); });

  it('未配置态: 行显示「未配置」', () => {
    mockStatus = { has_key: false, alg: '', masked: '', active: false };
    installBridge();
    renderSettings();
    expect(screen.getByTestId('ai-key-row')).toHaveTextContent('未配置');
  });

  it('已激活态: 行显示「已激活 ••••wxyz」（掩码不泄露全 key）', () => {
    mockStatus = { has_key: true, alg: 'sealed_v1', masked: '••••wxyz', active: true };
    installBridge();
    renderSettings();
    const row = screen.getByTestId('ai-key-row');
    expect(row).toHaveTextContent('已激活');
    expect(row).toHaveTextContent('••••wxyz');
    expect(row.textContent).not.toMatch(/sk-[a-zA-Z0-9]{8,}/);
  });

  it('点击行开 AiKeySheet（role=dialog）,保存调桥且参数=输入 key', async () => {
    mockStatus = { has_key: false, alg: '', masked: '', active: false };
    installBridge();
    renderSettings();
    fireEvent.click(screen.getByTestId('ai-key-row'));
    const dlg = screen.getByRole('dialog', { name: '云端 AI 密钥' });
    expect(dlg).toBeInTheDocument();
    const input = screen.getByLabelText('云端 AI 密钥输入') as HTMLInputElement;
    // React 受控组件: 直接 fire input 事件（E11 纪律: 合成不触发 onChange 的旧坑——用 fireEvent.input 走 DOM 事件链）
    fireEvent.input(input, { target: { value: 'sk-test-abcdwxyz' } });
    expect(input.value).toBe('sk-test-abcdwxyz');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(setCalls).toEqual(['sk-test-abcdwxyz']));
    await waitFor(() => expect(screen.getByTestId('ai-key-row')).toHaveTextContent('已激活'));
  });

  it('桥 Err 原文可达 sheet alert（不吞不泛化）', async () => {
    mockStatus = { has_key: false, alg: '', masked: '', active: false };
    setStatus = { err: '密钥已存但读取失败（保管库锁定或系统钥匙串不可用）' };
    installBridge();
    renderSettings();
    fireEvent.click(screen.getByTestId('ai-key-row'));
    const input = screen.getByLabelText('云端 AI 密钥输入') as HTMLInputElement;
    fireEvent.input(input, { target: { value: 'sk-any' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('密钥已存但读取失败'));
  });

  it('清除: setCloudApiKey("") 调桥,行回未配置', async () => {
    mockStatus = { has_key: true, alg: 'sealed_v1', masked: '••••wxyz', active: true };
    installBridge();
    renderSettings();
    fireEvent.click(screen.getByTestId('ai-key-row'));
    fireEvent.click(screen.getByRole('button', { name: '清除' }));
    await waitFor(() => expect(setCalls).toEqual(['']));
    await waitFor(() => expect(screen.getByTestId('ai-key-row')).toHaveTextContent('未配置'));
  });
});

describe('V30-#2 段③ 真形契约（Leo 455bc28）', () => {
  beforeEach(() => { setCalls = []; setStatus = 'ok'; localStorage.clear(); });
  afterEach(() => uninstallBridge());
  it('alg:null/masked:null → 空串归一,行「已配置」不激活', () => {
    mockStatus = { has_key: true, alg: null as unknown as string, masked: null as unknown as string, active: false };
    installBridge();
    renderSettings();
    expect(screen.getByTestId('ai-key-row')).toHaveTextContent('已配置');
  });
  it('读取失败 ok:false（密钥已存但读取失败）→ 行「未配置」不谎称,但 sheet alert 原文可达', async () => {
    mockStatus = { err: '密钥已存但读取失败（保管库锁定或系统钥匙串不可用）' };
    installBridge();
    renderSettings();
    expect(screen.getByTestId('ai-key-row')).toHaveTextContent('未配置');
    fireEvent.click(screen.getByTestId('ai-key-row'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('密钥已存但读取失败'));
  });
  it('dek-v1 触发「未接入系统密钥库」披露 note', async () => {
    mockStatus = { has_key: true, alg: 'dek-v1', masked: '••••wxyz', active: true };
    installBridge();
    renderSettings();
    fireEvent.click(screen.getByTestId('ai-key-row'));
    const note = screen.getByTestId('ai-key-degraded-note');
    expect(note).toHaveTextContent('未接入系统密钥库');
    expect(note).toHaveTextContent('dek-v1');
  });
});

describe('V30-#2 段③ AiKeySheet 无桥降级', () => {
  beforeEach(() => localStorage.clear());
  it('无桥: localStorage mock 路径——保存后状态 has_key=true', async () => {
    uninstallBridge();
    const onSaved = vi.fn();
    render(<AiKeySheet onClose={() => {}} onSaved={onSaved} />);
    const input = screen.getByLabelText('云端 AI 密钥输入') as HTMLInputElement;
    fireEvent.input(input, { target: { value: 'sk-local-1234' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(localStorage.getItem('aurora.ai_key')).toBe('sk-local-1234');
    expect(screen.getByTestId('ai-key-status')).toHaveTextContent('••••1234');
  });
});
