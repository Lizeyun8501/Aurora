/**
 * V30-#2 段③（Bravo · TA 12-26 00:28 拍板 SealedKv 降级档）: 云端 AI key 设置浮层。
 *
 * 契约: platform.getCloudApiKeyStatus()/setCloudApiKey()（JSON 桥透传——Err 原文可达
 * toast,永不抛视图层）;状态三态与 desktop AICloudKeyModal 同语义（未配置/已配置掩码/已激活）。
 * 照 sheets.tsx 既有 sheet 观感体系（sheet-mask/sheet/sheet-grab/sheet-head/sheet-body）。
 */
import React, { useEffect, useState } from 'react';
import { platform, type CloudKeyStatus } from '../adapters/androidPlatform';
import { I } from './primitives';

export function AiKeySheet({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const [status, setStatus] = useState<CloudKeyStatus | null>(null);
  const [err, setErr] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = () => {
    const r = platform.getCloudApiKeyStatus();
    if (r.ok) { setStatus(r.status ?? null); setErr(''); }
    else { setStatus(null); setErr(r.err ?? '读取失败'); }
  };
  useEffect(load, []);

  const save = () => {
    const k = key.trim();
    if (!k) return;
    setBusy(true);
    const r = platform.setCloudApiKey(k);
    setBusy(false);
    if (r.ok) { setKey(''); load(); onSaved?.(); setNotice('已保存 · 云端 AI 即时生效'); }
    else setErr(r.err ?? '保存失败');
  };
  const clear = () => {
    setBusy(true);
    const r = platform.setCloudApiKey('');
    setBusy(false);
    if (r.ok) { load(); onSaved?.(); setNotice('已清除云端 key'); }
    else setErr(r.err ?? '清除失败');
  };

  // 降级披露（Leo 455bc28 建议采纳）: mobile 无系统钥匙串/Keystore 接入——
  // has_key 且 alg!=='keychain-v1' 即「未接入系统密钥库」恒真（dek-v1=DEK 保管库密封 0600,
  // Android 应用私有目录沙箱边界——如实陈述强度,不谎称钥匙串）。
  const degraded = !!status?.has_key && status.alg !== 'keychain-v1';

  return (
    <>
      <div className="sheet-mask" onClick={onClose} />
      <div className="sheet" role="dialog" aria-label="云端 AI 密钥">
        <div className="sheet-grab" />
        <div className="sheet-head">
          <span className="sheet-title">🔑 云端 AI 密钥</span>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">{I.x}</button>
        </div>
        <div className="sheet-body">
          {status && (
            <div style={{ fontSize: 12, opacity: 0.8, marginBottom: 8 }} data-testid="ai-key-status">
              {status.has_key
                ? <>已保存 {status.masked} · {status.active ? '云端 AI 已激活' : '未激活'}</>
                : '尚未配置密钥'}
            </div>
          )}
          {degraded && (
            <div role="note" style={{ fontSize: 11, opacity: 0.75, marginBottom: 6 }} data-testid="ai-key-degraded-note">
              ⚠️ 未接入系统密钥库——密钥以保管库密封（{status?.alg}）存于应用私有目录
            </div>
          )}
          {err && <div role="alert" style={{ color: 'var(--danger)', fontSize: 12, marginBottom: 6 }}>{err}</div>}
          {notice && <div role="status" style={{ color: 'var(--success, green)', fontSize: 12, marginBottom: 6 }}>{notice}</div>}
          <input
            className="input"
            type="password"
            aria-label="云端 AI 密钥输入"
            placeholder="粘贴 API Key（OpenAI 兼容端点）"
            value={key}
            onChange={(e) => { setKey(e.target.value); setErr(''); }}
            autoFocus
            autoCapitalize="off"
            autoCorrect="off"
          />
          <div className="capture-actions">
            <button className="btn btn-primary" disabled={!key.trim() || busy} style={{ opacity: key.trim() && !busy ? 1 : 0.5 }} onClick={save}>保存</button>
            <button className="btn btn-secondary" disabled={!status?.has_key || busy} style={{ opacity: status?.has_key && !busy ? 1 : 0.5 }} onClick={clear}>清除</button>
          </div>
        </div>
      </div>
    </>
  );
}
