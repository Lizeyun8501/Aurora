/**
 * V33-#4（Bravo · TA 12-31 23:45「执行 V33」一元门;开工令 leo-request-V33-4）: 调用面状态透明
 * ——上次 AI 调用元数据。段① Leo 落槽内 last_meta 只读旁路（不改 chat 返形）;本文件=双端同形
 * 文案纯函数（desktop LiquifyReview 头部 / mobile AgentView 尾部同一行字）。
 *
 * 契约: `{ok:true,provider,latency_ms,strategy,at_unix}` / `{ok:false,err}`（「尚无 AI 调用」/降级文案）。
 */

export type AiCallMeta = {
  ok: boolean;
  provider?: 'local' | 'cloud';
  latency_ms?: number;
  strategy?: string;
  at_unix?: number;
  err?: string;
};

/** 显示行: Ok→「上次 AI 调用 · 云端 · 1.2s」（失败记录 ok:false 带 provider→加「· 失败」——Leo 段① 契约:
 *  失败也记 provider/latency 无 err 字段;no_route 不记）;err（无 provider）→灰字原文（「尚无 AI 调用」如实）。 */
export function callMetaLine(m: AiCallMeta): string {
  if (!m.provider) return m.err ?? '尚无 AI 调用';
  const who = m.provider === 'cloud' ? '云端' : '本地';
  const sec = ((m.latency_ms ?? 0) / 1000).toFixed(1);
  const tail = m.ok ? '' : ' · 失败';
  return `上次 AI 调用 · ${who} · ${sec}s${m.strategy === 'cloud_only' ? ' · 仅云端' : ''}${tail}`;
}
