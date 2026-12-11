// U-14 段②（Bravo 2026-12-12）: 三栏栅格纯函数组合表测——栅格行参断言
// +折叠语义（V23-I5 冻结面: width 保持——纯函数恒定不引入第二折叠机制）。
import { describe, it, expect } from 'vitest';
import { shellGridColumns, contentGridColumns } from '../layouts/shellGrid';

describe('U-14 三栏栅格行参（V23-I5 冻结面）', () => {
  it('顶层两列: auto（跟包裹层 width——折叠语义保持）+ minmax(0,1fr)（主区弹性保底）', () => {
    expect(shellGridColumns()).toBe('auto minmax(0, 1fr)');
  });

  it('顶层恒定——折叠不引入 grid-template 第二机制（width 0.18s 过渡唯一驱动）', () => {
    // 恒等函数: 无参=无态切换——grid 列突变会覆盖 width 过渡动画（行为回归防线）
    expect(shellGridColumns()).toBe(shellGridColumns());
  });

  it('内容区右栏开: 三列「1fr|4px 热区|auto」（DK-3.1v2 拖拽热区定宽）', () => {
    expect(contentGridColumns(true)).toBe('minmax(0, 1fr) 4px auto');
  });

  it('内容区右栏关: 单列弹性（热区与面板同条件渲染——不占列）', () => {
    expect(contentGridColumns(false)).toBe('minmax(0, 1fr)');
  });

  it('minmax(0,·) 0 下限: 窄窗主区可缩（现有行为冻结——flex:1+minWidth:0 等价）', () => {
    expect(shellGridColumns()).toContain('minmax(0, 1fr)');
    expect(contentGridColumns(true)).toContain('minmax(0, 1fr)');
  });

  it('列数与语义: 顶层 2 列/内容区 3 或 1 列（栅格承载语义自述）', () => {
    // minmax(0, 1fr) 内含空格——按列 token 计（minmax 整体/minmax 外单词）
    const cols = (tpl: string) => (tpl.match(/minmax\([^)]*\)|[^\s]+/g) ?? []).length;
    expect(cols(shellGridColumns())).toBe(2);
    expect(cols(contentGridColumns(true))).toBe(3);
    expect(cols(contentGridColumns(false))).toBe(1);
  });
});
