/**
 * V33-#1（Bravo · 12-30 窗口期切片——V32 #1 路由真消费引出的判型缺口）:
 * AgentView Err 判型分流——行为级断言。
 * 真因: CloudOnly 无 key 的 Err 常量「仅云端模式但云端未配置——请先设置云 AI 密钥」
 * 不含原判型关键词（unavailable/No AI provider）→原落「推理失败——可重试」而非 B-01 引导卡。
 * 契约: Err 串含「云端未配置」→引导卡「云端 AI 未配置」;本地不可达→「AI 模型不可用」;其他→错误消息。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { AgentView } from './AgentView';

let chatRet = 'ERR:仅云端模式但云端未配置——请先设置云 AI 密钥';
function installBridge() {
  (window as unknown as { AndroidBridge: unknown }).AndroidBridge = {
    // 会话建立（发送按钮需 sessionId）——15min 倒计时轮询喂 status
    agentSessionCreate: () => JSON.stringify({ id: 's1', deadline_secs: 900 }),
    agentSessionStatus: () => JSON.stringify({ remaining: 900 }),
    agentChat: () => chatRet,
    aiLiquifyList: () => JSON.stringify({ ok: true, proposals: [] }),
    init: () => 'ok', isFallback: () => false, listNotes: () => '[]',
    getWifiOnly: () => false, setWifiOnly: () => undefined,
    isSyncing: () => false, getSyncStatus: () => '{"online":false,"pending":0,"last_sync":null}', syncNow: () => '{"ok":true}',
  };
}
function uninstallBridge() { delete (window as unknown as { AndroidBridge?: unknown }).AndroidBridge; }

const send = async () => {
  const btn = screen.getByRole('button', { name: '发送' });
  await waitFor(() => expect(btn).toBeEnabled()); // session 建立后可发
  const ta = screen.getByLabelText('向 Agent 提问') as HTMLTextAreaElement;
  fireEvent.change(ta, { target: { value: '你好' } }); // React 受控 textarea——change 触发 onChange
  await waitFor(() => expect(ta.value).toBe('你好'));
  fireEvent.click(btn);
};

describe('V33-#1 AgentView Err 判型分流', () => {
  beforeEach(() => { localStorage.clear(); installBridge(); });
  afterEach(() => uninstallBridge());

  it('「云端未配置」→引导卡「云端 AI 未配置」+「前往设置」按钮,无「可重试」错误消息', async () => {
    chatRet = 'ERR:仅云端模式但云端未配置——请先设置云 AI 密钥';
    render(<AgentView theme="light" />);
    send();
    await waitFor(() => expect(screen.getByTestId('agent-setup-hint')).toHaveTextContent('云端 AI 未配置'));
    expect(screen.getByTestId('agent-setup-hint')).toHaveTextContent('切回「本地优先」');
    expect(screen.getByRole('button', { name: '前往设置' })).toBeInTheDocument();
    expect(screen.queryByText(/可重试/)).toBeNull();
  });

  it('本地不可达（unavailable）→引导卡原文案「AI 模型不可用」', async () => {
    chatRet = 'ERR:Ollama unavailable';
    render(<AgentView theme="light" />);
    send();
    await waitFor(() => expect(screen.getByTestId('agent-setup-hint')).toHaveTextContent('AI 模型不可用'));
    expect(screen.queryByText(/可重试/)).toBeNull();
  });

  it('其他 Err（如 SESSION_EXPIRED 外的未知）→错误消息「可重试」,无引导卡', async () => {
    chatRet = 'ERR:SOME_OTHER_FAILURE';
    render(<AgentView theme="light" />);
    send();
    await waitFor(() => expect(screen.getByText(/推理失败（SOME_OTHER_FAILURE）——可重试/)).toBeInTheDocument());
    expect(screen.queryByTestId('agent-setup-hint')).toBeNull();
  });

  it('SESSION_EXPIRED 判型命中（既有 slice(5) off-by-one 修后实证）→meta「会话已结束」+会话重置', async () => {
    chatRet = 'ERR:SESSION_EXPIRED';
    render(<AgentView theme="light" />);
    send();
    await waitFor(() => expect(screen.getByText(/会话已结束（15 分钟限时/)).toBeInTheDocument());
    await waitFor(() => expect(screen.getByLabelText('向 Agent 提问').getAttribute('placeholder')).toBe('会话未建立…'));
    expect(screen.queryByText(/推理失败/)).toBeNull();
  });

  it('V33-#4 元数据小字: 缺省「尚无 AI 调用」灰字;localStorage aurora.ai_last_meta→「上次 AI 调用 · 云端 · 1.2s · 仅云端」', async () => {
    localStorage.removeItem('aurora.ai_last_meta');
    render(<AgentView theme="light" />);
    await waitFor(() => expect(screen.getByTestId('agent-last-meta')).toHaveTextContent('尚无 AI 调用'));
    localStorage.setItem('aurora.ai_last_meta', JSON.stringify({ ok: true, provider: 'cloud', latency_ms: 1234, strategy: 'cloud_only' }));
    send();
    await waitFor(() => expect(screen.getByTestId('agent-last-meta')).toHaveTextContent('上次 AI 调用 · 云端 · 1.2s · 仅云端'));
  });
});
