# U-14 桌面三栏栅格回执 · Bravo（任务书 dispatch-U14-桌面三栏栅格-Bravo.md）

## 前置对账
U-09 已收口（5d66e0c——CI 14/14）;基线续其帧。

## 两段 commit 锚
- **5d6af39** 段①: 栅格层——纯函数双件+DesktopShell 消费
- **c22fe4e** 段②: 折叠语义测+组合表 6 断言

## 段① 栅格体系化
- **shared/layouts/shellGrid.ts** 纯函数双件（U-07 fabVisibility 形态先例——
  重依赖壳组件（invoke/window）不可渲染测的标准解）:
  - `shellGridColumns()` =「auto minmax(0,1fr)」——顶层两列: Sidebar 包裹列
    auto 跟 width（折叠 0.18s 过渡由 width 驱动**不动**）+内容区 1fr
    （=flex:1 等价;0 下限=窄窗可缩——现有行为冻结）
  - `contentGridColumns(rightOpen)` = 右栏开「minmax(0,1fr) 4px auto」三列
    （编辑器弹性|拖拽热区 4px|InfoPanel auto——DK-3.1v2 钳制 [220,480] 保持）/
    关单列（热区与面板同条件渲染——不占列）
- **DesktopShell 两处消费**（1976 行文件最小 diff: flex→grid+gridTemplateColumns
  函数调用;minWidth:0/minHeight:0 语义全保留）——flex[shrink0 固定宽+flex1]
  ≡ grid[auto+1fr] 数学等价——**行为零改**（V23-I5 冻结: 折叠 width 语义保持,
  不卸载保滚动位——卡面「grid-template 切换**或** width 语义保持」选后者）

## 段② 测试
- **u14ShellGrid.test.ts 6 断言**: 顶层行参锁定/**恒等函数防线**（折叠不引入
  grid-template 第二机制——列突变会覆盖 width 过渡动画=行为回归防线）/
  右栏三列·单列/minmax 0 下限/列 token 计数（minmax 内含空格——正则计）

## DoD 逐项
- [x] 三栏栅格体系化（grid-template 语义三元+弹性承载——断点语义=minmax 自适应,
  现有窄窗行为冻结未加硬断点=零改）
- [x] **行为零回归**（数学等价证明+width 折叠语义不动——不卸载/滚动位/拖拽
  钳制全冻结）
- [x] vitest 新增面全绿（169/169）;CI 终态见下

## 验证矩阵
vitest 169/169（含新 6）· desktop tsc 0 红 · desktop build 0 红

## 停手边界
- 四栏/可停靠面板体系——未碰（新功能非本卡）;移动端栅格——未碰（另域）
- 拖拽调宽——保持未重实现（语义重述于 contentGridColumns 文档注释 ✓）

## 41 卡流水线 Bravo 线收官
U07（Leo 收口）/U08U13/U09/U10U12（U-10 段 Leo）/U14/F08/F09 全线闭环——
V26 41 卡 Bravo 池清空。
