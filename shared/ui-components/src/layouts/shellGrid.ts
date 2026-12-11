// U-14 段①（Bravo 2026-12-12）: 桌面三栏栅格语义——纯函数双件（U-07
// fabVisibility 形态先例: 纯函数+组合表测——重依赖壳组件不可渲染测的
// 标准解法）。V23-I5 裁决冻结: 折叠=包裹层 width 语义保持（不卸载保
// 滚动位）——栅格只做承载语义（行为零改）。

/** 顶层两列栅格: Sidebar 包裹列（auto=跟包裹层 width——折叠 width→0 列随缩,
 * 0.18s 过渡由 width 驱动不动）+内容区弹性列（minmax(0,1fr)=flex:1 等价,
 * 0 下限=窄窗可缩——现有行为冻结）。 */
export function shellGridColumns(): string {
  return 'auto minmax(0, 1fr)';
}

/** 内容区列栅格: 右栏（InfoPanel——DK-3.1 常驻信息面板）开=三列
 * （编辑器弹性|拖拽热区 4px 钳制 [220,480]|右栏 auto）;关=单列弹性。
 * 热区与面板同条件渲染（selectedId&&sidePanelOpen——DK-3.1v2 既有语义）。 */
export function contentGridColumns(rightOpen: boolean): string {
  return rightOpen ? 'minmax(0, 1fr) 4px auto' : 'minmax(0, 1fr)';
}
