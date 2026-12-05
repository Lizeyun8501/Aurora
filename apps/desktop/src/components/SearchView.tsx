/**
 * F-08 段②: 全局搜索视图——命令面板「进入全局搜索」落地真页面。
 *
 * - 数据: cmd_search_advanced（A-09 同源链——DesktopShell/CommandPalette
 *   已走此命令;本视图为专页形态: 全宽列表+徽章+模式切换）;
 * - 徽章: bm25/vector/both 三态（与 CommandPalette 同源文案与色语义——
 *   紫软底=语义相关/天蓝软底=精确+语义;文本+title aria——U-04 同款纪律
 *   非纯色语义）;
 * - 双模式: 关键词（纯 BM25）/语义（hybrid RRF）——切换即重查;
 * - 降级态: hybrid 不可达（invoke 失败/无向量建置）→ 显式降级横幅
 *   +自动回退 BM25 重查（同桌面降级语义——禁静默假语义）;
 * - 空态: 无命中→「无匹配」+建议面（语法帮助文案）;warnings 透出禁静默。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import tokens from '../design/tokens';

export interface SearchViewProps {
  /** Tauri 桥（null=browser-mock——空态明示） */
  invoke: ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null;
  /** 打开笔记（点击结果行） */
  openNote: (noteId: string) => void;
  /** palette「进入全局搜索」预填串（aurora:search-jump detail.query） */
  initialQuery: string;
}

/** A-09 RawHit（mirror advanced_search.rs AdvancedHit——F-08 段① search.ts 同契约束）。 */
interface RawHit {
  note_id: string;
  title: string;
  snippet: string;
  rrf_score: number;
  match_source: 'bm25' | 'vector' | 'both';
  semantic_hint: string | null;
}

interface AdvancedResp {
  hits: RawHit[];
  warnings: string[];
  elapsed_ms: number;
}

/** 徽章色语义（CommandPalette 同源——紫软底/天蓝软底+文本）。 */
const BADGE = {
  vector: {
    label: '语义相关',
    title: '语义召回：不含查询关键词，按含义匹配（本地向量）',
    bg: 'rgba(167, 139, 250, 0.18)', /* u02-allow: 紫软底 alpha */
    border: 'rgba(167, 139, 250, 0.45)',
    color: tokens.color.calPurple,
  },
  both: {
    label: '精确 + 语义',
    title: '精确 + 语义：关键词与含义两路均命中（RRF 融合）',
    bg: 'rgba(56, 189, 248, 0.16)', /* u02-allow: 天蓝软底 alpha */
    border: 'rgba(56, 189, 248, 0.45)',
    color: tokens.color.cpSky,
  },
} as const;

export default function SearchView({ invoke, openNote, initialQuery }: SearchViewProps) {
  const [query, setQuery] = useState(initialQuery);
  const [semantic, setSemantic] = useState(true);
  const [hits, setHits] = useState<RawHit[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  /** 降级态: hybrid 不可达（错误/无向量建置）——显式横幅+已自动回退 BM25 */
  const [degraded, setDegraded] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const run = useCallback(
    async (q: string, sem: boolean) => {
      if (!invoke || !q.trim()) {
        setHits([]);
        setWarnings([]);
        setElapsed(null);
        setDegraded(null);
        setErr(null);
        return;
      }
      setLoading(true);
      setErr(null);
      try {
        const r = (await invoke('cmd_search_advanced', {
          query: q,
          mode: sem ? 'hybrid' : null,
        })) as AdvancedResp;
        setHits(r.hits ?? []);
        setWarnings(r.warnings ?? []);
        setElapsed(r.elapsed_ms ?? null);
        setDegraded(null);
      } catch (e) {
        if (sem) {
          /* 降级语义: hybrid 不可达→显式横幅+自动回退 BM25 重查（禁静默假语义） */
          const msg = e instanceof Error ? e.message : String(e);
          setDegraded(`语义检索不可达（${msg}）——已自动回退关键词检索`);
          try {
            const r = (await invoke('cmd_search_advanced', {
              query: q,
              mode: null,
            })) as AdvancedResp;
            setHits(r.hits ?? []);
            setWarnings(r.warnings ?? []);
            setElapsed(r.elapsed_ms ?? null);
          } catch (e2) {
            setHits([]);
            setErr(e2 instanceof Error ? e2.message : String(e2));
          }
        } else {
          setHits([]);
          setErr(e instanceof Error ? e.message : String(e));
        }
      } finally {
        setLoading(false);
      }
    },
    [invoke],
  );

  /* 初始+模式切换重查（initialQuery 预填即首查——palette 跳入即出结果） */
  useEffect(() => {
    if (initialQuery.trim()) run(initialQuery, semantic);
    else inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  const toggleSemantic = () => {
    const next = !semantic;
    setSemantic(next);
    if (query.trim()) run(query, next);
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    run(query, semantic);
  };

  return (
    <div
      role="search"
      aria-label="全局搜索"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: tokens.spacing.md,
        padding: tokens.spacing.xl,
        minHeight: 0,
        flex: 1,
        overflowY: 'auto',
      }}
    >
      {/* 搜索框+双模式切换 */}
      <form onSubmit={onSubmit} style={{ display: 'flex', gap: tokens.spacing.sm, alignItems: 'center' }}>
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索笔记（关键词 / 语义混合检索）…"
          aria-label="搜索关键词"
          style={{
            flex: 1,
            padding: `${tokens.spacing.sm} ${tokens.spacing.md}`,
            background: tokens.color.bgElevated,
            color: tokens.color.fgPrimary,
            border: '1px solid rgba(255,255,255,0.12)', /* u02-allow: 白色系装饰 alpha */
            borderRadius: tokens.radius.md,
            fontSize: tokens.typography.body.size,
            outline: 'none',
          }}
        />
        <button
          type="button"
          onClick={toggleSemantic}
          aria-pressed={semantic}
          title={semantic ? '语义混合检索（BM25+向量 RRF 融合）——当前开启' : '纯关键词检索（BM25）——当前模式'}
          style={{
            padding: `${tokens.spacing.sm} ${tokens.spacing.md}`,
            background: semantic ? tokens.color.accentPrimary : 'transparent',
            color: semantic ? tokens.color.fgOnPrimary : tokens.color.fgSecondary,
            border: `1px solid ${semantic ? tokens.color.accentPrimary : 'rgba(255,255,255,0.12)'}`, /* u02-allow: 白色系装饰 alpha */
            borderRadius: tokens.radius.md,
            cursor: 'pointer',
            fontSize: tokens.typography.caption.size,
            whiteSpace: 'nowrap',
          }}
        >
          {semantic ? '语义混合 开' : '关键词'}
        </button>
        <button
          type="submit"
          disabled={loading}
          style={{
            padding: `${tokens.spacing.sm} ${tokens.spacing.md}`,
            background: 'transparent',
            color: tokens.color.fgSecondary,
            border: '1px solid rgba(255,255,255,0.12)', /* u02-allow: 白色系装饰 alpha */
            borderRadius: tokens.radius.md,
            cursor: loading ? 'wait' : 'pointer',
            fontSize: tokens.typography.caption.size,
          }}
        >
          {loading ? '检索中…' : '搜索'}
        </button>
      </form>

      {/* 降级横幅（hybrid 不可达——显式回退说明） */}
      {degraded && (
        <div
          role="status"
          style={{
            padding: `${tokens.spacing.sm} ${tokens.spacing.md}`,
            background: 'rgba(245, 158, 11, 0.12)', /* u02-allow: 琥珀软底 alpha */
            color: tokens.color.semanticWarning,
            border: '1px solid rgba(245, 158, 11, 0.35)', /* u02-allow: 琥珀软底 alpha */
            borderRadius: tokens.radius.md,
            fontSize: tokens.typography.caption.size,
          }}
        >
          ⚠ {degraded}
        </div>
      )}

      {/* 解析警告（运算符错误/回落——禁静默） */}
      {warnings.length > 0 && (
        <div
          role="status"
          style={{
            padding: `${tokens.spacing.sm} ${tokens.spacing.md}`,
            background: 'rgba(245, 158, 11, 0.08)', /* u02-allow: 琥珀软底 alpha */
            color: tokens.color.fgSecondary,
            border: '1px solid rgba(245, 158, 11, 0.2)', /* u02-allow: 琥珀软底 alpha */
            borderRadius: tokens.radius.md,
            fontSize: tokens.typography.caption.size,
          }}
        >
          {warnings.map((w, i) => (
            <div key={i}>· {w}</div>
          ))}
        </div>
      )}

      {/* 错误条+重试 */}
      {err && (
        <div role="alert" style={{ padding: tokens.spacing.md, color: tokens.color.semanticWarning }}>
          检索失败: {err}
          <button onClick={() => run(query, semantic)} style={{ marginLeft: tokens.spacing.md, cursor: 'pointer' }}>
            重试
          </button>
        </div>
      )}

      {/* 耗时（perf 可观测面——毫秒级展示） */}
      {elapsed !== null && hits.length > 0 && (
        <div style={{ fontSize: tokens.typography.caption.size, color: tokens.color.fgSecondary }}>
          {hits.length} 条结果 · {elapsed} ms
        </div>
      )}

      {/* 结果列表 */}
      {hits.length === 0 && !loading && !err && query.trim() && !degraded ? (
        <div style={{ padding: tokens.spacing.xl, color: tokens.color.fgSecondary }}>
          无匹配结果。可尝试:
          <ul style={{ marginTop: tokens.spacing.sm, color: tokens.color.fgSecondary, listStyle: 'disc', paddingLeft: 20 }}>
            <li>切换「语义混合」模式（按含义召回——无关键词共现也能命中）</li>
            <li>简化关键词或检查拼写</li>
            <li>高级语法: <code>tag:工作</code> · <code>due:today</code> · <code>-排除词</code></li>
          </ul>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {hits.map((r, i) => {
            const badge = r.match_source === 'vector' ? BADGE.vector : r.match_source === 'both' ? BADGE.both : null;
            return (
              <button
                key={r.note_id + i}
                onClick={() => openNote(r.note_id)}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: 2,
                  textAlign: 'left',
                  padding: `${tokens.spacing.md} ${tokens.spacing.md}`,
                  background: 'transparent',
                  borderBottom: '1px solid rgba(255,255,255,0.06)', /* u02-allow: 白色系装饰 alpha */
                  border: 'none',
                  borderTop: i === 0 ? 'none' : undefined,
                  cursor: 'pointer',
                  color: tokens.color.fgPrimary,
                  width: '100%',
                }}
                aria-label={`打开笔记 ${r.title}${badge ? `（${badge.label}命中）` : '（关键词命中）'}`}
              >
                <span style={{ fontWeight: 500, fontSize: tokens.typography.body.size }}>
                  {r.title || '（无标题）'}
                  {badge && (
                    <span
                      title={badge.title}
                      style={{
                        marginLeft: 6,
                        padding: '1px 6px',
                        borderRadius: 999,
                        fontSize: 11,
                        background: badge.bg,
                        color: badge.color,
                        border: `1px solid ${badge.border}`,
                      }}
                    >
                      {badge.label}
                    </span>
                  )}
                  <span
                    style={{ marginLeft: 8, fontSize: 10, color: tokens.color.fgSecondary }}
                    title={`RRF 融合分（k=60）`}
                  >
                    {r.rrf_score.toFixed(3)}
                  </span>
                </span>
                {r.semantic_hint && (
                  <span style={{ fontSize: tokens.typography.caption.size, color: tokens.color.calPurple }}>
                    {r.semantic_hint}
                  </span>
                )}
                {r.snippet && (
                  <span
                    style={{
                      fontSize: tokens.typography.caption.size,
                      color: tokens.color.fgSecondary,
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {r.snippet}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
