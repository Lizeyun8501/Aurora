/**
 * F-08 混合检索域类型。
 * Mirrors `crates/aurora-core/src/l3_domain/advanced_search.rs`
 * （`cmd_search_advanced` 命令返回面——`serde_json::to_value(&AdvancedSearchResult)`）。
 */

/** 命中来源（mirror `HitSource` serde 序列化值域）。 */
export type MatchSource = 'bm25' | 'vector' | 'both';

/** 高级检索命中行（mirror `AdvancedHit`——徽章数据面）。 */
export interface AdvancedHit {
  note_id: string;
  title: string;
  /** 高亮摘要片段。 */
  snippet: string;
  /** RRF 融合分（k=60——双路命中天然靠前）。 */
  rrf_score: number;
  /** 命中来源（徽章渲染数据源）。 */
  match_source: MatchSource;
  /** 语义命中提示（仅 vector 路有——「与『关键词』相近」）。 */
  semantic_hint: string | null;
}

/** 高级检索结果（mirror `AdvancedSearchResult`）。 */
export interface AdvancedSearchResult {
  hits: AdvancedHit[];
  /** 查询解析警告（运算符错误/回落——UI 透出,禁静默）。 */
  warnings: string[];
  /** 耗时 ms。 */
  elapsed_ms: number;
}

/** F-08 段①注记: 移动端镜像字段——`advanced_search_json` 返回同形 JSON
 * （移动无向量建置时 match_source 恒 `bm25`+warnings 携降级提示——向后兼容追加,
 * 桌面/移动消费者同契约束）。 */
