// U-07 FAB 状态机组合表测——三约束×优先级×呈现映射全组合。
// 口径冻结面: CALENDAR-VIVO 11-01（日历域例外）/ADR-007（键盘避让）。
import { describe, it, expect } from 'vitest';
import { fabVisibility, fabPresentation } from '../layouts/fabState';

describe('U-07 FAB 显隐状态机（组合表）', () => {
  // 输入组合表: view × kbOpen 全格（4 格——三态+优先级）
  const table: Array<[string, boolean, string, string]> = [
    // view,      kbOpen,  期望态,             断言语义
    ['calendar', false, 'hidden-calendar', '日历域例外——不渲染'],
    ['calendar', true, 'hidden-calendar', '日历域 > 键盘避让（优先级）'],
    ['notes', true, 'hidden-keyboard', '键盘避让——视觉隐藏保 DOM'],
    ['notes', false, 'visible', '其余常显（永不隐藏）'],
  ];
  for (const [view, kbOpen, expected, why] of table) {
    it(`fabVisibility(${view},${kbOpen}) = ${expected} —— ${why}`, () => {
      expect(fabVisibility({ view, kbOpen })).toBe(expected);
    });
  }

  it('呈现映射三态全表（class/aria/render 同源）', () => {
    expect(fabPresentation('visible')).toEqual({
      render: true,
      className: 'fab',
      ariaHidden: false,
    });
    expect(fabPresentation('hidden-keyboard')).toEqual({
      render: true,
      className: 'fab fab-kb-hidden',
      ariaHidden: true,
    });
    expect(fabPresentation('hidden-calendar')).toEqual({
      render: false,
      className: 'fab',
      ariaHidden: false,
    });
  });

  it('任意非日历域均走键盘/常显两态（域白名单外全覆盖）', () => {
    for (const v of ['inbox', 'trash', 'graph', 'search', 'tasks']) {
      expect(fabVisibility({ view: v, kbOpen: false })).toBe('visible');
      expect(fabVisibility({ view: v, kbOpen: true })).toBe('hidden-keyboard');
    }
  });
});
