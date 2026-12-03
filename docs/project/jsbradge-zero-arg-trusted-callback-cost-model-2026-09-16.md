# JsBradge Windows V8 零参数标量 trusted callback 成本模型（2026-09-16）

## 结论

**实测（源码调用图）：** speed 零参数标量 callback 当前调用
`snapshot_v8_direct_method_dispatch`，其 `decode_v8_callback_data` 进入
`V8TypedObjectArena::resolve_callback_slot`。后者在已有 owner／isolate／kind／role／tombstone／epoch／payload 校验前，额外执行
`callback_slot_membership.find(candidate)`。

**实测（参照路径）：** 同一 Runtime 的普通 generated native callback 使用
`snapshot_v8_native_method_entry` → `resolve_trusted_callback_slot`。该函数保留相同的 callback context 和字段校验，只省略 membership set 查找。两条路径都由 Runtime 私有 `make_v8_callback_data` 发布两字段 Data；Data 不是 JS 参数或 receiver，JS 不能伪造其内部指针／epoch。

## 实施范围

只为 `v8_direct_typed_zero_arg_scalar_method_call` 增加 trusted direct-dispatch snapshot；显式参数仍回退 generic callback，signal/property/destructive/compact 路径不改。删除的完整步骤只有一次 callback-slot unordered-set membership lookup；不删除 owner-thread、disposed、registry、epoch、kind、role、tombstone、active epoch、payload 或 receiver generation/ABA proof。

## 安全证明边界

1. Data 的创建入口只有 `make_v8_callback_data`，其 slot 由当前 arena `activate_callback_slot` 建立并在发布前写入私有 InternalFields。
2. trusted resolver 仍执行 `callback_context_valid` 与 `resolve_callback_slot_fields`；因此跨 isolate、错误 kind/role、关闭、错误 epoch、tombstone 和空 payload 仍拒绝。
3. slot 的回收／tombstone 仍由 arena owner-thread 路径控制；trusted 只跳过集合 membership 证明，不改变 slot 生命周期或 payload。
4. scalar callback 后的 receiver lease、native-destroy 失效检查和 Node refresh 保留；不改变 ABA 或 GC 协议。

## 五维成本

- 性能：对每次零参数标量 callback 删除一次 hash-set 查找；独立纳秒收益未验证。
- 包体：speed-only 共享分支，无逐 API stub、无新表、无新 record；compact 不编译。
- 平台：仅 Windows V8 当前实施／验证；其它平台不构建、不外推。
- 维护：一处 snapshot helper、两条 callback-data 入口的静态 provenance 回归和错误 epoch/kind/role 夹具；不引入第二套生命周期算法。
- 正确性：只改变 callback Data 的受信解码，不改变 receiver/argument/return 或 Host 语义。

## Amdahl 与退出条件

若该 membership 查找占零参数标量调用时间比例为 `f`，其可删除比例为 `r`，speed 分支/布局增量为 `h`，上限模型为 `S = 1 / (1 - f×r + h)`；`f/r/h` 不能由现有总 benchmark 比值推导。若非计时 mutation 不能证明 trusted 与普通 resolver 在所有字段上等价，放弃本候选；若下一次正式 speed run 的 method_call 没有独立改善，也不继续微调该 helper。

本设计不改变 GodotJS、Host ABI、identity map、GC、Node 生命周期或冻结平台。
