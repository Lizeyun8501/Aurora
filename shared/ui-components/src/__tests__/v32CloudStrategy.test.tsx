/**
 * V32-#1 段③（Bravo · TA 12-29 22:54「执行 V32」）: 云 AI 策略面板 shared 行为测
 * + desktop modal 契约测（CI「TS typecheck & vitest」job 跑 --root shared/ui-components）。
 * 契约=开工令 aed57b3: snake_case 三值 local_first/cloud_only/auto;Auto 标签不谎称智能。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AICloudStrategyPanel, parseAiStrategy, AI_STRATEGY_LABEL } from '../views/AICloudStrategyPanel';
import AICloudStrategyModal from '../../../../apps/desktop/src/components/AICloudStrategyModal';

describe('V32-#1 parseAiStrategy 纯函数', () => {
  it('三值 snake_case 命中;camelCase/非法/非串 → null', () => {
    expect(parseAiStrategy('local_first')).toBe('local_first');
    expect(parseAiStrategy('cloud_only')).toBe('cloud_only');
    expect(parseAiStrategy('auto')).toBe('auto');
    expect(parseAiStrategy('LocalFirst')).toBeNull();
    expect(parseAiStrategy('cloudOnly')).toBeNull();
    expect(parseAiStrategy('')).toBeNull();
    expect(parseAiStrategy(undefined)).toBeNull();
    expect(parseAiStrategy(42)).toBeNull();
  });

  it('Auto 标签如实「自动（本地优先）」——不谎称智能选路', () => {
    expect(AI_STRATEGY_LABEL.auto).toBe('自动（本地优先）');
    expect(AI_STRATEGY_LABEL.cloud_only).toBe('仅云端');
  });
});

describe('V32-#1 AICloudStrategyPanel 行为', () => {
  let cur: string | null = 'local_first';
  let reject: string | null = null;
  let writes: string[] = [];
  const read = vi.fn(async () => parseAiStrategy(cur));
  const write = vi.fn(async (s: string) => {
    if (reject) throw new Error(reject);
    writes.push(s); cur = s;
  });
  beforeEach(() => { cur = 'local_first'; reject = null; writes = []; read.mockClear(); write.mockClear(); });

  it('读取中→当前行「本地优先」+ segment aria-checked 对应', async () => {
    render(<AICloudStrategyPanel readStrategy={read} writeStrategy={write} />);
    expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('读取中');
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('本地优先'));
    expect(screen.getByTestId('ai-strategy-local_first')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('ai-strategy-cloud_only')).toHaveAttribute('aria-checked', 'false');
  });

  it('点「仅云端」: writeStrategy("cloud_only") → 回读变 → notice 即时生效', async () => {
    render(<AICloudStrategyPanel readStrategy={read} writeStrategy={write} />);
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('本地优先'));
    fireEvent.click(screen.getByTestId('ai-strategy-cloud_only'));
    await waitFor(() => expect(writes).toEqual(['cloud_only']));
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('仅云端'));
    expect(screen.getByTestId('ai-strategy-notice')).toHaveTextContent('即时生效');
    expect(screen.getByTestId('ai-strategy-cloud_only')).toHaveAttribute('aria-checked', 'true');
  });

  it('点当前值不写（幂等无噪声）', async () => {
    render(<AICloudStrategyPanel readStrategy={read} writeStrategy={write} />);
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('本地优先'));
    fireEvent.click(screen.getByTestId('ai-strategy-local_first'));
    expect(writes).toEqual([]);
  });

  it('write reject（非法/降级）→ alert 原文不吞,选中态不变', async () => {
    render(<AICloudStrategyPanel readStrategy={read} writeStrategy={write} />);
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('本地优先'));
    reject = '策略须为 local_first / cloud_only / auto';
    fireEvent.click(screen.getByTestId('ai-strategy-auto'));
    await waitFor(() => expect(screen.getByTestId('ai-strategy-err')).toHaveTextContent('策略须为 local_first / cloud_only / auto'));
    expect(screen.getByTestId('ai-strategy-local_first')).toHaveAttribute('aria-checked', 'true');
  });

  it('读取失败（null）→「读取失败」不造假缺省;segment 全不选中', async () => {
    cur = 'bogus';
    render(<AICloudStrategyPanel readStrategy={read} writeStrategy={write} />);
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('读取失败'));
    for (const s of ['local_first', 'cloud_only', 'auto']) {
      expect(screen.getByTestId(`ai-strategy-${s}`)).toHaveAttribute('aria-checked', 'false');
    }
  });
});

describe('V32-#1 AICloudStrategyModal 契约（desktop invoke 适配）', () => {
  let cur: string | null = 'local_first';
  let rejectSet: string | null = null;
  let rejectGet: string | null = null;
  const inv = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    if (cmd === 'cmd_get_ai_strategy') { if (rejectGet) throw new Error(rejectGet); return cur; }
    if (cmd === 'cmd_set_ai_strategy') {
      if (rejectSet) throw new Error(rejectSet);
      cur = String(args?.strategy ?? '');
      return cur;
    }
    throw new Error(`unexpected ${cmd}`);
  });
  beforeEach(() => { cur = 'local_first'; rejectSet = null; rejectGet = null; inv.mockClear(); });

  it('读 cmd_get_ai_cloud_strategy 名正确→面板显当前;点 segment→invoke cmd_set_ai_strategy {strategy}', async () => {
    render(<AICloudStrategyModal invoke={inv} onClose={() => {}} />);
    await waitFor(() => expect(inv).toHaveBeenCalledWith('cmd_get_ai_strategy'));
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('本地优先'));
    fireEvent.click(screen.getByTestId('ai-strategy-cloud_only'));
    await waitFor(() => expect(inv).toHaveBeenCalledWith('cmd_set_ai_strategy', { strategy: 'cloud_only' }));
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('仅云端'));
  });

  it('get reject → 面板「读取失败」fail-visible', async () => {
    rejectGet = '降级模式无 AI 策略面';
    render(<AICloudStrategyModal invoke={inv} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('读取失败'));
  });

  it('set reject → alert 原文', async () => {
    rejectSet = '策略须为 local_first / cloud_only / auto';
    render(<AICloudStrategyModal invoke={inv} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('本地优先'));
    fireEvent.click(screen.getByTestId('ai-strategy-auto'));
    await waitFor(() => expect(screen.getByTestId('ai-strategy-err')).toHaveTextContent('策略须为'));
  });

  it('invoke=null → 读取失败（不造假缺省）,点 segment → alert 桌面桥不可用', async () => {
    render(<AICloudStrategyModal invoke={null} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('ai-strategy-status')).toHaveTextContent('读取失败'));
    fireEvent.click(screen.getByTestId('ai-strategy-auto'));
    await waitFor(() => expect(screen.getByTestId('ai-strategy-err')).toHaveTextContent('桌面桥不可用'));
  });
});
