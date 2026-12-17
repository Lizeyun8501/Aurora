# R-β2 · TodoView 失败态「已降级」文案失真+role 错配（对 U-15 42bcdf4 复核 · Bravo）

**对象**: 42bcdf4（U-15——TodoView role=status 三分支+states.md inline 变体行）
**性质**: 行为级语义缺口（CI 永远抓不到——读屏/文案诚实面）
**Severity**: 低-中（无数据破坏;a11y 语义+文案失真）

## 实证（行为级——数据流直读 TodoView.tsx:53-57）

```ts
.catch(() => {
  if (alive.current) {
    setItems([]);      // ← 失败=items 清空（无缓存保留）
    setFailed(true);
  }
})
```
- failed=true 且 **items=[]**（无数据可显）——文案「加载失败（**已降级**）」+
  role=status——**「已降级」语义=数据仍显降级可用**,此前提在失败径**不成立**
  （清空=纯失败空态）;status（不催促）对纯失败=读屏用户不知严重性
- states.md inline 变体行（Leo 新登记）写「error 降级形仍=status——降级语义
  **已显数据**,非纯失败不路由 alert」——**行适用前提与 TodoView 失败径实况
  矛盾**（矩阵行本身对——TodoView 用例不满足前提）

## 修法（二选一——最小正确建议 a）

**a. 语义诚实（最小 diff）**: 失败分支文案去「已降级」→「加载失败」+role 按
  failed 分支切 `role={failed ? 'alert' : 'status'}`（纯失败=alert 催促重试
  感知;states.md 准则「error=alert」归位）——2 行 diff。
**b. 真降级（语义对齐文案）**: catch 保留上次 items（不清空——缓存降级真
  显数据）+failed 仅标刷新失败——需「首载失败」与「刷新失败」分流（首载
  items=null 无缓存=仍需 a 形）——改动大,不建议本卡。

**建议 a**（U-15 补丁级——Leo 领地内 10min;或直派 Bravo 落——TodoView
Bravo 领地 ✓）。

## 附: A-01①（a0d3883）复核——无断链
- 文件级 vi.mock 工厂 throw+findByRole('alert') await+三要素+零 canvas 严断言 ✓
- 微建议（非 bug）: 文件级 mock=本文件未来加「pdf 成功渲染」用例时需局部
  mock/`vi.doUnmock`——建议测头注记一行（防后来者困惑）
- chunk 脚本假阳性（getDocument 泛名→GWO/pdfjs 特有串）自踩自修 ✓ 方法对

## 复核纪律自审
- 行为级测试武器: 数据流直读（catch 分支）+矩阵行前提对照——非文案挑刺
- R-β2=序列续（R-β1=10-21 !idx 误杀 idx=0）
