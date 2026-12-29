/**
 * V32-#1 段③（Bravo · TA 12-29 22:54「执行 V32」一元门）: 云 AI 推理策略面板——shared
 * 双端同源（照 AICloudKeyPanel 3a 注入形: readStrategy/writeStrategy 由宿主适配,
 * 桌面 invoke async / mobile 桥同步包装 Promise——面板零桥知识）。
 *
 * 契约（开工令 aed57b3 段① Leo）: 策略串 snake_case 三值 `local_first | cloud_only | auto`
 * （InferenceStrategy serde rename_all）;writeStrategy reject=Err 原文（非法值/降级）。
 * 语义如实: `Auto` = LocalFirst 同行为（枚举注释语义重叠,段① 不扩智能选路——标签
 * 「自动（本地优先）」不谎称智能）;CloudOnly 本地 Ollama 可用也走云（路由真消费）。
 */
import { useEffect, useState, type ReactElement } from 'react';

export type AiStrategy = 'local_first' | 'cloud_only' | 'auto';

export const AI_STRATEGIES: readonly AiStrategy[] = ['local_first', 'cloud_only', 'auto'] as const;

/** 展示标签（双端同源——不谎称 Auto 智能选路）。 */
export const AI_STRATEGY_LABEL: Record<AiStrategy, string> = {
  local_first: '本地优先',
  cloud_only: '仅云端',
  auto: '自动（本地优先）',
};

/** 策略串解析——非法/缺失 → null（宿主层不造假缺省）。 */
export function parseAiStrategy(raw: unknown): AiStrategy | null {
  return typeof raw === 'string' && (AI_STRATEGIES as readonly string[]).includes(raw) ? (raw as AiStrategy) : null;
}

export type ReadAiStrategyFn = () => Promise<AiStrategy | null>;
export type WriteAiStrategyFn = (strategy: AiStrategy) => Promise<void>;

export function AICloudStrategyPanel(props: {
  readStrategy: ReadAiStrategyFn;
  writeStrategy: WriteAiStrategyFn;
}): ReactElement {
  const { readStrategy, writeStrategy } = props;
  const [current, setCurrent] = useState<AiStrategy | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    readStrategy().then((s) => {
      if (alive) {
        setCurrent(s);
        setLoaded(true);
      }
    });
    return () => { alive = false; };
  }, [readStrategy]);

  const pick = async (next: AiStrategy): Promise<void> => {
    if (busy || next === current) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      await writeStrategy(next); // reject=Err 原文
      const s = await readStrategy();
      setCurrent(s);
      setNotice(s === next ? '已切换 · 即时生效' : '已保存（回读不一致——请重开面板）');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const line = !loaded
    ? { kind: 'pending' as const, text: '读取中…' }
    : current
      ? { kind: 'ok' as const, text: `当前：${AI_STRATEGY_LABEL[current]}` }
      : { kind: 'err' as const, text: '读取失败' }; // fail-visible 不造假缺省

  return (
    <section className="aurora-ai-strategy" aria-label="云 AI 策略">
      <h3 className="aurora-ai-strategy-title">云 AI 策略</h3>
      <p role="status" data-testid="ai-strategy-status" className={`aurora-ai-strategy-line aurora-ai-strategy-line-${line.kind}`}>
        {line.text}
      </p>
      <p className="aurora-ai-strategy-hint">
        本地优先：Ollama 可用则走本地，否则降级云端；仅云端：本地可用也走云（需已存密钥）。
      </p>
      <div className="aurora-ai-strategy-seg" role="radiogroup" aria-label="推理策略">
        {AI_STRATEGIES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={current === s}
            aria-pressed={current === s}
            data-testid={`ai-strategy-${s}`}
            className={`aurora-ai-strategy-opt${current === s ? ' aurora-ai-strategy-opt-on' : ''}`}
            disabled={busy}
            onClick={() => { void pick(s); }}
          >
            {AI_STRATEGY_LABEL[s]}
          </button>
        ))}
      </div>
      {notice && <p role="status" data-testid="ai-strategy-notice" className="aurora-ai-strategy-notice">{notice}</p>}
      {err && <p role="alert" data-testid="ai-strategy-err" className="aurora-ai-strategy-err">{err}</p>}
      <style>{`
        .aurora-ai-strategy { display: flex; flex-direction: column; gap: 8px; padding: 12px; max-width: 520px; }
        .aurora-ai-strategy-title { margin: 0; font-size: 14px; color: var(--text-primary, #e8edf2); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-strategy-line { margin: 0; font-size: 12px; color: var(--text-secondary, #9aa7b4); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-strategy-line-kc { color: var(--text-primary, #e8edf2); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-strategy-line-err { color: var(--danger, #e85d5d); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-strategy-hint { margin: 0; font-size: 11px; color: var(--text-secondary, #9aa7b4); opacity: .8; } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-strategy-seg { display: flex; gap: 6px; flex-wrap: wrap; }
        .aurora-ai-strategy-opt { padding: 6px 12px; font-size: 13px; border-radius: 6px; border: 1px solid var(--text-tertiary, #5a6672); background: transparent; color: var(--text-primary, #e8edf2); cursor: pointer; } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-strategy-opt:disabled { opacity: .5; cursor: not-allowed; }
        .aurora-ai-strategy-opt-on { border-color: var(--brand, #2dd4bf); color: var(--brand, #2dd4bf); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-strategy-notice { margin: 0; font-size: 12px; color: var(--success, #3ddb8e); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-strategy-err { margin: 0; font-size: 12px; color: var(--danger, #e85d5d); } /* u02-allow: CSS 变量 fallback 降级保险值 */
      `}</style>
    </section>
  );
}
