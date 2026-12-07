# GodotTSX Windows V8 native Variant wrapper marker 减法与成本模型（2026-10-02）

## 1. 范围与结论等级

本设计只针对 Windows V8 `speed` 的 native Variant/container wrapper 公共创建步骤。
不改变公开 TypeScript API、Variant identity 规则、外部 Object pointer map、Node 所有权、
Object Host、GC 协议或任何冻结平台构建。正式 canonical benchmark 本轮不重跑；实现前后的
非计时回归与 exact-host 分阶段诊断不等同于正式性能验收。

下文标注：

- **实测（源码核验）**：来自当前 GodotTSX/GodotJS 源码调用图。
- **由实测推导**：只描述可以从调用图直接推出的删除步骤与安全条件，不填写未经隔离测量的纳秒收益。
- **未验证**：需要新 DLL 或正式样本才能回答的性能、包体和平台数字。

## 2. 已核实的现状与差异

**实测（源码核验）：** `make_v8_native_variant_wrapper` 每次创建 wrapper 时依次执行：

1. 从 `ObjectTemplate` 创建对象并设置 prototype；
2. 从 arena 取得/填充 Variant record；
3. `new`/复用 `V8NativeVariantLifetimeToken`，为 token 安装 weak `v8::Global<Object>`；
4. 在第二 internal field 中执行 `v8::External::New(isolate, lifetime)`；
5. 把 record 与该 External 分别发布到两个 internal field。

**实测（参照源码）：** GodotJS 的 primitive/container wrapper 使用一个 Variant 指针 internal
field，并把同一 Variant 指针交给 V8 backing-store deleter；没有为每个 wrapper 再创建一个
承载 token 指针的独立 `External` 对象。

**由实测推导：** 第 4 步不负责 Variant 所有权、weak 回调或 ABA 证明；真正的生命周期事实
仍在 `LifetimeToken`（weak Global、record、release id）与 arena record 中。因而可以删除
“每个 wrapper 创建一个 External”这一完整步骤，同时保留第二 field 的 External brand，避免
把 native wrapper 误认成普通 JS 对象。

## 3. 方案

每个 `V8NativeVariantWrapperState` 创建两个长期存活的 marker：

- `active_marker`：值为当前 state，表示第二 field 是本 Runtime 的活动 wrapper brand；
- `disposed_marker`：值为全局 disposed tag，表示 wrapper 已显式失效。

每个 `GodotTSXNativeVariantRecord` 增加一个非拥有的 `void *lifetime_token` 反向指针。
活动 wrapper 的第二 field 只写 `active_marker`，token 由 record 反向指针取得；显式 dispose
先完成现有 record/release-id 校验与 `dispose_and_recycle`，再 unlink/reset weak token、清空
反向指针、把第二 field 改为共享 `disposed_marker`。GC weak callback 仍直接从 token 取得
record，清空反向指针后调用原有 `release_from_gc_thread`。

这不是 stable-record 变体：record 仍按现有 arena/generation/release-id 复用，token 仍按现有
weak watcher 规则创建/回收；新增指针只在 wrapper 活跃期间存在，不成为 identity cache。

## 4. 安全证明边界

### 4.1 ABA 与 stale wrapper

`dispose` 只接受 callback 已验证的 record，并额外要求第二 field 的 marker 值等于当前
wrapper state；随后检查 `record->lifetime_token == token`、`token->record == record` 和
`token->release_id`。unlink 在 record 回收到 free list 之前完成，旧 token 不可能指向新一代
record。generation/release-id/registry/active 检查保持原样。

### 4.2 线程

反向指针只由 owner thread 写入/清空。V8 weak callback 不读取反向指针来决定释放目标，仍
使用 token 自己保存的 record/release-id，并走现有跨线程入队或 owner-thread 回收路径。因此
没有新增跨线程 map、无锁 ObjectDB 或 hazard pointer。

### 4.3 GC、异常与 teardown

token 分配失败、marker 发布失败和初始化异常仍走原有 cancel/dispose 回滚。Runtime teardown
先释放 watcher，再销毁 marker；`unwatch` 在清除 token 之前清空 record 反向指针。arena/session
关闭顺序不变，仍要求 outstanding record/GC 回调收口。disposed wrapper 的第二 field 继续是
External，旧的 brand/重复 dispose 拒绝语义不变。

## 5. 五维成本模型

| 维度 | 删除/新增 | 结论 |
| --- | --- | --- |
| 性能 | 删除每 wrapper 一次 `External::New` 及其 V8 heap object；增加一次 record 反向指针写入与 marker 读取 | **由实测推导**：删除步骤对所有 native Variant/container getter 通用；净 ns 收益未验证 |
| 包体 | 两个 `Global<External>`、一个 record 指针和少量校验 | **未验证**：必须以 speed/compact 实际 DLL 计算；不外推 WASM/移动包体 |
| 平台矩阵 | 只在 Windows V8 speed 启用；兼容 API、compact 和冻结平台保留旧路线 | **设计已确定**；其他平台不自动同步 |
| 正确性 | 保留 weak Global、record ownership、generation、release-id、active/registry 与 teardown | **实测/源码核验后验证**：需跑既有 wrapper/arena/GC 回归 |
| 维护 | marker 生命周期、record 反向指针清理、两份 marker 断言 | **由实测推导**：维护面小于引入新 cache/batch ABI，不改生成器 |

## 6. Amdahl 边界与产品价值

**未验证：** 当前没有把 `External::New` 从完整 `data_pipeline` 或属性 getter 中独立计时，不能
用总 ratio 倒推收益。即使该步骤全部为零，`ObjectTemplate::NewInstance`、prototype 设置、
Host ptrcall、TypedArray decode、arena record、weak Global 与显式 dispose 仍存在；因此它不是
“追平 GodotJS”的承诺，也不能替代后续可选 batch API。

如果 GodotJS 以后补齐同样的 marker/typed wrapper 减法，GodotTSX 剩余价值仍是可审计构建与
provenance、TS descriptor/生成器、热重载事务、生命周期诊断和可选批量 API 的商业交付能力，
而不是把这一常数减法当作永久性能壁垒。

## 7. 验收顺序

1. 静态检查：marker 只在 state 初始化创建，活动/失效 field 发布顺序固定，record/token 清理
   发生在 recycle 之前。
2. 构建 Windows V8 speed DLL，记录 source/input/DLL SHA；不构建冻结平台。
3. 运行 wrapper/arena/Ref-GC/teardown 非计时回归。
4. 用同一 exact 4.6.2/V8 host 运行 `data_pipeline` 八个分段诊断（不作为 formal run）；
   仅比较当前候选与当前基线的直接结果，保留全部日志。
5. 若正确性或资源计数失败，回退该候选；若通过且有稳定方向，再由用户另行授权正式
   Windows V8 speed benchmark。
