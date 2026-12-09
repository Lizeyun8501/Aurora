# 派单任务书 · U-07——FAB 状态机（Bravo）

**派单**: Leo · 2026-12-07 · **卡号**: U-07（41 卡 L65;P2/2 人日;依赖 U-02 ✅ CLOSED）
**状态更新（12-09）**: **本卡已由 Leo 直执行收口**（8e18c5b——shared/ui-components layouts/fabState.ts 纯函数双件+组合表 6 测+MobileApp 单点接线;三约束口径冻结零视觉变化）——**U-08+U-13 串行前置已解,可开工**。
**域**: apps/mobile/src/styles/mobile.css + MobileApp.tsx ⚠（共用文件——单卡独占,无并行卡）

---

## 1. 前置对账（开工令第一步——必做）

1. `git fetch origin && git log --oneline HEAD..origin/main`——基线帧链
   24aed7c→ac2c538（F-08 收口）→ca28087（O-11 实证）→0c2f2bb（O-10 opener 迁移,
   CI 16/16）;开工帧注明回执。
2. CI 口径: 14~16/16 全绿常态（desktop-check 三连绿 24aed7c/ac2c538/0c2f2bb——
   **Test/desktop-check 再红即真回归**,OOM 标签先查注记纯 tail 通道）。
3. E0063 夹具纪律/长命令分段/当帧 commit——案录照旧。

## 2. 现状与断点（Leo 已核,2026-12-07）

| 面 | 现状 | 缺口 |
|---|---|---|
| **FAB 组件** | MobileApp.tsx 悬浮捕获 FAB（`.fab` 族+fab-today 日历域特例——CALENDAR-VIVO 11-01 口径）+键盘避让（`fab-kb-hidden`,ADR-007 visualViewport） | **状态机未形式化**——隐/显规则散在 if 链（键盘/日历域/永不隐藏三条约束各处硬编码） |
| **样式** | mobile.css L172-195（.fab/.fab-kb-hidden/fab-today/glass 变体族+暗色镜） | 状态组合爆炸面（键盘×日历域×按压×glass 变体）无统一状态语义层 |
| **A11y** | — | FAB 状态语义（aria-expanded/aria-hidden 同步）未与视觉态绑定 |

## 3. 任务分段（建议两段 commit）

- **段① 状态机形式化**: FAB 显隐决策收敛为显式状态机（输入=路由域/键盘态/
  捕获锁;输出=visible/hiddenToday/hiddenKb;单点函数+纯函数测试
  （每输入组合断言——组合表入测））;MobileApp 接线改单点消费;
- **段② aria 同步+边界测**: aria-hidden/aria-expanded 与状态机输出绑定;
  vitest 状态组合表测试全绿+真机目测建议入回执（不阻塞 DoD）。

## 4. DoD

- FAB 显隐全部走单点状态机（三约束可读可测: 永不隐藏×日历域例外×键盘避让）;
- vitest 新增面全绿+tsc 0 红;**CI 全绿**;mobile.css FAB 段样式零回归
  （仅语义层重构,不改视觉——U-08 CSS 拆分另卡）;
- 纯新增+重构面——**不改 FAB 视觉设计**（glass 变体/色彩冻结）。

## 5. 护栏与禁区

- **禁区**: mobile.css FAB 视觉段重写（本卡只形式化状态语义——CSS 拆分=U-08）;
  tokens 命名面;日历 FAB 特例语义（CALENDAR-VIVO 裁决口径冻结——日历域 FAB
  属日历域,不改归属）;
- MobileApp.tsx 大文件⚠——diff 外科级（FAB 相关行最小集）;
- u02: 新增样式若带 rgba 装饰须行级 u02-allow（sibling 行教训 0256d8f）。

## 6. 停手边界

- FAB 多动作展开（speed dial）——新功能非本卡;
- U-08 CSS 拆分/U-13 动效令牌——同域另卡（U-02 系列串行纪律已解——U-02 CLOSED）。

## 7. 回执要求

`issues/wf/bravo-U07-FAB状态机-回执.md`:两段锚+DoD 逐项+CI 终态;
CARD-REGISTRY U-07 行 CLOSED 回写。
