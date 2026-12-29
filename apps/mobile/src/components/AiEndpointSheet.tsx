/**
 * V31-#1 段③（Bravo · TA 12-27 20:29「执行 V31」一元门）: 云端 AI 端点设置浮层。
 *
 * 契约: platform.getCloudEndpoint()/setCloudEndpoint(baseUrl, model)（JSON 桥透传——
 * Err 原文可达 alert）。**空串=回缺省**（core 侧清键+热替换）;缺省值回填显示
 * （api.openai.com/v1 + gpt-4o-mini,is_default 对标注）。照 AiKeySheet 观感体系。
 */
import React, { useEffect, useState } from 'react';
import { platform, DEFAULT_CLOUD_BASE_URL, DEFAULT_CLOUD_MODEL, testResultLine, type CloudEndpoint, type CloudEndpointTest } from '../adapters/androidPlatform';
import { I } from './primitives';

export function AiEndpointSheet({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const [ep, setEp] = useState<CloudEndpoint | null>(null);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [busy, setBusy] = useState(false);
  /* V32-#2 段③: 测试连接——纯探测不写;输入框空=测当前生效端点 */
  const [testing, setTesting] = useState(false);
  const [testRes, setTestRes] = useState<CloudEndpointTest | null>(null);
  const test = () => {
    setTesting(true); setErr(''); setNotice(''); setTestRes(null);
    const r = platform.testCloudEndpoint(baseUrl.trim(), model.trim());
    setTestRes(r);
    setTesting(false);
  };

  const load = () => {
    const r = platform.getCloudEndpoint();
    if (r.ok && r.endpoint) {
      setEp(r.endpoint);
      // 缺省字段留空显示（placeholder 示缺省值）——用户自定字段回填
      setBaseUrl(r.endpoint.base_url_is_default ? '' : r.endpoint.base_url);
      setModel(r.endpoint.model_is_default ? '' : r.endpoint.model);
      setErr('');
    } else {
      setEp(null);
      setErr(r.err ?? '读取失败');
    }
  };
  useEffect(load, []);

  const save = () => {
    setBusy(true);
    const r = platform.setCloudEndpoint(baseUrl.trim(), model.trim());
    setBusy(false);
    if (r.ok) { load(); onSaved?.(); setNotice('端点已保存 · 云端 AI 即时生效'); }
    else setErr(r.err ?? '保存失败');
  };
  const reset = () => {
    setBusy(true);
    const r = platform.setCloudEndpoint('', '');
    setBusy(false);
    if (r.ok) { load(); onSaved?.(); setNotice('已回缺省端点'); }
    else setErr(r.err ?? '回缺省失败');
  };

  return (
    <>
      <div className="sheet-mask" onClick={onClose} />
      <div className="sheet" role="dialog" aria-label="云端 AI 端点">
        <div className="sheet-grab" />
        <div className="sheet-head">
          <span className="sheet-title">🌐 云端 AI 端点</span>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">{I.x}</button>
        </div>
        <div className="sheet-body">
          {ep && (
            <div style={{ fontSize: 12, opacity: 0.8, marginBottom: 8 }} data-testid="ai-endpoint-status">
              当前 {ep.base_url} · {ep.model}
              {ep.base_url_is_default && ep.model_is_default ? '（缺省）' : ''}
            </div>
          )}
          <div style={{ fontSize: 11, opacity: 0.7, marginBottom: 6 }}>
            OpenAI 兼容端点（代理 / 网关 / 私有部署）。留空=回缺省 {DEFAULT_CLOUD_BASE_URL} + {DEFAULT_CLOUD_MODEL}
          </div>
          {err && <div role="alert" style={{ color: 'var(--danger)', fontSize: 12, marginBottom: 6 }}>{err}</div>}
          {notice && <div role="status" style={{ color: 'var(--success, green)', fontSize: 12, marginBottom: 6 }}>{notice}</div>}
          {testRes && (
            <div role="status" data-testid="ai-endpoint-test" style={{ fontSize: 12, marginBottom: 6, color: testRes.ok ? 'var(--success, green)' : 'var(--danger)' }}>
              {testResultLine(testRes)}
            </div>
          )}
          <input
            className="input"
            type="url"
            aria-label="云端 AI 端点地址"
            placeholder={DEFAULT_CLOUD_BASE_URL}
            value={baseUrl}
            onChange={(e) => { setBaseUrl(e.target.value); setErr(''); }}
            autoCapitalize="off"
            autoCorrect="off"
          />
          <input
            className="input"
            aria-label="云端 AI 模型名"
            placeholder={DEFAULT_CLOUD_MODEL}
            value={model}
            onChange={(e) => { setModel(e.target.value); setErr(''); }}
            style={{ marginTop: 8 }}
            autoCapitalize="off"
            autoCorrect="off"
          />
          <div className="capture-actions">
            <button className="btn btn-secondary" disabled={testing} style={{ opacity: testing ? 0.6 : 1 }} onClick={test}>{testing ? '测试中…' : '测试连接'}</button>
            <button className="btn btn-primary" disabled={busy} style={{ opacity: busy ? 0.5 : 1 }} onClick={save}>保存</button>
            <button className="btn btn-secondary" disabled={busy || (!!ep && ep.base_url_is_default && ep.model_is_default)} style={{ opacity: !busy && ep && !(ep.base_url_is_default && ep.model_is_default) ? 1 : 0.5 }} onClick={reset}>回缺省</button>
          </div>
        </div>
      </div>
    </>
  );
}
