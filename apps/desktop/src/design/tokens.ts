/**
 * Aurora Design Tokens 基线 — V23-I1（双端共享）
 *
 * **单一事实源（ADR-006 裁决）**：桌面/移动 UI 走本文件;V25/V26 界面规范
 * 以本文件为准修订（docs/adr/ADR-006-design-token-baseline.md——暗色默认
 * +青色主色,规范侧 #4F46E5/固定 #111827 侧栏条目已废止）;Rust
 * DesignTokens=插件 iframe 投影（字段名映射锁定/值域独立,见 ADR §3.2）。
 * 硬编码 hex 禁令与 CSS 变量名集合见 ADR §3.1/§5。
 *
 * 设计原则（V22.1 §7 承继 + V23-P1 补全）：
 * - 暗色为默认主题：低亮度深空底（非纯黑，降 OLED 频闪疲劳）
 * - 颜色不作为唯一信息载体（状态同时用图标 + 文字）
 * - 正文对比度 ≥ 4.5:1
 * - 动效时长曲线固定三档（100/200/300ms），缓出 easing
 */

export const tokens = {
  color: {
    /** 深空底（暗色默认） */
    bgBase: "#10151C",
    bgSurface: "#162235",
    bgElevated: "#1D2633",
    /** 主色 — 与 V22.1 DM-1 色板对齐（表格用暗化变体） */
    accentPrimary: "#1B6B7A",
    accentPrimaryBright: "#37DCF2",
    fgPrimary: "#E8EDF2",
    fgSecondary: "#9AA7B4",
    fgDisabled: "#5A6672",
    /** 语义色（图标+文字双载体） */
    semanticSuccess: "#3DDB8E",
    semanticWarning: "#E8B33D",
    semanticDanger: "#E85D5D",
    /** 高亮态（选中/焦点） */
    accentFocus: "#37DCF2",
    /** U-02 二段语义扩展——桌面 TSX 内联 hex 收编（原值直迁,零视觉变更） */
    /** 品牌紫（快捷键高亮——HOTKEY_VIOLET 消费面） */
    accentViolet: "#c9a9ff",
    /** 主色上墨水（按钮文字——ON_PRIMARY_INK/白） */
    fgOnPrimary: "#FFFFFF",
    /** 紫上墨水（HOTKEY_INK） */
    fgOnAccent: "#1a1625",
    /** 降级灰（占位/禁用态——FALLBACK_GRAY） */
    fgFallbackGray: "#8A97A0",
    /** 信息蓝（链接/任务类标） */
    semanticInfoBlue: "#8ab8ff",
    /** 日历六色系（CalendarPanel EV_COLORS 事件类标,序=红/蓝/绿/金/紫/青） */
    calRed: "#E0605A",
    calBlue: "#5AA9E6",
    calGreen: "#7BC96F",
    calGold: "#E6B35A",
    calPurple: "#A78BFA",
    calTeal: "#4EC9B0",
    /** 看板状态系（3fb950 绿/d29922 金/8b949e 灰） */
    kbDone: "#3fb950",
    kbDoing: "#d29922",
    kbIdle: "#8b949e",
    /** 画布系（节点蓝系/面板深底） */
    canvasNodeFill: "#2d4a7a",
    canvasNodeBorder: "#5a8fd0",
    canvasPanel: "#3a3a4a",
    /** U-02 二轮扩展——PluginsView/MarketplaceView/GraphPanel 语义亮色对 */
    /** 语义 danger 深亮对（PluginsView 危险钮——红系软底） */
    semanticDangerDeep: "#b91c1c",
    softDangerBg: "#fef2f2",
    softDangerBorder: "#fecaca",
    /** smoke 钮（中性软底） */
    fgNeutralBorder: "#e5e7eb",
    fgNeutralMeta: "#6b7280",
    /** 徽章 danger/info 对（MarketplaceView） */
    badgeDanger: "#e03131",
    badgeInfo: "#4c6ef5",
    badgeText: "#495057",
    /** U-02 三轮——GraphPanel 图谱亮色系（导图/节点/文字） */
    graphLink: "#2563eb",
    graphIdle: "#cbd5e1",
    graphNodeFill: "#93c5fd",
    graphRootFill: "#f1f5f9",
    graphText: "#334155",
    graphMeta: "#94a3b8",
    graphPanelBorder: "#e2e8f0",
    graphPanelBg: "#fafbfc",
    graphTitle: "#475569",
    graphSvgBorder: "#eef2f7",
    /** CollectionView 语义对（导入映射预览红/金） */
    cvDanger: "#f87171",
    cvWarn: "#fbbf24",
    cvSuccess: "#86efac",
    /** U-02 四轮——Canvas 深色面板系/CommandPalette 亮色/NoteIcon 图标色 */
    canvasDark: "#1a1a24",
    canvasGrid: "#888",
    /** CommandPalette（38BDF8 天蓝/DDE8EC 亮灰——既有语义色外深亮对） */
    cpSky: "#38BDF8",
    cpLight: "#DDE8EC",
    cpIndigo: "#6366F1",
    /** U-02 四段——编辑器高亮族（RichEditor mark 前景对·tailwind 调色
     * 板值语义化;noteExport 同族亮底导出色）+NoteIcon 调色族 */
    hlYellow: "#FEF08A",
    hlRed: "#DC2626",
    hlOrange: "#EA580C",
    hlGold: "#CA8A04",
    hlGreen: "#16A34A",
    hlBlue: "#2563EB",
    hlViolet: "#7C3AED",
    hlBgGreen: "#BBF7D0",
    hlBgBlue: "#BAE6FD",
    hlBgPink: "#FBCFE8",
    hlBgOrange: "#FED7AA",
    hlBgViolet: "#E9D5FF",
    /** noteExport 亮底导出色（灰阶族+纸底） */
    exGray100: "#F1F5F9",
    exGray400: "#D1D5DB",
    exGray500: "#6B7280",
    exGray600: "#4B5563",
    exPaper: "#FEFCE8",
    exMint: "#ECFDF5",
    exInk: "#1F2937",
    exInkDeep: "#111827",
    /** Modal/EmptyState 亮面系 */
    mdInk: "#151A23",
    mdPaper: "#E7EAF0",
    mdGray: "#9AA4B2",
    mdTeal: "#2DD4BF",
    mdTealDeep: "#06251F",
    mdTealMid: "#14B8A6",
    mdRedDeep: "#B91C1C",
    /** NoteIcon 13 色调色族 */
    niRed: "#EF4444",
    niBlue: "#3B82F6",
    niGreen: "#10B981",
    niAmber: "#F59E0B",
    niViolet: "#8B5CF6",
    niSlate: "#64748B",
    niRose: "#F43F5E",
    niGold: "#A16207",
    niSky: "#0EA5E9",
    niPurple: "#A855F7",
    niInk: "#334155",
    /** U-02 三段软底域（rgba 同值三元组语义收编——alpha 属装饰层参数,
     * 令牌锁基色;白 84/蓝 33/黑 12 高频三值+危险/成功软底） */
    softWhite: "#FFFFFF",
    softBlue: "#58A6FF",
    softBlack: "#000000",
    softDanger: "#E8484D",
    softSuccess: "#86EFAC",
    softInfo: "#8AB8FF",
    softWarn: "#FBBF24",
    softViolet: "#A78BFA",
    softTeal: "#2DD4BF",
    softCyan: "#37DCF2",
  },
  spacing: {
    /** 4pt 网格 */
    xs: 4,
    sm: 8,
    md: 16,
    lg: 24,
    xl: 32,
  },
  typography: {
    body: { size: 15, lineHeight: 1.6, weight: 400 },
    bodyStrong: { size: 15, lineHeight: 1.6, weight: 600 },
    title: { size: 20, lineHeight: 1.4, weight: 700 },
    heading: { size: 17, lineHeight: 1.5, weight: 600 },
    caption: { size: 12, lineHeight: 1.5, weight: 400 },
    /** 中文优先字体栈 */
    family:
      "-apple-system, 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif",
    mono: "'Sarasa Mono SC', 'JetBrains Mono', 'Cascadia Code', monospace",
  },
  radius: { sm: 4, md: 8, lg: 12 },
  motion: {
    fast: 100,
    normal: 200,
    slow: 300,
    easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
  },
  /** 无障碍（V22.1 §6.6 承继） */
  a11y: {
    minContrast: 4.5,
    minTouchTarget: 44,
    focusRingWidth: 2,
  },
} as const;

export type DesignTokens = typeof tokens;
export default tokens;
