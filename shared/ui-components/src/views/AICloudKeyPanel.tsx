/**
 * V29-#1 段三 3a: 云 AI 密钥面板（S-03 存储层升级的用户可见面——真消费方）。
 *
 * shared 定位: 纯展示+宿主注入（B1 NoteActionsMenu 同型——desktop=tauri invoke
 * 适配;mobile=桥;mock=直返）。**安全契约: 本件永不接触全 key 回显**——status 仅
 * 含 masked（尾 4 位）;写入单向（宿主把输入送 save 后即清空输入框）。
 *
 * 三态（alg 驱动——存储形用户可见,不静默）:
 *   keychain-v1 → 「已存于系统钥匙串（尾号 xxxx）」
 *   dek-v1      → 「已存于本地保管库（加密）——系统钥匙串不可用（尾号 xxxx）」
 *   未设        → 「未设置」
 * 失败=role=alert 原文（vault 锁定/keychain Err——fail-closed 不吞）。
 */
import { useEffect, useState, type ReactElement } from 'react';

/** 宿主注入: 读状态（失败→null=「读取失败」态,不造假「未设置」）。 */
export type CloudKeyStatus = {
  has_key: boolean;
  /** seal_alg 原值（"keychain-v1" | "dek-v1" | 其他未知串——UI 按字面显示兜底）。 */
  alg: string | null;
  /** 掩码尾 4 位（如 "…abcd"）;无 key=null。全 key 永不出现在此类型。 */
  masked: string | null;
  /** V30-#1 段③: 云端 provider 热替换态。true=已激活（即时生效）;false=已设未激活
   *  （宿主保守形——重启后激活）;undefined=宿主未实现段③（不显激活行,零破坏）。 */
  active?: boolean;
};
export type ReadCloudKeyStatusFn = () => Promise<CloudKeyStatus | null>;
/** 宿主注入: 写（空串=清除;失败 throw——原文透传本件不吞）。 */
export type WriteCloudKeyFn = (key: string) => Promise<void>;

export function cloudKeyStatusLine(s: CloudKeyStatus | null): { kind: 'kc' | 'vault' | 'none' | 'err'; text: string } {
  if (!s) return { kind: 'err', text: '密钥状态读取失败（稍后重试或检查保管库）' };
  if (!s.has_key) return { kind: 'none', text: '未设置' };
  const tail = s.masked ?? '…';
  if (s.alg === 'keychain-v1') return { kind: 'kc', text: `已存于系统钥匙串（尾号 ${tail}）` };
  if (s.alg === 'dek-v1') return { kind: 'vault', text: `已存于本地保管库（加密）——系统钥匙串不可用（尾号 ${tail}）` };
  return { kind: 'vault', text: `已存于本地保管库（加密）——存储形 ${s.alg}（尾号 ${tail}）` };
}

/** V30-#1 激活行（云端 provider 态）: 三态——true 即时生效 / false 重启后激活 /
 * undefined（段③未实现或无 key）→ null 不显。无 key 恒 null（激活以 key 为前提）。 */
export function cloudKeyActiveLine(s: CloudKeyStatus | null): string | null {
  if (!s || !s.has_key || s.active === undefined) return null;
  return s.active ? '云端 AI 已激活（即时生效）' : '已设置——重启后激活云端 AI';
}

export function AICloudKeyPanel(props: {
  readStatus: ReadCloudKeyStatusFn;
  writeKey: WriteCloudKeyFn;
}): ReactElement {
  const { readStatus, writeKey } = props;
  const [status, setStatus] = useState<CloudKeyStatus | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [input, setInput] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const refresh = async (r: ReadCloudKeyStatusFn) => {
    const s = await r();
    setStatus(s);
    setLoaded(true);
  };

  useEffect(() => {
    let alive = true;
    readStatus().then((s) => {
      if (alive) {
        setStatus(s);
        setLoaded(true);
      }
    });
    return () => { alive = false; };
  }, [readStatus]);

  const line = cloudKeyStatusLine(status);
  const activeLine = cloudKeyActiveLine(status);

  const save = async () => {
    if (!input) return;
    setBusy(true);
    setErr(null);
    try {
      await writeKey(input);
      setInput('');
      setShow(false);
      await refresh(readStatus);
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    setErr(null);
    try {
      await writeKey('');
      await refresh(readStatus);
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="aurora-ai-key" aria-label="云 AI 密钥">
      <h3 className="aurora-ai-key-title">云 AI 密钥</h3>
      <p role="status" data-testid="ai-key-status" className={`aurora-ai-key-line aurora-ai-key-line-${line.kind}`}>
        {!loaded ? '读取中…' : line.text}
      </p>
      {activeLine && (
        <p data-testid="ai-key-active" className="aurora-ai-key-line aurora-ai-key-active">{activeLine}</p>
      )}
      <div className="aurora-ai-key-row">
        <input
          type={show ? 'text' : 'password'}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && input && !busy) void save();
          }}
          aria-label="API 密钥"
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          className="aurora-ai-key-input"
          placeholder="粘贴 API 密钥"
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-pressed={show}
          aria-label={show ? '隐藏密钥' : '显示密钥'}
          disabled={busy}
          className="aurora-ai-key-btn"
        >
          {show ? '隐藏' : '显示'}
        </button>
        <button type="button" onClick={() => void save()} disabled={!input || busy} className="aurora-ai-key-btn aurora-ai-key-primary">
          保存
        </button>
        <button
          type="button"
          onClick={() => void clear()}
          disabled={busy || !(status && status.has_key)}
          aria-label="清除已存密钥"
          className="aurora-ai-key-btn"
        >
          清除
        </button>
      </div>
      {err && (
        <p role="alert" data-testid="ai-key-err" className="aurora-ai-key-err">
          {err}
        </p>
      )}
      <style>{`
        .aurora-ai-key { display: flex; flex-direction: column; gap: 8px; padding: 12px; max-width: 520px; }
        .aurora-ai-key-title { margin: 0; font-size: 14px; color: var(--text-primary, #e8edf2); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-key-line { margin: 0; font-size: 12px; color: var(--text-secondary, #9aa7b4); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-key-line-kc { color: var(--success, #3ddb8e); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-key-line-err { color: var(--danger, #e85d5d); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-key-active { color: var(--brand, #2dd4bf); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-key-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
        .aurora-ai-key-input { flex: 1; min-width: 180px; padding: 6px 10px; font-size: 13px; border-radius: 6px; border: 1px solid var(--text-tertiary, #5a6672); background: var(--bg-surface, #162235); color: var(--text-primary, #e8edf2); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-key-btn { padding: 6px 12px; font-size: 13px; border-radius: 6px; border: 1px solid var(--text-tertiary, #5a6672); background: transparent; color: var(--text-primary, #e8edf2); cursor: pointer; } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-key-btn:disabled { opacity: .5; cursor: not-allowed; }
        .aurora-ai-key-primary { border-color: var(--brand, #2dd4bf); color: var(--brand, #2dd4bf); } /* u02-allow: CSS 变量 fallback 降级保险值 */
        .aurora-ai-key-err { margin: 0; font-size: 12px; color: var(--danger, #e85d5d); } /* u02-allow: CSS 变量 fallback 降级保险值 */
      `}</style>
    </section>
  );
}
