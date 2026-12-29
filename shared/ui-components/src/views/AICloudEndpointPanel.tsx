/**
 * V32-#3（Bravo · TA 12-29 22:54「执行 V32」一元门）: 云 AI 端点面板——shared 双端同源
 * （去重: desktop AICloudEndpointModal / mobile AiEndpointSheet 此前各自绘同一表单）。
 * 照 AICloudKeyPanel/AICloudStrategyPanel 注入形: 三 fn 由宿主适配（桌面 invoke async /
 * mobile 桥同步包装 Promise——面板零桥知识）。
 *
 * 契约: readEndpoint null=读取失败（fail-visible 不造假缺省）;writeEndpoint(base, model)
 * **空串=回缺省** reject=Err 原文;testEndpoint 纯探测（V32-#2,可选注入——未注入不显按钮）。
 * testid/文案与双端既有测对齐（ai-endpoint-status/ai-endpoint-test;「保存/回缺省/测试连接」）。
 */
import { useEffect, useState, type ReactElement } from 'react';

export type CloudEndpoint = {
  base_url: string;
  model: string;
  base_url_is_default: boolean;
  model_is_default: boolean;
};

/** V32-#2: 测试连接结果（snake_case 平铺;ok=false 时 status 可空——超时/连接失败）。 */
export type CloudEndpointTest = {
  ok: boolean;
  latency_ms: number;
  status: number | null;
  err: string | null;
};

export const DEFAULT_CLOUD_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_CLOUD_MODEL = 'gpt-4o-mini';

/** 结果行文案（纯函数——双端同形,测可断言）。 */
export function testResultLine(r: CloudEndpointTest): string {
  if (r.ok) return `✓ 连通 · ${r.latency_ms}ms`;
  return `✗ 失败 · ${r.status ? `HTTP ${r.status}` : '无响应'}${r.err ? ` · ${r.err}` : ''}`;
}

export type ReadEndpointFn = () => Promise<CloudEndpoint | null>;
export type WriteEndpointFn = (baseUrl: string, model: string) => Promise<void>;
export type TestEndpointFn = (baseUrl: string, model: string) => Promise<CloudEndpointTest>;

export function AICloudEndpointPanel(props: {
  readEndpoint: ReadEndpointFn;
  writeEndpoint: WriteEndpointFn;
  /** 可选: 未注入则不显「测试连接」按钮。 */
  testEndpoint?: TestEndpointFn;
  /** 写成功（保存/回缺省）后回调——宿主刷行。 */
  onSaved?: () => void;
}): ReactElement {
  const { readEndpoint, writeEndpoint, testEndpoint, onSaved } = props;
  const [ep, setEp] = useState<CloudEndpoint | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testRes, setTestRes] = useState<CloudEndpointTest | null>(null);

  useEffect(() => {
    let alive = true;
    readEndpoint().then((r) => {
      if (!alive) return;
      if (r) {
        setEp(r);
        setBaseUrl(r.base_url_is_default ? '' : r.base_url); // 缺省字段留空（placeholder 示缺省）
        setModel(r.model_is_default ? '' : r.model);
        setLoadErr('');
      } else {
        setEp(null);
        setLoadErr('读取失败');
      }
    });
    return () => { alive = false; };
  }, [readEndpoint]);

  const load = async (): Promise<void> => {
    const r = await readEndpoint();
    if (r) {
      setEp(r);
      setBaseUrl(r.base_url_is_default ? '' : r.base_url);
      setModel(r.model_is_default ? '' : r.model);
      setLoadErr('');
    } else {
      setEp(null);
      setLoadErr('读取失败');
    }
  };

  const write = async (b: string, m: string, okMsg: string): Promise<void> => {
    setBusy(true); setErr(''); setNotice(''); setTestRes(null);
    try {
      await writeEndpoint(b, m); // reject=Err 原文
      setNotice(okMsg);
      await load();
      onSaved?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const save = () => write(baseUrl.trim(), model.trim(), '端点已保存 · 云端 AI 即时生效');
  const reset = () => write('', '', '已回缺省端点');

  const test = async (): Promise<void> => {
    if (!testEndpoint) return;
    setTesting(true); setErr(''); setNotice(''); setTestRes(null);
    try {
      setTestRes(await testEndpoint(baseUrl.trim(), model.trim())); // 纯探测不写
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e)); // 前缀校验/降级 Err 原文
    } finally {
      setTesting(false);
    }
  };

  const bothDefault = !!ep && ep.base_url_is_default && ep.model_is_default;

  return (
    <section className="aurora-ai-ep" aria-label="云 AI 端点">
      {ep && (
        <p data-testid="ai-endpoint-status" className="aurora-ai-ep-line">
          当前 {ep.base_url} · {ep.model}{bothDefault ? '（缺省）' : ''}
        </p>
      )}
      <p className="aurora-ai-ep-hint">
        OpenAI 兼容端点（代理 / 网关 / 私有部署）。留空=回缺省 {DEFAULT_CLOUD_BASE_URL} + {DEFAULT_CLOUD_MODEL}
      </p>
      {loadErr && <p role="alert" data-testid="ai-endpoint-load-err" className="aurora-ai-ep-err">{loadErr}</p>}
      {err && <p role="alert" data-testid="ai-endpoint-err" className="aurora-ai-ep-err">{err}</p>}
      {notice && <p role="status" data-testid="ai-endpoint-notice" className="aurora-ai-ep-notice">{notice}</p>}
      {testRes && (
        <p
          role="status"
          data-testid="ai-endpoint-test"
          className={`aurora-ai-ep-test aurora-ai-ep-test-${testRes.ok ? 'ok' : 'fail'}`}
        >
          {testResultLine(testRes)}
        </p>
      )}
      <div className="aurora-ai-ep-row">
        <input
          className="aurora-ai-ep-input"
          type="url"
          aria-label="云端 AI 端点地址"
          placeholder={DEFAULT_CLOUD_BASE_URL}
          value={baseUrl}
          onChange={(e) => { setBaseUrl(e.target.value); setErr(''); }}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <input
          className="aurora-ai-ep-input"
          aria-label="云端 AI 模型名"
          placeholder={DEFAULT_CLOUD_MODEL}
          value={model}
          onChange={(e) => { setModel(e.target.value); setErr(''); }}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
      </div>
      <div className="aurora-ai-ep-actions">
        {testEndpoint && (
          <button
            type="button"
            className="aurora-ai-ep-btn"
            disabled={testing || busy}
            onClick={() => { void test(); }}
            title="探测 GET {端点}/models——不保存;留空=测当前生效端点"
          >
            {testing ? '测试中…' : '测试连接'}
          </button>
        )}
        <button type="button" className="aurora-ai-ep-btn aurora-ai-ep-primary" disabled={busy} onClick={() => { void save(); }}>保存</button>
        <button type="button" className="aurora-ai-ep-btn" disabled={busy || bothDefault} onClick={() => { void reset(); }}>回缺省</button>
      </div>
      <style>{`
        .aurora-ai-ep { display: flex; flex-direction: column; gap: 8px; padding: 12px; max-width: 520px; }
        .aurora-ai-ep-line { margin: 0; font-size: 12px; color: var(--text-secondary, #9aa7b4); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-ep-hint { margin: 0; font-size: 11px; color: var(--text-secondary, #9aa7b4); opacity: .8; } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-ep-row { display: flex; gap: 8px; flex-wrap: wrap; }
        .aurora-ai-ep-input { flex: 1; min-width: 180px; padding: 6px 10px; font-size: 13px; border-radius: 6px; border: 1px solid var(--text-tertiary, #5a6672); background: var(--bg-surface, #162235); color: var(--text-primary, #e8edf2); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-ep-actions { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
        .aurora-ai-ep-btn { padding: 6px 12px; font-size: 13px; border-radius: 6px; border: 1px solid var(--text-tertiary, #5a6672); background: transparent; color: var(--text-primary, #e8edf2); cursor: pointer; } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-ep-btn:disabled { opacity: .5; cursor: not-allowed; }
        .aurora-ai-ep-primary { border-color: var(--brand, #2dd4bf); color: var(--brand, #2dd4bf); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-ep-err { margin: 0; font-size: 12px; color: var(--danger, #e85d5d); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-ep-notice { margin: 0; font-size: 12px; color: var(--success, #3ddb8e); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-ep-test { margin: 0; font-size: 12px; } /* u02-allow: 纯布局 */
        .aurora-ai-ep-test-ok { color: var(--success, #3ddb8e); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-ep-test-fail { color: var(--danger, #e85d5d); } /* u02-allow: CSS 变量 fallback 降级保险值 */
      `}</style>
    </section>
  );
}
