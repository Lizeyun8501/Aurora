import { tokens } from '../design/tokens';
/**
 * DK-链接图谱原型（2.1 尾巴之二）— 全库 wiki 链接图谱视图。
 *
 * - 数据：cmd_links_graph() → {nodes, edges, truncated}（锁定篇参与
 *   title 空 → 显示短 id；悬挂目标虚节点虚线边；80 节点 degree 裁剪）；
 * - 布局：静态预计算力导向（spring-embedder 简版：斥力+弹簧引力 120
 *   迭代，圆周种子——无动画，v1 诚实边界）；
 * - 呈现纪律：SVG text 原样渲染（不可信内容零 HTML interpret）；
 * - 交互 v1：节点点击跳转（onSelect 路由链）；hover 高亮邻接边+邻居；
 *   缩放/拖拽延后；invoke=null（browser-mock）或失败 → 空态降级。
 */
import React, { useMemo, useState, useEffect } from 'react';

type InvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

type GraphNode = { id: string | null; title: string; degree: number };
type GraphEdge = { srcId: string; dstTitle: string };
type LinksGraph = { nodes: GraphNode[]; edges: GraphEdge[]; truncated: boolean };
/** F-09 段①: N 跳子图（cmd_n_hop_graph——serde camelCase 镜像）。 */
type NHopNode = { id: string | null; title: string; hop: number };
type NHopGraph = { nodes: NHopNode[]; edges: GraphEdge[]; truncated: boolean; hopsUsed: number };

/** 静态力导向布局：返回每节点 [x, y]。斥力（库仑）+边弹簧（胡克）。 */
export function layoutGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
  w: number,
  h: number,
): [number, number][] {
  const n = nodes.length;
  const pos: [number, number][] = [];
  if (n === 0) return pos;
  // 圆周种子（确定性——同数据同布局）
  const R = Math.min(w, h) / 3;
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    pos.push([w / 2 + R * Math.cos(a), h / 2 + R * Math.sin(a)]);
  }
  // 节点索引辅助：id→idx / title→idx（虚节点按 title 键）
  const idxOf = new Map<string, number>();
  nodes.forEach((nd, i) => {
    if (nd.id !== null) idxOf.set(`id:${nd.id}`, i);
    idxOf.set(`t:${nd.title}`, i);
  });
  // 边 → 节点对索引（src 实节点必有 id；dst 按 title 键）
  const pairs: [number, number][] = [];
  for (const e of edges) {
    const s = idxOf.get(`id:${e.srcId}`);
    const d = idxOf.get(`t:${e.dstTitle}`);
    if (s !== undefined && d !== undefined && s !== d) pairs.push([s, d]);
  }
  // 120 迭代：斥力全部对 + 弹簧边
  const ITER = 120;
  const REPULSE = 2200;
  const SPRING_K = 90;
  for (let it = 0; it < ITER; it++) {
    const fx = new Array(n).fill(0);
    const fy = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = pos[i][0] - pos[j][0];
        let dy = pos[i][1] - pos[j][1];
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) {
          dx = (i - j) * 0.5 + 0.1;
          dy = (j - i) * 0.5 + 0.1;
          d2 = dx * dx + dy * dy;
        }
        const d = Math.sqrt(d2);
        const f = REPULSE / d2;
        fx[i] += (dx / d) * f;
        fy[i] += (dy / d) * f;
        fx[j] -= (dx / d) * f;
        fy[j] -= (dy / d) * f;
      }
    }
    for (const [s, d] of pairs) {
      const dx = pos[d][0] - pos[s][0];
      const dy = pos[d][1] - pos[s][1];
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const f = (dist - SPRING_K) * 0.02;
      fx[s] += (dx / dist) * f;
      fy[s] += (dy / dist) * f;
      fx[d] -= (dx / dist) * f;
      fy[d] -= (dy / dist) * f;
    }
    // 位移限幅（温度衰减——收敛稳定）
    const temp = 8 * (1 - it / ITER) + 0.5;
    for (let i = 0; i < n; i++) {
      const d = Math.sqrt(fx[i] * fx[i] + fy[i] * fy[i]) || 0.001;
      const step = Math.min(d, temp);
      pos[i][0] = Math.max(20, Math.min(w - 20, pos[i][0] + (fx[i] / d) * step));
      pos[i][1] = Math.max(20, Math.min(h - 20, pos[i][1] + (fy[i] / d) * step));
    }
  }
  return pos;
}

export default function GraphPanel(props: {
  invoke: InvokeFn | null;
  onSelect: (id: string) => void;
  /** F-09 段②: 当前篇 id（「以此篇为中心 N 跳」种子——InfoPanelTabs 已有 noteId 直通）。 */
  noteId?: string;
}): React.ReactElement {
  const { invoke, onSelect, noteId } = props;
  const [graph, setGraph] = useState<LinksGraph | null>(null);
  const [failed, setFailed] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  /* F-09 段②: 全图 ↔ N 跳邻域（默认全图——既有行为零回归）;深度 1-3 */
  const [mode, setMode] = useState<'global' | 'nhop'>('global');
  const [hops, setHops] = useState<1 | 2 | 3>(1);
  const [nhop, setNhop] = useState<NHopGraph | null>(null);

  useEffect(() => {
    let alive = true;
    if (!invoke) {
      setGraph({ nodes: [], edges: [], truncated: false });
      return () => {
        alive = false;
      };
    }
    invoke('cmd_links_graph', {})
      .then((g) => {
        if (alive) setGraph(g as LinksGraph);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [invoke]);

  /* F-09 段②: N 跳邻域数据（mode=nhop 且有种子——失败降级 n-hop 空态不炸全图） */
  useEffect(() => {
    if (mode !== 'nhop' || !invoke || !noteId) {
      setNhop(null);
      return;
    }
    let alive = true;
    invoke('cmd_n_hop_graph', { seedId: noteId, hops })
      .then((g) => {
        if (alive) setNhop(g as NHopGraph);
      })
      .catch(() => {
        if (alive) setNhop({ nodes: [], edges: [], truncated: false, hopsUsed: hops });
      });
    return () => {
      alive = false;
    };
  }, [mode, hops, noteId, invoke]);

  /* F-09 段②: 渲染数据统一——mode 分路（nhop 节点 degree 用 hop 反向:
     种子最大越远越小——视觉层次即深度语义) */
  const renderNodes: GraphNode[] =
    mode === 'nhop' && nhop
      ? nhop.nodes.map((n) => ({ id: n.id, title: n.title, degree: Math.max(0, 8 - n.hop * 2) }))
      : graph?.nodes ?? [];
  const renderEdges: GraphEdge[] = mode === 'nhop' && nhop ? nhop.edges : graph?.edges ?? [];
  const hopsUsed = mode === 'nhop' && nhop ? nhop.hopsUsed : null;
  const truncated = mode === 'nhop' && nhop ? nhop.truncated : graph?.truncated ?? false;
  const W = 560;
  const H = 320;
  const pos = useMemo(
    () => (renderNodes.length ? layoutGraph(renderNodes, renderEdges, W, H) : []),
    [renderNodes, renderEdges],
  );

  if (failed) {
    return (
      <section style={S.box}>
        <h4 style={S.h4}>链接图谱 · 加载失败（已降级）</h4>
      </section>
    );
  }
  if (!graph) {
    return (
      <section style={S.box}>
        <h4 style={S.h4}>链接图谱 · …</h4>
      </section>
    );
  }
  /* F-09 段②: n-hop 加载态（防加载中闪空邻域态——诚实加载指示） */
  if (mode === 'nhop' && !nhop && noteId && invoke) {
    return (
      <section style={S.box}>
        <h4 style={S.h4}>本篇 {hops} 跳邻域 · …</h4>
      </section>
    );
  }
  if (renderNodes.length === 0) {
    return (
      <section style={S.box}>
        <h4 style={S.h4}>链接图谱</h4>
        {mode === 'nhop' ? (
          <p style={S.empty}>本篇暂无链接邻域（在笔记中写 [[标题]] 建立链接后可见 N 跳关系）</p>
        ) : (
          <p style={S.empty}>暂无链接关系（在笔记中写 [[标题]] 建立链接）</p>
        )}
      </section>
    );
  }

  // hover 邻接计算：节点 idx → 相邻边 idx 集
  const idxOf = new Map<string, number>();
  renderNodes.forEach((nd, i) => {
    if (nd.id !== null) idxOf.set(`id:${nd.id}`, i);
    idxOf.set(`t:${nd.title}`, i);
  });
  const edgePairs = renderEdges.map((e) => ({
    e,
    s: idxOf.get(`id:${e.srcId}`),
    d: idxOf.get(`t:${e.dstTitle}`),
  }));
  const neighborEdges =
    hover === null
      ? new Set<number>()
      : new Set(
          edgePairs
            .map((p, i) => (p.s === hover || p.d === hover ? i : -1))
            .filter((i) => i >= 0),
        );
  const neighborNodes =
    hover === null
      ? new Set<number>()
      : new Set(
          [...neighborEdges].flatMap((i) => {
            const p = edgePairs[i];
            return [p.s, p.d].filter((x): x is number => x !== undefined);
          }),
        );

  /* F-09 段③: 种子→hover 节点最短路径（n-hop 模式;BFS 无向——边集 ≤80 节点
     亚毫秒级;路径边加粗高亮+路径节点描边=「怎么走到这」可视答案） */
  const seedIdx = noteId ? idxOf.get(`id:${noteId}`) ?? null : null;
  const pathEdges = useMemo(() => {
    if (mode !== 'nhop' || hover === null || seedIdx === null || hover === seedIdx) {
      return new Set<number>();
    }
    // BFS 无向: 边可从 s→d 或 d→s 走
    const adjEdges = new Map<number, number[]>();
    edgePairs.forEach((p, i) => {
      if (p.s !== undefined) adjEdges.set(p.s, [...(adjEdges.get(p.s) ?? []), i]);
      if (p.d !== undefined && p.d !== p.s) adjEdges.set(p.d, [...(adjEdges.get(p.d) ?? []), i]);
    });
    const prev = new Map<number, number>([[seedIdx, -1]]);
    let frontier = [seedIdx];
    while (frontier.length > 0) {
      const next: number[] = [];
      for (const cur of frontier) {
        for (const ei of adjEdges.get(cur) ?? []) {
          const p = edgePairs[ei];
          const other = p.s === cur ? p.d : p.s;
          if (other !== undefined && !prev.has(other)) {
            prev.set(other, ei);
            if (other === hover) {
              // 回溯路径边
              const out = new Set<number>();
              let at = other;
              while (at !== seedIdx) {
                const ei2 = prev.get(at);
                if (ei2 === undefined || ei2 < 0) break;
                out.add(ei2);
                const p2 = edgePairs[ei2];
                at = p2.s === at ? p2.d! : p2.s!;
              }
              return out;
            }
            next.push(other);
          }
        }
      }
      frontier = next;
    }
    return new Set<number>();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, hover, seedIdx, nhop, graph]);

  return (
    <section style={S.box}>
      <h4 style={S.h4}>
        {mode === 'nhop' ? `本篇 ${hopsUsed} 跳邻域` : '链接图谱'} · {renderNodes.length} 节点 · {renderEdges.length} 边
        {truncated
          ? mode === 'nhop'
            ? ' · 已截断（邻域超 80 节点——可缩深度）'
            : ' · 已裁剪（仅显示连接最多的 80 篇）'
          : ''}
        <span style={S.meta}>（静态布局 · 点击节点跳转）</span>
      </h4>
      {/* F-09 段②: 全图 ↔ N 跳切换+深度 stepper（键盘可达+aria-pressed） */}
      <div style={S.ctl} role="group" aria-label="图谱范围与深度">
        <button
          type="button"
          aria-pressed={mode === 'global'}
          onClick={() => setMode('global')}
          style={mode === 'global' ? S.ctlOn : S.ctlOff}
        >
          全图
        </button>
        <button
          type="button"
          aria-pressed={mode === 'nhop'}
          disabled={!noteId}
          title={noteId ? '以当前篇为种子看 1-3 跳邻域' : '打开一篇笔记后可用'}
          onClick={() => setMode('nhop')}
          style={mode === 'nhop' ? S.ctlOn : S.ctlOff}
        >
          以此篇为中心
        </button>
        {mode === 'nhop' && (
          <span style={{ display: 'inline-flex', gap: 4, marginLeft: 8 }} role="group" aria-label="跳数深度">
            {[1, 2, 3].map((h) => (
              <button
                key={h}
                type="button"
                aria-pressed={hops === h}
                onClick={() => setHops(h as 1 | 2 | 3)}
                style={hops === h ? S.ctlOn : S.ctlOff}
              >
                {h} 跳
              </button>
            ))}
          </span>
        )}
      </div>
      <svg width={W} height={H} style={S.svg} role="img" aria-label="全库链接图谱">
        {edgePairs.map(({ s, d }, i) => {
          if (s === undefined || d === undefined) return null;
          const [x1, y1] = pos[s];
          const [x2, y2] = pos[d];
          const dstVirtual = renderNodes[d].id === null;
          const onPath = pathEdges.has(i);
          const hl = neighborEdges.has(i);
          return (
            <line
              key={`e${i}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={onPath ? tokens.color.accentPrimaryBright : hl ? tokens.color.graphLink : tokens.color.graphIdle}
              strokeWidth={onPath ? 2.4 : hl ? 1.6 : 1}
              strokeDasharray={dstVirtual ? '4 3' : undefined}
            />
          );
        })}
        {renderNodes.map((nd, i) => {
          const [x, y] = pos[i];
          const r = 4 + Math.min(nd.degree, 8) * 1.2;
          const label = nd.id === null ? `${nd.title}（虚）` : nd.title || nd.id.slice(0, 8);
          const dim = hover !== null && !neighborNodes.has(i);
          return (
            <g
              key={`n${i}`}
              opacity={dim ? 0.3 : 1}
              style={{ cursor: nd.id ? 'pointer' : 'default' }}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onClick={() => nd.id && onSelect(nd.id)}
            >
              <circle
                cx={x}
                cy={y}
                r={r}
                fill={nd.id === null ? tokens.color.graphRootFill : tokens.color.graphNodeFill}
                stroke={
                  mode === 'nhop' && i === seedIdx
                    ? tokens.color.accentPrimaryBright
                    : nd.id === null
                      ? tokens.color.graphIdle
                      : tokens.color.graphLink
                }
                strokeWidth={mode === 'nhop' && i === seedIdx ? 2 : 1}
              />
              <text x={x + r + 3} y={y + 3} fontSize={10} fill="#334155"> /* u02-allow: 稀有 hex（长尾属地面） */
                {label}
              </text>
            </g>
          );
        })}
      </svg>
    </section>
  );
}

const S: Record<string, React.CSSProperties> = {
  box: {
    margin: '12px 0',
    padding: '10px 12px',
    border: '1px solid #e2e8f0', /* u02-allow: 稀有 hex（长尾属地面） */
    borderRadius: 8,
    background: tokens.color.graphPanelBg,
  },
  h4: { margin: '0 0 8px', fontSize: 13, color: tokens.color.graphTitle },
  meta: { marginLeft: 8, fontWeight: 400, fontSize: 11, color: tokens.color.graphMeta },
  empty: { margin: 0, fontSize: 12, color: tokens.color.graphMeta },
  svg: { display: 'block', border: '1px solid #eef2f7', borderRadius: 6, background: '#fff' }, /* u02-allow: 稀有 hex（长尾属地面） */
  /* F-09 段②: 范围/深度控件（InfoPanelTabs tabBtn 同款语义色） */
  ctl: { display: 'flex', gap: 6, margin: '0 0 8px', alignItems: 'center', flexWrap: 'wrap' },
  ctlOn: {
    padding: '3px 10px', fontSize: 11, borderRadius: 6, cursor: 'pointer',
    border: `1px solid ${tokens.color.accentPrimaryBright}`,
    background: tokens.color.accentPrimary, color: tokens.color.fgOnPrimary,
  },
  ctlOff: {
    padding: '3px 10px', fontSize: 11, borderRadius: 6, cursor: 'pointer',
    border: '1px solid rgba(255,255,255,0.12)', /* u02-allow: 白色系装饰 alpha（边线/覆盖/高光） */
    background: 'transparent', color: tokens.color.fgSecondary,
  },
};
