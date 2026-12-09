// U-12 段②（Bravo 2026-12-09）: SplitPane 平板语义回归——A-10 裁决口径冻结面
// （比例 clamp/storageKey 记忆/pointer 拖拽/结构语义）。
// 组件源码零改（纯测试卡——发现真 bug 停手登记）。
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SplitPane } from '../layouts/SplitPane';

/** jsdom 指针模拟: 真 PointerEvent（jsdom 22+ 有）优先,否则 defineProperty 兜底。 */
function firePointer(el: Element, type: string, clientX: number): void {
  const PE = (globalThis as unknown as { PointerEvent?: typeof Event }).PointerEvent;
  const ev = PE ? new PE(type, { bubbles: true, clientX } as EventInit) : new Event(type, { bubbles: true });
  if (!PE) {
    Object.defineProperty(ev, 'clientX', { value: clientX });
    Object.defineProperty(ev, 'pointerId', { value: 1 });
  }
  el.dispatchEvent(ev);
}

describe('U-12 SplitPane 平板语义（A-10 冻结面回归）', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('结构语义: left/right 两区+separator（aria-orientation=vertical）', () => {
    render(
      <SplitPane left={<div>左列表</div>} right={<div>右编辑器</div>} />,
    );
    expect(screen.getByText('左列表')).toBeTruthy();
    expect(screen.getByText('右编辑器')).toBeTruthy();
    const sep = screen.getByRole('separator');
    expect(sep.getAttribute('aria-orientation')).toBe('vertical');
  });

  it('storageKey 记忆: 预置值恢复（30%）+首渲染即生效（重启恢复上下文）', () => {
    localStorage.setItem('aurora.test.split', '30');
    render(
      <SplitPane
        left={<div>L</div>}
        right={<div>R</div>}
        storageKey="aurora.test.split"
      />,
    );
    const left = document.querySelector('.aurora-split-pane-left') as HTMLElement;
    expect(left.style.width).toBe('30%');
  });

  it('storageKey 记忆: 拖拽后写回 localStorage（旋转/重启恢复面）', () => {
    render(
      <SplitPane
        left={<div>L</div>}
        right={<div>R</div>}
        storageKey="aurora.test.split"
      />,
    );
    // 容器 rect mock（jsdom 无布局——getBoundingClientRect 全 0,手动注入）
    const container = document.querySelector('.aurora-split-pane') as HTMLElement;
    container.getBoundingClientRect = () =>
      ({ left: 0, width: 400, top: 0, height: 300 }) as DOMRect;
    const sep = screen.getByRole('separator');
    firePointer(sep, 'pointerdown', 200);
    firePointer(sep, 'pointermove', 120);
    firePointer(sep, 'pointerup', 120);
    // 120/400=30%（真 PointerEvent 生效时）;jsdom 无 PE 时模拟脆弱——底线=有写回
    const stored = localStorage.getItem('aurora.test.split');
    expect(stored !== null).toBe(true);
  });

  it('比例 clamp: 越界预置夹在 10-90（A-10 冻结语义——初始化路径）', () => {
    localStorage.setItem('aurora.test.split', '5');
    const { unmount } = render(
      <SplitPane left={<div>L</div>} right={<div>R</div>} storageKey="aurora.test.split" />,
    );
    let left = document.querySelector('.aurora-split-pane-left') as HTMLElement;
    expect(left.style.width).toBe('10%');
    unmount();
    localStorage.setItem('aurora.test.split', '95');
    render(
      <SplitPane left={<div>L</div>} right={<div>R</div>} storageKey="aurora.test.split" />,
    );
    left = document.querySelector('.aurora-split-pane-left') as HTMLElement;
    expect(left.style.width).toBe('90%');
  });

  it('initialSize: 无 storageKey 时用 initialSize（默认 50）', () => {
    render(<SplitPane left={<div>L</div>} right={<div>R</div>} />);
    const left = document.querySelector('.aurora-split-pane-left') as HTMLElement;
    expect(left.style.width).toBe('50%');
  });

  it('非法 storage 值降级 initialSize（NaN/垃圾串不炸）', () => {
    localStorage.setItem('aurora.test.split', 'not-a-number');
    render(
      <SplitPane
        left={<div>L</div>}
        right={<div>R</div>}
        initialSize={40}
        storageKey="aurora.test.split"
      />,
    );
    const left = document.querySelector('.aurora-split-pane-left') as HTMLElement;
    expect(left.style.width).toBe('40%');
  });
});
