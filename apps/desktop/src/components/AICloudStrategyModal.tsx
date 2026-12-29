/**
 * V32-#1 段③（Bravo · TA 12-29 22:54「执行 V32」一元门）: 云 AI 策略设置 modal——desktop
 * 宿主适配（照 AICloudKeyModal 壳形: invoke 适配两 fn + dialog 壳,Escape 关/遮罩点关）。
 * 内嵌 shared AICloudStrategyPanel（三段 segment/Err 不吞/readback 回读——双端同源）。
 *
 * 命令（Leo 段① ai_commands.rs,开工令 aed57b3）:
 *   cmd_get_ai_strategy -> "local_first" | "cloud_only" | "auto"（snake_case）
 *   cmd_set_ai_strategy {strategy}  → Err 原文 reject（非法值「策略须为 …」/降级）
 * 命令未注册期: invoke reject → readStrategy 返 null → 面板「读取失败」（fail-visible）。
 */
import { useEffect, useRef, type ReactElement, type RefCallback } from 'react';
import tokens from '../design/tokens';
import {
  AICloudStrategyPanel,
  parseAiStrategy,
  type AiStrategy,
  type ReadAiStrategyFn,
  type WriteAiStrategyFn,
} from '@aurora/ui-components';

type InvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

export default function AICloudStrategyModal(props: { invoke: InvokeFn | null; onClose: () => void }): ReactElement {
  const { invoke, onClose } = props;
  const firstRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const readStrategy: ReadAiStrategyFn = async () => {
    if (!invoke) return null;
    try {
      return parseAiStrategy(await invoke('cmd_get_ai_strategy')); // 非法串=null（读取失败,不造假缺省）
    } catch {
      return null;
    }
  };
  const writeStrategy: WriteAiStrategyFn = async (strategy: AiStrategy) => {
    if (!invoke) throw new Error('桌面桥不可用');
    await invoke('cmd_set_ai_strategy', { strategy }); // Err 原文 reject 透面板 alert
  };

  return (
    <div
      role="dialog"
      aria-label="云 AI 策略设置"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.5)', /* u02-allow: 阴影 alpha */
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 90,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          background: tokens.color.bgSurface,
          border: '1px solid rgba(255,255,255,0.12)', /* u02-allow: 白色系装饰 alpha */
          borderRadius: tokens.radius.lg,
          padding: tokens.spacing.lg,
          minWidth: 380,
          maxWidth: 480,
        }}
      >
        <h2 style={{ margin: `0 0 ${tokens.spacing.sm}px`, fontSize: tokens.typography.heading.size }}>
          云 AI 策略
        </h2>
        <p style={{ margin: `0 0 ${tokens.spacing.md}px`, color: tokens.color.fgSecondary, fontSize: 12 }}>
          决定 AI 调用走本地 Ollama 还是云端——切换即时生效，重启保留。
        </p>
        <div ref={((el) => { firstRef.current = el?.querySelector('button[aria-checked="true"], button') ?? null; }) as RefCallback<HTMLDivElement>}>
          <AICloudStrategyPanel readStrategy={readStrategy} writeStrategy={writeStrategy} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: tokens.spacing.md }}>
          <button
            type="button"
            onClick={onClose}
            className="aurora-ai-strategy-close"
            style={{
              padding: '6px 14px',
              fontSize: 13,
              borderRadius: tokens.radius.md,
              border: '1px solid rgba(255,255,255,0.12)', /* u02-allow: 白色系装饰 alpha */
              background: 'transparent',
              color: tokens.color.fgPrimary,
              cursor: 'pointer',
            }}
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
