/**
 * V29-#1 段三 3b（壳层）: 云 AI 密钥设置 modal——desktop 宿主适配（D-01 纪律
 * 消费方: 工具菜单项→modal 同 ShortcutSettings 形）。内嵌 shared AICloudKeyPanel
 * （3a——三态/掩码/Err 不吞均在其内）;本壳只做: invoke 适配两 fn + dialog 壳
 * （Escape 关/遮罩点关/焦点初始落面板首输入）。
 *
 * 命令（lib.rs——sealer 单行接点待段一/二 exposed）:
 *   cmd_get_cloud_api_key_status -> {has_key, alg, masked}
 *   cmd_set_cloud_api_key {key}  （空串=清）
 * 命令未注册期: invoke reject → readStatus 返 null → 面板显「读取失败」态
 * （fail-visible——不造假「未设置」）;writeKey reject → Err 原文 alert。
 */
import { useEffect, useRef, type ReactElement, type RefCallback } from 'react';
import tokens from '../design/tokens';
import { AICloudKeyPanel, type CloudKeyStatus, type WriteCloudKeyFn } from '@aurora/ui-components';

type InvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

export default function AICloudKeyModal(props: { invoke: InvokeFn | null; onClose: () => void }): ReactElement {
  const { invoke, onClose } = props;
  const firstRef = useRef<HTMLInputElement | null>(null);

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

  const readStatus = async (): Promise<CloudKeyStatus | null> => {
    if (!invoke) return null;
    try {
      return (await invoke('cmd_get_cloud_api_key_status')) as CloudKeyStatus;
    } catch {
      return null; // 命令未注册/sealer Err——读取失败态（不造假未设）
    }
  };
  const writeKey: WriteCloudKeyFn = async (key: string) => {
    if (!invoke) throw new Error('桌面桥不可用');
    await invoke('cmd_set_cloud_api_key', { key }); // Err 原文 reject 透面板 alert
  };

  return (
    <div
      role="dialog"
      aria-label="云 AI 密钥设置"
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
          云 AI 密钥
        </h2>
        <p style={{ margin: `0 0 ${tokens.spacing.md}px`, color: tokens.color.fgSecondary, fontSize: 12 }}>
          用于云端 AI（OpenAI 兼容端点）——密钥存系统钥匙串或本地加密保管库，全 key 不回显。
        </p>
        <div ref={((el) => { firstRef.current = el?.querySelector('input') ?? null; }) as RefCallback<HTMLDivElement>}>
          <AICloudKeyPanel readStatus={readStatus} writeKey={writeKey} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: tokens.spacing.md }}>
          <button
            type="button"
            onClick={onClose}
            className="aurora-ai-key-close"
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
