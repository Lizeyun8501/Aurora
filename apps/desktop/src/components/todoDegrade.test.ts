// V29-#3: TodoView 真降级纯函数测试（desktop 无 jsdom——纯函数面测,fuzzy.test 同款;
// 组件级行为由两纯函数合成——首载失败=空+alert / 刷新失败=保留旧数据+status）。
import { describe, it, expect } from 'vitest';
import { keepItemsOnReloadFail, todoFailPresentation } from './TodoView';

describe('V29-#3 TodoView 真降级', () => {
  it('keepItemsOnReloadFail: 有旧数据保留（同引用——零重渲）/ null 或空→空数组', () => {
    const prev = [{ id: 'a' }, { id: 'b' }];
    expect(keepItemsOnReloadFail(prev)).toBe(prev);
    expect(keepItemsOnReloadFail([])).toEqual([]);
    expect(keepItemsOnReloadFail(null)).toEqual([]);
  });

  it('todoFailPresentation: 未失败=status 空文 / 首载失败（无数据）=alert「加载失败」/ 刷新失败（有数据）=status「已降级」', () => {
    expect(todoFailPresentation([], false)).toEqual({ role: 'status', text: '', degraded: false });
    expect(todoFailPresentation(null, true)).toEqual({ role: 'alert', text: '加载失败', degraded: false });
    expect(todoFailPresentation([], true)).toEqual({ role: 'alert', text: '加载失败', degraded: false });
    const d = todoFailPresentation([{ id: 'x' }], true);
    expect(d.role).toBe('status');
    expect(d.text).toContain('已降级');
    expect(d.degraded).toBe(true);
  });
});
