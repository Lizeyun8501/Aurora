// U-07 FAB 显隐状态机——三约束单点决策（纯函数,组合表入测）。
//
// 约束谱系（口径冻结,仅形式化不改语义）:
//  ① 日历域例外（CALENDAR-VIVO 2026-11-01）: 日历 FAB 属日历域,由
//     CalendarView 渲染（日程+任务双入口）——笔记捕获 FAB 不渲染。
//  ② 键盘避让（ADR-007）: visualViewport 收缩=软键盘弹起 → 视觉隐藏
//     +aria-hidden;按钮保留 DOM（键盘收起即恢复,不失焦点上下文）。
//  ③ 其余永不隐藏（悬浮捕获常驻）。
//
// 优先级: 日历域 > 键盘避让 > 常显（日历页键盘态仍不渲染——域例外先行）。

/** FAB 显隐三态。 */
export type FabVisibility = 'visible' | 'hidden-calendar' | 'hidden-keyboard';

/** 状态机输入（路由域×键盘态）。 */
export interface FabStateInput {
  /** 当前路由域（view id） */
  view: string;
  /** 软键盘态（ADR-007 visualViewport 判定） */
  kbOpen: boolean;
}

/** 显隐决策单点（纯函数——组合表入测）。 */
export function fabVisibility(input: FabStateInput): FabVisibility {
  if (input.view === 'calendar') return 'hidden-calendar';
  if (input.kbOpen) return 'hidden-keyboard';
  return 'visible';
}

/** 状态→呈现 props 单点映射（class/aria/render 同源——视觉与语义不漂移）。 */
export interface FabPresentation {
  /** 是否渲染按钮 DOM（日历域=false;键盘态=true 仅视觉隐藏） */
  render: boolean;
  /** class 全量（fab 基类+状态修饰） */
  className: string;
  /** aria-hidden（键盘态=true——视觉隐藏同步语义隐藏） */
  ariaHidden: boolean;
}

export function fabPresentation(state: FabVisibility): FabPresentation {
  switch (state) {
    case 'hidden-calendar':
      return { render: false, className: 'fab', ariaHidden: false };
    case 'hidden-keyboard':
      return { render: true, className: 'fab fab-kb-hidden', ariaHidden: true };
    case 'visible':
      return { render: true, className: 'fab', ariaHidden: false };
  }
}
