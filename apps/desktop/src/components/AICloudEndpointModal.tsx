/**
 * V31-#1 段③（Bravo · TA 12-27「执行 V31」一元门）: 云 AI 端点设置 modal——desktop
 * 宿主适配（照 AICloudKeyModal 壳形: Escape 关/遮罩点关/焦点初始落首输入）。
 *
 * 命令（Leo 段① ai_commands.rs,开工令 08d0359 契约写死）:
 *   cmd_get_ai_cloud_endpoint -> {base_url, model, base_url_is_default, model_is_default}
 *   cmd_set_ai_cloud_endpoint {baseUrl, model}  （空串=回缺省;前缀校验 Err 原文 reject）
 * 命令未注册期: invoke reject → readEndpoint 返 null → 「读取失败」态（fail-visible）;
 * 不造假缺省。
 */
import { useEffect, useRef, useState, type ReactElement, type RefCallback } from 'react';
import tokens from '../design/tokens';

export interface CloudEndpoint {
  base_url: string;
  model: string;
  base_url_is_default: boolean;
  model_is_default: boolean;
}

/** V32-#2（开工令 e67fe11）: 测试连接结果——snake_case 平铺;ok=false 时 status 可空（超时/连接失败）。 */
export interface CloudEndpointTest {
  ok: boolean;
  latency_ms: number;
  status: number | null;
  err: string | null;
}

/** 结果行文案（纯函数——测可断言）。 */
export function testResultLine(r: CloudEndpointTest): string {
  if (r.ok) return `✓ 连通 · ${r.latency_ms}ms`;
  return `✗ 失败 · ${r.status ? `HTTP ${r.status}` : '无响应'}${r.err ? ` · ${r.err}` : ''}`;
}

type InvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-4o-mini';

export default function AICloudEndpointModal(props: { invoke: InvokeFn | null; onClose: () => void }): ReactElement {
  const { invoke, onClose } = props;
  const firstRef = useRef<HTMLInputElement | null>(null);
  const [ep, setEp] = useState<CloudEndpoint | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  /* V32-#2 段③: 测试连接——纯探测不写（cmd_test_ai_cloud_endpoint）;输入框空=null=测当前生效端点 */
  const [testing, setTesting] = useState(false);
  const [testRes, setTestRes] = useState<CloudEndpointTest | null>(null);

  const test = async (): Promise<void> => {
    if (!invoke) return;
    setTesting(true); setErr(''); setNotice(''); setTestRes(null);
    try {
      const r = (await invoke('cmd_test_ai_cloud_endpoint', {
        baseUrl: baseUrl.trim() || null,
        model: model.trim() || null,
      })) as CloudEndpointTest;
      setTestRes(r);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e)); // 前缀校验/降级 Err 原文
    } finally {
      setTesting(false);
    }
  };

  const load = async (): Promise<void> => {
    if (!invoke) { setLoadErr('桌面桥不可用'); return; }
    try {
      const r = (await invoke('cmd_get_ai_cloud_endpoint')) as CloudEndpoint;
      setEp(r);
      setBaseUrl(r.base_url_is_default ? '' : r.base_url);
      setModel(r.model_is_default ? '' : r.model);
      setLoadErr('');
    } catch (e) {
      setEp(null);
      setLoadErr(e instanceof Error ? e.message : String(e));
    }
  };
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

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

  const save = async (): Promise<void> => {
    if (!invoke) return;
    setBusy(true); setErr(''); setNotice('');
    try {
      await invoke('cmd_set_ai_cloud_endpoint', { baseUrl: baseUrl.trim(), model: model.trim() }); // Err 原文 reject
      setNotice('端点已保存 · 云端 AI 即时生效');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const reset = async (): Promise<void> => {
    if (!invoke) return;
    setBusy(true); setErr(''); setNotice('');
    try {
      await invoke('cmd_set_ai_cloud_endpoint', { baseUrl: '', model: '' });
      setNotice('已回缺省端点');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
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
          maxWidth: 480,
        }}
      >
        <h2 style={{ margin: `0 0 ${tokens.spacing.sm}px`, fontSize: tokens.typography.heading.size }}>
          云 AI 端点
        </h2>
        <p style={{ margin: `0 0 ${tokens.spacing.md}px`, color: tokens.color.fgSecondary, fontSize: 12 }}>
          OpenAI 兼容端点（代理 / 网关 / 私有部署）——留空=回缺省 {DEFAULT_BASE_URL} + {DEFAULT_MODEL}。
        </p>
        {ep && (
          <p data-testid="ai-endpoint-current" style={{ margin: `0 0 ${tokens.spacing.sm}px`, fontSize: 12, color: tokens.color.fgSecondary }}>
            当前 {ep.base_url} · {ep.model}{ep.base_url_is_default && ep.model_is_default ? '（缺省）' : ''}
          </p>
        )}
        {loadErr && <div role="alert" style={{ color: tokens.color.cvDanger, fontSize: 12, marginBottom: tokens.spacing.sm }}>{loadErr}</div>}
        {err && <div role="alert" style={{ color: tokens.color.cvDanger, fontSize: 12, marginBottom: tokens.spacing.sm }}>{err}</div>}
        {notice && <div role="status" style={{ color: tokens.color.cvSuccess, fontSize: 12, marginBottom: tokens.spacing.sm }}>{notice}</div>}
        {/* V32-#2 段③: 测试连接结果行（纯探测——与保存 notice 独立） */}
        {testRes && (
          <div
            role="status"
            data-testid="ai-endpoint-test"
            style={{ fontSize: 12, marginBottom: tokens.spacing.sm, color: testRes.ok ? tokens.color.cvSuccess : tokens.color.cvDanger }}
          >
            {testResultLine(testRes)}
          </div>
        )}
        <div ref={((el) => { firstRef.current = el?.querySelector('input') ?? null; }) as RefCallback<HTMLDivElement>}
          style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label style={{ fontSize: 12, color: tokens.color.fgSecondary }}>
            端点地址
            <input
              className="aurora-ai-endpoint-base"
              type="url"
              aria-label="云端 AI 端点地址"
              placeholder={DEFAULT_BASE_URL}
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              autoCapitalize="off"
              autoCorrect="off"
              style={{ marginLeft: 8, flex: 1, padding: '6px 10px', fontSize: 13, borderRadius: tokens.radius.md }}
            />
          </label>
          <label style={{ fontSize: 12, color: tokens.color.fgSecondary }}>
            模型名
            <input
              className="aurora-ai-endpoint-model"
              aria-label="云端 AI 模型名"
              placeholder={DEFAULT_MODEL}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              autoCapitalize="off"
              autoCorrect="off"
              style={{ marginLeft: 8, flex: 1, padding: '6px 10px', fontSize: 13, borderRadius: tokens.radius.md }}
            />
          </label>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: tokens.spacing.md }}>
          {/* V32-#2 段③: 测试连接（输入框值,未保存;留空=测当前生效端点;失败不阻塞保存） */}
          <button
            type="button"
            className="aurora-ai-endpoint-test"
            disabled={testing || busy}
            onClick={() => { void test(); }}
            title="探测 GET {端点}/models——不保存;留空=测当前生效端点"
            style={{ padding: '6px 14px', fontSize: 13, borderRadius: tokens.radius.md, cursor: 'pointer', opacity: testing ? 0.6 : 1 }}
          >
            {testing ? '测试中…' : '测试连接'}
          </button>
          <button
            type="button"
            className="aurora-ai-endpoint-reset"
            disabled={busy || (!!ep && ep.base_url_is_default && ep.model_is_default)}
            onClick={() => { void reset(); }}
            style={{ padding: '6px 14px', fontSize: 13, borderRadius: tokens.radius.md, cursor: 'pointer' }}
          >
            回缺省
          </button>
          <button
            type="button"
            className="aurora-ai-endpoint-save"
            disabled={busy}
            onClick={() => { void save(); }}
            style={{ padding: '6px 14px', fontSize: 13, borderRadius: tokens.radius.md, cursor: 'pointer' }}
          >
            保存
          </button>
          <button
            type="button"
            onClick={onClose}
            className="aurora-ai-endpoint-close"
            style={{ padding: '6px 14px', fontSize: 13, borderRadius: tokens.radius.md, cursor: 'pointer' }}
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
