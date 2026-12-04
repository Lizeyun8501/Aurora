# 快修卡登记 · desktop HTML 导出渲染断链 + backlink trash 图语义分歧（O-07 段② 发现——不夹带修复）

**发现人**: Bravo（O-07 CI desktop-check Test 步首跑激活——2026-12-04）
**证据**: dtest-raw-tail annotation（0cc7b52 帧）——历史装点测（src-tauri #[cfg(test)] 全量
从未运行）首次执行即红;五测 #[ignore] 挂起+快修卡另立。

## 一、export_html 四测红——真产品 bug（HTML 导出渲染断链）

`export_commands::export_html_tests`（bold/em/h1/h3/code/wikilink 全测红）:

| 期望 | 实际 |
|---|---|
| `<h1>Title</h1>` | `<p></p>` |
| `<p><strong>b</strong> <em>i</em></p>` | `<p><strong></strong></p>` |
| `<p>use <code>x &lt; y</code> here</p>` | `<p><code>x &lt; y</code></p>` |
| `<span class="wikilink">[[Other]]</span>` | `<span class="wikilink">[[</span>（截断） |

**根因方向**: `md_to_html` 解析面断链——块级/行内元素内容全丢为空标签
（标题/加粗/代码围栏/维基链接渲染产物只剩空壳）。注意 test_wikilink_passthrough_span
（inline_wikilinks 纯函数）**绿**——断链在 md_to_html 主链（行内/块级渲染管线）。

**影响**: 桌面 HTML 导出面整个渲染管线不可用（E25 桌面导出走真文件通道不受影响）。

## 二、backlink graph_trash_excluded 红——语义分歧裁决面

测试期望: trash 目标篇**彻底隐藏**（nodes 无「乙」）;
实现语义: trash 目标=**悬挂虚节点显示**（诚实语义——被引目标不可达,
dst_title 反查失败建虚节点——build_links_graph L171「悬挂/锁定目标虚节点」）。

**裁决项**: trash 目标在链接图中显示为悬挂虚节点 vs 彻底隐藏。
**拍板人**: Leo/用户。拍板后修实现（隐藏）或修测（接受悬挂语义）。

## 处置纪律
- O-07 卡面「发现真产品 bug 停手登记（快修卡另立,本卡不夹带修复）」;
- 五测 #[ignore] 挂起（理由入属性）——修复后移除启用;
- CI Test 步保留（新测全绿+既有装点测大面绿——share/tag/template/todo/shortcut
  +O-07 六件全绿;红面仅上述 5）。
