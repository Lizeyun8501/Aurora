/**
 * V31-#1 段③ → **V32-#3 壳化**（Bravo · TA 12-29 22:54「执行 V32」）: 云 AI 端点设置 modal
 * ——desktop 宿主适配（照 AICloudKeyModal 壳形: invoke 适配三 fn + dialog 壳,Escape 关/
 * 遮罩点关/焦点初始落首输入）。表单逻辑下沉 **shared AICloudEndpointPanel**（双端同源——
 * mobile AiEndpointSheet 内嵌同一面板;去重 ~110 行）。
 *
 * 命令（Leo 段① edad339 端点 + e67fe11 测试连接）:
 *   cmd_get_ai_cloud_endpoint -> {base_url, model, base_url_is_default, model_is_default}
 *   cmd_set_ai_cloud_endpoint {baseUrl, model}  （空串=回缺省;前缀校验 Err 原文 reject）
 *   cmd_test_ai_cloud_endpoint {baseUrl, model}  （null=测当前生效端点;纯探测不写）
 * 命令未注册期: invoke reject → readEndpoint 返 null → 面板「读取失败」（fail-visible）。
 */
import { useEffect, useRef, type ReactElement, type RefCallback } from 'react';
import tokens from '../design/tokens';
import {
  AICloudEndpointPanel,
  type CloudEndpoint,
  type CloudEndpointTest,
  type ReadEndpointFn,
  type WriteEndpointFn,
  type TestEndpointFn,
} from '@aurora/ui-components';

// 再导出——既有测（v31CloudEndpoint.test）从此模块取类型/纯函数,零改。
export { testResultLine, DEFAULT_CLOUD_BASE_URL, DEFAULT_CLOUD_MODEL } from '@aurora/ui-components';
export type { CloudEndpoint, CloudEndpointTest };

export type InvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

export default function AICloudEndpointModal(props: { invoke: InvokeFn | null; onClose: () => void }): ReactElement {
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

  const readEndpoint: ReadEndpointFn = async () => {
    if (!invoke) return null;
    try {
      return (await invoke('cmd_get_ai_cloud_endpoint')) as CloudEndpoint;
    } catch {
      return null; // 命令未注册/Err——读取失败态（不造假缺省）
    }
  };
  const writeEndpoint: WriteEndpointFn = async (baseUrl, model) => {
    if (!invoke) throw new Error('桌面桥不可用');
    await invoke('cmd_set_ai_cloud_endpoint', { baseUrl, model }); // Err 原文 reject 透面板 alert
  };
  const testEndpoint: TestEndpointFn = async (baseUrl, model) => {
    if (!invoke) throw new Error('桌面桥不可用');
    // 输入框留空=null=测当前生效端点（契约 e67fe11）;reject=前缀校验/降级 Err 原文
    return (await invoke('cmd_test_ai_cloud_endpoint', {
      baseUrl: baseUrl || null,
      model: model || null,
    })) as CloudEndpointTest;
  };

  return (
    <div
      role="dialog"
      aria-label="云 AI 端点设置"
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
          maxWidth: 520,
        }}
      >
        <h2 style={{ margin: `0 0 ${tokens.spacing.sm}px`, fontSize: tokens.typography.heading.size }}>
          云 AI 端点
        </h2>
        <p style={{ margin: `0 0 ${tokens.spacing.md}px`, color: tokens.color.fgSecondary, fontSize: 12 }}>
          OpenAI 兼容端点——保存即时生效；「测试连接」只探测不保存。
        </p>
        <div ref={((el) => { firstRef.current = el?.querySelector('input') ?? null; }) as RefCallback<HTMLDivElement>}>
          <AICloudEndpointPanel readEndpoint={readEndpoint} writeEndpoint={writeEndpoint} testEndpoint={testEndpoint} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: tokens.spacing.md }}>
          <button
            type="button"
            onClick={onClose}
            className="aurora-ai-endpoint-close"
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
