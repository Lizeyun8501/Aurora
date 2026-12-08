//! DK-UI-S2：反链面板数据层——S1 `backlinks_of` 读取侧首个消费方。
//!
//! 领地：desktop/tauri（新文件）；读链复用 unwrap_note_bytes（pub(crate)，
//! aab8997 先例）。锁定态纪律：反链项只出 note_id+引用方标题（标题读
//! meta 失败=锁定篇 → title=None，UI 显示 note_id——不触碰内容/无解密
//! 路径）；当前笔记锁定（unwrap fail-closed）→ 空集降级，UI 空态占位。

use crate::{get_core, get_vault, unwrap_note_bytes};
use aurora_core::links::backlinks_of;
use serde::Serialize;

/// 反链项 — title=None 表示引用方为锁定篇（标题不可读，仅知有引用）。
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BacklinkItem {
    pub note_id: String,
    pub title: Option<String>,
}

/// 反向链接列表（DK-UI-S2）。
///
/// note_id → 当前笔记标题（锁定态 unwrap 失败 → 空集降级，不阻断面板）
/// → backlinks_of（S1 原语，倒排 b64url 键内聚）→ 逐引用方读 meta 标题
/// （读不出 = 锁定篇 → title=None）。
///
/// # Errors
/// 应用未初始化 / KV 读失败（字符串化透传 UI）。
#[tauri::command]
pub async fn cmd_backlinks_of(note_id: String) -> Result<Vec<BacklinkItem>, String> {
    let core = get_core()?;
    let vault = get_vault()?;

    // 当前笔记标题（反链查询目标）——锁定篇 fail-closed → 空集降级
    let data = match core
        .kv_store
        .get(&format!("note:{note_id}"))
        .await
        .map_err(|e| e.to_string())?
    {
        Some(d) => d,
        None => return Ok(Vec::new()),
    };
    let title = match unwrap_note_bytes(&core, &vault, &data) {
        Ok(json) => json
            .get("title")
            .and_then(|t| t.as_str())
            .unwrap_or("untitled")
            .to_string(),
        Err(_) => return Ok(Vec::new()), // 锁定/不可读：空态降级（无解密路径）
    };

    // 倒排读（S1 原语）——失败同样降级空集（面板非阻断纪律）
    let ids = match backlinks_of(core.kv_store.as_ref(), &title).await {
        Ok(set) => set,
        Err(e) => {
            tracing::warn!(note_id = %note_id, error = %e, "backlinks query failed; degrade to empty");
            return Ok(Vec::new());
        }
    };

    // 引用方标题补全：锁定篇 title=None（UI 回退显示 note_id）
    let mut items = Vec::with_capacity(ids.len());
    for id in ids {
        let title = match core
            .kv_store
            .get(&format!("note:{id}"))
            .await
            .map_err(|e| e.to_string())?
        {
            Some(d) => match unwrap_note_bytes(&core, &vault, &d) {
                Ok(json) => json
                    .get("title")
                    .and_then(|t| t.as_str())
                    .map(|s| s.to_string()),
                Err(_) => None,
            },
            None => None,
        };
        items.push(BacklinkItem { note_id: id, title });
    }
    Ok(items)
}

// ===== 链接图谱数据层（DK-链接图谱原型——2.1 尾巴之二）=====

/// 图谱节点 — id=None 表示虚节点（悬挂目标/锁定篇目标——标题可读但无
/// 可达笔记），UI 虚显示。
#[derive(Serialize, Debug, PartialEq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    pub id: Option<String>,
    pub title: String,
    pub degree: usize,
}

/// 图谱边 — dst 以标题为锚（S1 出链集语义），dst_title 反查存活笔记 id。
#[derive(Serialize, Debug, PartialEq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub src_id: String,
    pub dst_title: String,
}

#[derive(Serialize, Debug, PartialEq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LinksGraph {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
    pub truncated: bool,
}

/// 图谱聚合纯函数（可测——CI 桌面面）：trash 排除 → 边收集 → 节点去重
/// （src 按 id、悬挂 dst 按标题）→ 度数（出+入）→ degree Top `max_nodes`
/// 裁剪（被裁节点两端边删除，truncated 置位）。
pub fn build_links_graph(
    note_pairs: &[(String, Option<String>)],
    trash_ids: &std::collections::HashSet<String>,
    out_pairs: &[(String, Vec<String>)],
    max_nodes: usize,
) -> LinksGraph {
    // title → (id, title) 存活映射（trash 排除；锁定篇 title=None 不入映射）
    let mut title_map: std::collections::HashMap<&str, &str> = std::collections::HashMap::new();
    let mut alive: Vec<(String, Option<String>)> = Vec::new();
    for (id, title) in note_pairs {
        if trash_ids.contains(id) {
            continue;
        }
        if let Some(t) = title {
            title_map.entry(t.as_str()).or_insert(id);
        }
        alive.push((id.clone(), title.clone()));
    }

    // 边收集：src 存活且 out 非空标题
    let mut edges: Vec<GraphEdge> = Vec::new();
    for (src_id, outs) in out_pairs {
        if trash_ids.contains(src_id) {
            continue;
        }
        for t in outs {
            if !t.is_empty() {
                edges.push(GraphEdge {
                    src_id: src_id.clone(),
                    dst_title: t.clone(),
                });
            }
        }
    }

    // 节点集：存活 src（id 在）∪ 被引 dst（存活反查成功→复用该节点；失败→悬挂虚节点）
    // id → node 索引；悬挂 title → node 索引
    let mut nodes: Vec<GraphNode> = Vec::new();
    let mut idx_by_id: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    let mut idx_by_title: std::collections::HashMap<String, usize> =
        std::collections::HashMap::new();

    for (id, title) in &alive {
        let n = nodes.len();
        nodes.push(GraphNode {
            id: Some(id.clone()),
            title: title.clone().unwrap_or_default(),
            degree: 0,
        });
        idx_by_id.insert(id.clone(), n);
        if let Some(t) = title {
            idx_by_title.entry(t.clone()).or_insert(n);
        }
    }

    // 悬挂/锁定目标虚节点（dst_title 反查失败）
    for e in &edges {
        if !idx_by_title.contains_key(&e.dst_title) {
            let n = nodes.len();
            nodes.push(GraphNode {
                id: None,
                title: e.dst_title.clone(),
                degree: 0,
            });
            idx_by_title.insert(e.dst_title.clone(), n);
        }
    }

    // 度数：出（有 out 集的存活篇）+入（dst 经 title 反查；虚节点只计入边）
    let mut deg: Vec<usize> = vec![0; nodes.len()];
    for e in &edges {
        if let Some(&i) = idx_by_title.get(&e.dst_title) {
            deg[i] += 1;
        }
    }
    let srcs_with_outs: std::collections::HashSet<&str> =
        out_pairs.iter().map(|(id, _)| id.as_str()).collect();
    for (id, _) in &alive {
        if srcs_with_outs.contains(id.as_str()) {
            if let Some(&i) = idx_by_id.get(id) {
                deg[i] += 1;
            }
        }
    }
    for (i, d) in deg.iter().enumerate() {
        nodes[i].degree = *d;
    }

    // 裁剪：degree Top max_nodes；被裁节点两端边删除
    let mut truncated = false;
    if nodes.len() > max_nodes {
        truncated = true;
        let mut order: Vec<usize> = (0..nodes.len()).collect();
        order.sort_by_key(|&i| std::cmp::Reverse(nodes[i].degree));
        order.truncate(max_nodes);
        let keep: std::collections::HashSet<usize> = order.into_iter().collect();
        nodes = nodes
            .into_iter()
            .enumerate()
            .filter(|(i, _)| keep.contains(i))
            .map(|(_, n)| n)
            .collect();
        // 重映射：删边（src 被裁或 dst 虚节点被裁）
        let alive_ids: std::collections::HashSet<&str> =
            nodes.iter().filter_map(|n| n.id.as_deref()).collect();
        let kept_titles: std::collections::HashSet<&str> =
            nodes.iter().map(|n| n.title.as_str()).collect();
        edges.retain(|e| {
            alive_ids.contains(e.src_id.as_str()) && kept_titles.contains(e.dst_title.as_str())
        });
    }

    LinksGraph {
        nodes,
        edges,
        truncated,
    }
}

/// 全库链接图谱（DK-链接图谱原型）——links:out 扫描+标题补全聚合。
/// 锁定篇参与（title=None 显示短 id）；悬挂目标虚显示；trash 排除；
/// 80 节点 degree 裁剪护栏（设计稿 §3）。
///
/// # Errors
/// 应用未初始化 / KV 读失败（字符串化透传 UI）。
#[tauri::command]
pub async fn cmd_links_graph() -> Result<LinksGraph, String> {
    let core = get_core()?;
    let vault = get_vault()?;

    let trash_ids: std::collections::HashSet<String> = core
        .kv_store
        .scan_prefix("trash:")
        .await
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|(k, _)| k.trim_start_matches("trash:").to_string())
        .collect();

    let mut note_pairs: Vec<(String, Option<String>)> = Vec::new();
    for (k, bytes) in core
        .kv_store
        .scan_prefix("note:")
        .await
        .map_err(|e| e.to_string())?
    {
        let Some(id) = k.strip_prefix("note:").map(|s| s.to_string()) else {
            continue;
        };
        let title = match unwrap_note_bytes(&core, &vault, &bytes) {
            Ok(json) => json
                .get("title")
                .and_then(|t| t.as_str())
                .map(|s| s.to_string()),
            Err(_) => None, // 锁定篇参与图谱（title=None 显示短 id）
        };
        note_pairs.push((id, title));
    }

    let out_pairs: Vec<(String, Vec<String>)> = core
        .kv_store
        .scan_prefix(aurora_core::links::LINKS_OUT_PREFIX)
        .await
        .map_err(|e| e.to_string())?
        .into_iter()
        .filter_map(|(k, bytes)| {
            let id = k
                .strip_prefix(aurora_core::links::LINKS_OUT_PREFIX)
                .map(|s| s.to_string())?;
            serde_json::from_slice::<Vec<String>>(&bytes)
                .ok()
                .map(|outs| (id, outs))
        })
        .collect();

    Ok(build_links_graph(&note_pairs, &trash_ids, &out_pairs, 80))
}

/// F-09 段①: N 跳邻域子图（种子+BFS 双向+深度 1-3——cmd_links_graph
/// 同源三件数据组装;trash 语义沿 12-04 裁决）。
#[tauri::command]
pub async fn cmd_n_hop_graph(seed_id: String, hops: Option<u8>) -> Result<NHopGraph, String> {
    let core = get_core()?;
    let vault = get_vault()?;

    let trash_ids: std::collections::HashSet<String> = core
        .kv_store
        .scan_prefix("trash:")
        .await
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|(k, _)| k.trim_start_matches("trash:").to_string())
        .collect();

    let mut note_pairs: Vec<(String, Option<String>)> = Vec::new();
    for (k, bytes) in core
        .kv_store
        .scan_prefix("note:")
        .await
        .map_err(|e| e.to_string())?
    {
        let Some(id) = k.strip_prefix("note:").map(|s| s.to_string()) else {
            continue;
        };
        let title = match unwrap_note_bytes(&core, &vault, &bytes) {
            Ok(json) => json
                .get("title")
                .and_then(|t| t.as_str())
                .map(|s| s.to_string()),
            Err(_) => None, // 锁定篇参与图谱（title=None 显示短 id）
        };
        note_pairs.push((id, title));
    }

    let out_pairs: Vec<(String, Vec<String>)> = core
        .kv_store
        .scan_prefix(aurora_core::links::LINKS_OUT_PREFIX)
        .await
        .map_err(|e| e.to_string())?
        .into_iter()
        .filter_map(|(k, bytes)| {
            let id = k
                .strip_prefix(aurora_core::links::LINKS_OUT_PREFIX)
                .map(|s| s.to_string())?;
            serde_json::from_slice::<Vec<String>>(&bytes)
                .ok()
                .map(|outs| (id, outs))
        })
        .collect();

    Ok(build_n_hop_subgraph(
        &seed_id,
        hops.unwrap_or(1),
        &note_pairs,
        &trash_ids,
        &out_pairs,
        80,
    ))
}

/// F-09 段①: N 跳邻域节点（hop=距种子深度）。
#[derive(Serialize, Debug, PartialEq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct NHopNode {
    pub id: Option<String>,
    /// 空串=悬挂虚节点（trash/不在库目标——12-04 裁决口径显示）。
    pub title: String,
    /// 距种子深度（0=种子自身）。
    pub hop: u8,
}

/// F-09 段①: N 跳子图——种子出发 BFS 双向邻域（S1 标题锚语义）。
#[derive(Serialize, Debug, PartialEq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct NHopGraph {
    pub nodes: Vec<NHopNode>,
    pub edges: Vec<GraphEdge>,
    /// 节点数超上限截断（80 惯例——提示 UI 可缩深度）。
    pub truncated: bool,
    /// 实际生效深度（clamp ≤3 防全图爆炸）。
    pub hops_used: u8,
}

/// F-09 段①: N 跳图遍历纯函数（BFS 双向——S1 标题锚:出链集=标题列表;
/// 入链=按标题反查引用源）。
///
/// - trash 语义沿 12-04 裁决: trash **源**不入图不遍历;trash**目标**=
///   悬挂虚节点（title_map 无 → 不展开,仅按出边标题挂显示）;
/// - 环/自环安全（visited 集）;hops clamp ≤3;hops=0=种子单节点;
/// - 种子不在库 → 虚种子节点（hop 0 无 title）——诚实不空图;
/// - `build_links_graph` 既有语义零改（12-04 裁决/trash/锁定面冻结——旁路新增）。
pub fn build_n_hop_subgraph(
    seed_id: &str,
    hops: u8,
    note_pairs: &[(String, Option<String>)],
    trash_ids: &std::collections::HashSet<String>,
    out_pairs: &[(String, Vec<String>)],
    max_nodes: usize,
) -> NHopGraph {
    let hops_used = hops.min(3);

    // id → title 直查（锁定篇 title=None 短 id 显示惯例）
    let id_title: std::collections::HashMap<&str, &str> = note_pairs
        .iter()
        .filter_map(|(id, t)| t.as_deref().map(|t| (id.as_str(), t)))
        .collect();
    // 存活标题 → id（trash 排除;歧义取首——S1 全图同语义）
    let mut title_map: std::collections::HashMap<&str, &str> = std::collections::HashMap::new();
    for (id, title) in note_pairs {
        if trash_ids.contains(id) {
            continue;
        }
        if let Some(t) = title {
            title_map.entry(t.as_str()).or_insert(id);
        }
    }

    // 出边存活表（trash 源剔除——遍历与边收集共用）
    let alive_outs: Vec<(&str, &Vec<String>)> = out_pairs
        .iter()
        .filter(|(src, _)| !trash_ids.contains(src))
        .map(|(s, o)| (s.as_str(), o))
        .collect();

    // BFS: 邻居展开（出=标题反查存活 id;入=引用我标题的存活源）。
    // 悬挂目标（trash/不在库）不进展开序列（无 id 不可续）——仅边显示。
    let mut visited: std::collections::HashSet<&str> = std::collections::HashSet::new();
    let mut hop_of: std::collections::HashMap<&str, u8> = std::collections::HashMap::new();
    let mut truncated = false;
    let mut dangling_titles: Vec<String> = Vec::new();

    visited.insert(seed_id);
    hop_of.insert(seed_id, 0);
    let mut frontier: Vec<&str> = vec![seed_id];

    for depth in 0..hops_used {
        let mut next: Vec<&str> = Vec::new();
        for cur in frontier.iter().copied() {
            let cur_title = id_title.get(cur).copied();
            // 出向: 标题反查存活目标（trash/无 id → 悬挂挂记）
            if let Some(outs) = alive_outs.iter().find(|(s, _)| *s == cur).map(|(_, o)| *o) {
                for t in outs {
                    match title_map.get(t.as_str()) {
                        Some(&dst) => {
                            if !visited.contains(dst) {
                                visited.insert(dst);
                                hop_of.insert(dst, depth + 1);
                                next.push(dst);
                                if visited.len() > max_nodes {
                                    truncated = true;
                                }
                            }
                            // 环回/已 visited 目标——静默跳过（非悬挂;
                            // 边仍由边集段按 visited 存活保留——F09④ Leo 代修:
                            // 原卫兵落空误入悬挂分支致虚节点多计,环测 3≠2）
                        }
                        None => {
                            // 悬挂: trash 目标/不在库标题（12-04 裁决——显示)
                            dangling_titles.push(t.clone());
                        }
                    }
                }
            }
            // 入向: 谁引用了我的标题（存活源;同标题多篇均计——S1 backlinks_of 语义）
            if let Some(t) = cur_title {
                for (src, outs) in alive_outs.iter() {
                    if outs.iter().any(|o| o == t) && !visited.contains(src) {
                        visited.insert(src);
                        hop_of.insert(src, depth + 1);
                        next.push(src);
                        if visited.len() > max_nodes {
                            truncated = true;
                        }
                    }
                }
            }
        }
        if next.is_empty() {
            break;
        }
        frontier = next;
    }

    // 节点集: visited（存活）+ 悬挂虚节点（dangling 去重——hop 取其源深度+1,
    // 多源取最深可见;同悬挂多挂点去重按 title）
    let mut nodes: Vec<NHopNode> = Vec::new();
    for id in visited.iter().copied() {
        let title = id_title.get(id).copied().unwrap_or_default();
        nodes.push(NHopNode {
            id: Some(id.to_string()),
            title: title.to_string(),
            hop: hop_of[id],
        });
    }
    let mut seen_dangling: std::collections::HashSet<&str> = std::collections::HashSet::new();
    for t in &dangling_titles {
        if seen_dangling.insert(t) {
            // 悬挂虚节点 hop 标注=发现源深度+1（信息性——UI 显示虚线态）
            nodes.push(NHopNode {
                id: None,
                title: t.clone(),
                hop: hops_used.min(1),
            });
        }
    }
    nodes.sort_by(|a, b| a.hop.cmp(&b.hop).then(a.id.cmp(&b.id)));

    // 边集: visited 子图内的出边（dst_title=outs 原值——S1 标题锚直存;
    // 悬挂边保留（诚实——trash/库外目标显示））
    let mut edges: Vec<GraphEdge> = Vec::new();
    for (src, outs) in alive_outs {
        if !visited.contains(src) {
            continue;
        }
        for t in outs {
            // 子图内边: 源 visited+（目标存活 visited 或 悬挂列内）
            let dst_in = title_map
                .get(t.as_str())
                .map(|&id| visited.contains(id))
                .unwrap_or(false);
            let dangling_in = seen_dangling.contains(t.as_str());
            if dst_in || dangling_in {
                edges.push(GraphEdge {
                    src_id: src.to_string(),
                    dst_title: t.clone(),
                });
            }
        }
    }

    NHopGraph {
        nodes,
        edges,
        truncated,
        hops_used,
    }
}

#[cfg(test)]
mod links_graph_tests {
    use super::*;

    fn ids_pairs(v: &[(&str, Option<&str>)]) -> Vec<(String, Option<String>)> {
        v.iter()
            .map(|(a, b)| (a.to_string(), b.map(|s| s.to_string())))
            .collect()
    }

    fn outs_pairs(v: &[(&str, &[&str])]) -> Vec<(String, Vec<String>)> {
        v.iter()
            .map(|(src, outs)| {
                (
                    src.to_string(),
                    outs.iter().map(|t| t.to_string()).collect(),
                )
            })
            .collect()
    }

    /// F-09 段①: hops=0=种子单节点（边空）;种子不在库=虚种子仍显示（诚实不空图）。
    #[test]
    fn f09_n_hop_seed_zero() {
        let pairs = ids_pairs(&[("a", Some("甲")), ("b", Some("乙"))]);
        let outs = outs_pairs(&[("a", &["乙"])]);
        let g = build_n_hop_subgraph("a", 0, &pairs, &Default::default(), &outs, 80);
        assert_eq!(g.nodes.len(), 1);
        assert_eq!(g.nodes[0].id.as_deref(), Some("a"));
        assert_eq!(g.nodes[0].hop, 0);
        assert!(g.edges.is_empty());
        assert!(!g.truncated);
        // 种子不在库: 虚种子（hop 0 无 title）
        let g2 = build_n_hop_subgraph("ghost", 1, &pairs, &Default::default(), &outs, 80);
        assert_eq!(g2.nodes.len(), 1);
        assert_eq!(g2.nodes[0].id.as_deref(), Some("ghost"));
        assert_eq!(g2.nodes[0].title, "", "虚种子无 title");
    }

    /// F-09 段①: 双向合成邻接（出向 B+入向 C 均为 hop 1;两向边各一）。
    #[test]
    fn f09_n_hop_bidi_adjacency() {
        // A→乙（出）; 丙→甲（入——丙引用「甲」标题）
        let pairs = ids_pairs(&[("a", Some("甲")), ("b", Some("乙")), ("c", Some("丙"))]);
        let outs = outs_pairs(&[("a", &["乙"]), ("c", &["甲"])]);
        let g = build_n_hop_subgraph("a", 1, &pairs, &Default::default(), &outs, 80);
        assert_eq!(g.nodes.len(), 3, "A 出向 B+入向 C");
        let b = g
            .nodes
            .iter()
            .find(|n| n.id.as_deref() == Some("b"))
            .unwrap();
        let c = g
            .nodes
            .iter()
            .find(|n| n.id.as_deref() == Some("c"))
            .unwrap();
        assert_eq!(b.hop, 1);
        assert_eq!(c.hop, 1);
        assert_eq!(g.edges.len(), 2, "A→乙 + 丙→甲 两向边");
    }

    /// F-09 段①: 两跳展开（A→B→C: hops=2 含 C hop 2;hops=1 不含）。
    #[test]
    fn f09_n_hop_two_hops() {
        let pairs = ids_pairs(&[("a", Some("甲")), ("b", Some("乙")), ("c", Some("丙"))]);
        let outs = outs_pairs(&[("a", &["乙"]), ("b", &["丙"])]);
        let g2 = build_n_hop_subgraph("a", 2, &pairs, &Default::default(), &outs, 80);
        assert!(
            g2.nodes.iter().any(|n| n.id.as_deref() == Some("c")),
            "两跳含 C"
        );
        let c = g2
            .nodes
            .iter()
            .find(|n| n.id.as_deref() == Some("c"))
            .unwrap();
        assert_eq!(c.hop, 2);
        let g1 = build_n_hop_subgraph("a", 1, &pairs, &Default::default(), &outs, 80);
        assert!(
            !g1.nodes.iter().any(|n| n.id.as_deref() == Some("c")),
            "一跳不含 C"
        );
    }

    /// F-09 段①: 环/自环安全（A→B→A 闭环+hops=3 不死循环,visited 去重）。
    #[test]
    fn f09_n_hop_cycle_safe() {
        let pairs = ids_pairs(&[("a", Some("甲")), ("b", Some("乙"))]);
        // A→乙(B); B→甲(A)——闭环
        let outs = outs_pairs(&[("a", &["乙"]), ("b", &["甲"])]);
        let g = build_n_hop_subgraph("a", 3, &pairs, &Default::default(), &outs, 80);
        assert_eq!(g.nodes.len(), 2, "环不炸——visited 去重");
        assert_eq!(g.hops_used, 3);
    }

    /// F-09 段①: trash 源不入图不遍历;trash 目标=悬挂虚节点（12-04 裁决显示）。
    #[test]
    fn f09_n_hop_trash_semantics() {
        // A→乙(B trash); B→丙（trash 源的出边不遍历）
        let pairs = ids_pairs(&[("a", Some("甲")), ("b", Some("乙")), ("c", Some("丙"))]);
        let mut trash = std::collections::HashSet::new();
        trash.insert("b".to_string());
        let outs = outs_pairs(&[("a", &["乙"]), ("b", &["丙"])]);
        let g = build_n_hop_subgraph("a", 2, &pairs, &trash, &outs, 80);
        // trash 源 B: 不入 nodes(id)——B 的出边（→丙）不展开（C 不达）
        assert!(
            !g.nodes.iter().any(|n| n.id.as_deref() == Some("b")),
            "trash 源不入图"
        );
        assert!(
            !g.nodes.iter().any(|n| n.id.as_deref() == Some("c")),
            "trash 源出边不传播"
        );
        // trash 目标「乙」=悬挂虚节点显示（id=None+title=乙）
        let dang = g.nodes.iter().find(|n| n.title == "乙" && n.id.is_none());
        assert!(dang.is_some(), "trash 目标悬挂虚节点: {:?}", g.nodes);
        // 悬挂边保留（A→乙 显示）
        assert!(g
            .edges
            .iter()
            .any(|e| e.dst_title == "乙" && e.src_id == "a"));
    }

    /// F-09 段①: 节点上限截断（truncated=true——UI 提示缩深度）。
    #[test]
    fn f09_n_hop_max_nodes_truncated() {
        // 种子+3 邻居, 上限 2
        let pairs = ids_pairs(&[
            ("a", Some("甲")),
            ("b", Some("乙")),
            ("c", Some("丙")),
            ("d", Some("丁")),
        ]);
        let outs = outs_pairs(&[("a", &["乙", "丙", "丁"])]);
        let g = build_n_hop_subgraph("a", 1, &pairs, &Default::default(), &outs, 2);
        assert!(g.truncated, "超上限截断标位");
    }

    /// F-09 段①: hops clamp ≤3（传 9→生效 3）。
    #[test]
    fn f09_n_hop_hops_clamp() {
        let pairs = ids_pairs(&[("a", Some("甲")), ("b", Some("乙"))]);
        let outs = outs_pairs(&[("a", &["乙"])]);
        let g = build_n_hop_subgraph("a", 9, &pairs, &Default::default(), &outs, 80);
        assert_eq!(g.hops_used, 3, "clamp ≤3 防全图爆炸");
    }

    fn ids(v: &[(&str, Option<&str>)]) -> Vec<(String, Option<String>)> {
        v.iter()
            .map(|(a, b)| (a.to_string(), b.map(|s| s.to_string())))
            .collect()
    }

    #[test]
    fn graph_basic_degree_and_dedup() {
        let notes = ids(&[("a", Some("甲")), ("b", Some("乙")), ("c", Some("丙"))]);
        let outs = vec![
            ("a".to_string(), vec!["乙".to_string(), "丙".to_string()]),
            ("b".to_string(), vec!["甲".to_string()]),
        ];
        let g = build_links_graph(&notes, &Default::default(), &outs, 80);
        assert_eq!(g.nodes.len(), 3);
        assert_eq!(g.edges.len(), 3);
        let deg = |t: &str| g.nodes.iter().find(|n| n.title == t).unwrap().degree;
        assert_eq!(deg("甲"), 2, "出1+入1"); // a→乙,丙; b→甲: 甲出1入1
        assert_eq!(deg("乙"), 2, "出1+入1");
        assert_eq!(deg("丙"), 1, "仅入1");
        assert!(!g.truncated);
    }

    /// O-07 快修卡裁决落地（Leo 2026-12-04）: trash 目标=**悬挂虚节点显示**
    /// （与悬挂/锁定目标虚节点同族——诚实语义: 源文仍含 [[乙]],引用真实存在
    /// 只是目标暂在回收站;restore 后图自愈）。trash 源=节点不入+出边删
    /// （回收站笔记内容不参与图聚合）。原挂起测两断言自相矛盾（「乙不入图」
    /// vs「悬挂虚节点乙」）——按裁决修测,实现零改动。
    /// （补记: 首版误留双 #[test] ——duplicated attribute 被 CI 注记切片
    /// 截尾藏错,五帧误判 OOM;见 ci.yml 注记通道修复。）
    #[test]
    fn graph_trash_target_dangling_node_kept() {
        let notes = ids(&[("a", Some("甲")), ("b", Some("乙"))]);
        let mut trash = std::collections::HashSet::new();
        trash.insert("b".to_string());
        let outs = vec![
            ("a".to_string(), vec!["乙".to_string()]),
            ("b".to_string(), vec!["甲".to_string()]),
        ];
        let g = build_links_graph(&notes, &trash, &outs, 80);
        // trash 目标（乙）: 悬挂虚节点——id=None,title 显示
        let virt = g.nodes.iter().find(|n| n.title == "乙").unwrap();
        assert_eq!(virt.id, None, "trash 目标=悬挂虚节点（id=None）");
        // trash 源（乙作为 src）: 节点不入图（alive 排除）,出边删
        assert_eq!(g.nodes.len(), 2, "甲+悬挂虚节点乙（trash 源不入）");
        assert_eq!(g.edges.len(), 1, "仅存活源甲→乙悬挂边;trash 源出边删");
        assert_eq!(g.edges[0].src_id, "a");
    }

    #[test]
    fn graph_hanging_virtual_node() {
        let notes = ids(&[("a", Some("甲"))]);
        let outs = vec![("a".to_string(), vec!["不存在".to_string()])];
        let g = build_links_graph(&notes, &Default::default(), &outs, 80);
        assert_eq!(g.nodes.len(), 2);
        let virt = g.nodes.iter().find(|n| n.title == "不存在").unwrap();
        assert_eq!(virt.id, None, "悬挂目标 id=None 虚显示");
        assert_eq!(g.edges.len(), 1);
    }

    #[test]
    fn graph_locked_src_participates() {
        // 锁定篇（title=None）out 集照常入图（KV 明文），节点显示短 id
        let notes = ids(&[("a", Some("甲")), ("locked", None)]);
        let outs = vec![("locked".to_string(), vec!["甲".to_string()])];
        let g = build_links_graph(&notes, &Default::default(), &outs, 80);
        let lk = g
            .nodes
            .iter()
            .find(|n| n.id.as_deref() == Some("locked"))
            .unwrap();
        assert_eq!(lk.title, "", "锁定篇 title 空（UI 回退短 id）");
        assert_eq!(g.edges.len(), 1);
    }

    #[test]
    fn graph_truncate_top_degree() {
        // 度差明确：甲=出2+入1=3 最高；乙=出1+入1=2；丙=入1=1 最低
        let notes = ids(&[("a", Some("甲")), ("b", Some("乙")), ("c", Some("丙"))]);
        let outs = vec![
            ("a".to_string(), vec!["乙".to_string(), "丙".to_string()]),
            ("b".to_string(), vec!["甲".to_string()]),
        ];
        let g = build_links_graph(&notes, &Default::default(), &outs, 2);
        assert!(g.truncated);
        assert_eq!(g.nodes.len(), 2, "裁到 Top2");
        assert!(g.nodes.iter().any(|n| n.title == "甲"), "最高度保留");
        assert!(g.nodes.iter().any(|n| n.title == "乙"), "次高度保留");
        assert!(g.nodes.iter().all(|n| n.title != "丙"), "最低度被裁");
        assert_eq!(g.edges.len(), 2, "指向丙的边删，其余存活");
    }
}
