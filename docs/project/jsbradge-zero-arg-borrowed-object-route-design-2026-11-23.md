# Windows V8 零参数借用 Object 返回回调设计

## 目标

在公开 GDExtension、Windows V8 speed profile 中，为生成绑定的固定签名

```text
return = Object
ownership = BORROWED_OBJECT
argument_count = 0
```

增加一个按签名选择的普通 V8 回调。该签名覆盖 `Node.getParent()`，也覆盖其他
生成 API 中相同的借用 Object 返回形状。选择依据是生成方法描述和 native spec，
不使用单个 API 名称或 benchmark 场景名称。

## 与当前路径的差异

当前路径会进入 `v8_signature_native_method_call_impl<false, ...>`，其中没有用户
参数，但仍实例化通用签名返回存储、通用 native 调用结果、签名参数准备和通用
completion lambda。新路径删除这些只对值参数和 Variant 结果有意义的完整步骤，
直接把已解析的 native method handle 交给既有 raw ptrcall，再把返回的 native
Object 指针交给既有 identity map 和 wrapper materialization。

新路径保留以下步骤。

1. V8 receiver token 快照。
2. trusted callback Data 的 owner、epoch、role、payload 和 method plan 校验。
3. record 地址范围、arena、registry、epoch、generation、active、finalization、
   native-destroyed 和 namespace/object 形状校验。
4. class id 与生成 method plan 校验。
5. 当前 JS turn 已有 pin 的有效性，或 callback-local invocation lease。
6. raw ptrcall 期间的 lease/pin 保活。
7. ptrcall 返回后的 lease/pin 存活校验。
8. Object 返回的 Runtime identity map 查找、弱 Global 处理和 wrapper materialization。

没有删除同步 identity 撤销、PREDELETE、native-free tombstone、generation/ABA
检查、重入后的存活判断、weak 回收或 session teardown。

## 安全证明边界

线程约束与现有 direct callback 相同。所有 record 访问在 V8 owner thread 完成，
raw ptrcall 使用已经通过 callback admission 的 native pointer。跨线程 native-free
仍可先发布 `native_destroyed`，调用后的 lease/pin 校验会拒绝已死亡 receiver。

ABA 约束由快照中的 runtime epoch 和 generation、记录地址证明以及现有回收门共同
完成。record 在 invocation lease 或 turn pin 持有期间不能进入 free list。调用后的
返回物化再次通过 identity map 的 runtime、generation、host binding 和 native death
校验，不把返回的裸指针当作新的缓存身份。

重入约束不依赖“getParent 一定不会重入”的假设。raw ptrcall 可能触发任意原生
重入，回调只在 ptrcall 返回后读取 lease/pin 有效性。若 receiver 已销毁或记录
已失效，抛出既有 `JSB_OBJECT_DISPOSED` 路径，不继续物化返回对象。回调 Data 在
ptrcall 前完成快照，和现有普通签名路径使用同一生成注册生命周期。

## 成本模型

scene_churn 每个 40 周期执行 30,720 次 `getParent`，总计 94,720 个跨运行时
方法调用。零参数借用 Object 返回的候选减法是通用签名工作区、空参数准备、
`JsBradgeNativeCallResult` 包装和相应的 completion 分派。raw ptrcall、receiver
准入、lease/pin 和返回物化仍计入成本。

若每次该签名调用删除的通用桥接成本为 `d`，scene_churn 总时间为 `T`，则端到端
上限是 `30,720*d/T`。`d`、当前 T 和实际端到端收益在新 DLL 测试前均未验证，
不能从 13.42% 汇总差距反推。构造、挂接、脱离、connect 和 free 的成本不会由此
设计自动归因。

包体会增加一个共享 callback 和一个形状选择分支，生成方法表不新增 per-method
函数。预计增量为一个共享回调的代码与少量选择逻辑，精确 DLL 字节数在链接后
核对。不会引入 identity map、记录缓存、锁或 Host ABI 字段。

维护成本是维护一个签名级 callback 与现有 zero-arg scalar callback 并列，并保留
fallback 到通用路径。未来生成的相同签名方法自动受益。compact、非 Windows、
非 speed profile 不启用该入口。当前阶段只构建和验收 Windows V8，冻结平台不做
同步或构建。

## 与 GodotJS 的边界

GodotJS 的 `_godot_object_method` 仍按通用 MethodBind 路线构造 Variant 参数数组，
调用 `MethodBind::call`，再由 `gd_var_to_js` 通过 ObjectDB 取回 JS 对象。新入口
保留 JsBradge 的 typed method plan、公开 GDExtension raw ptrcall、稳定 Runtime
identity 和 weak lifetime 语义，不把 GodotJS 的 ObjectDB 作为第四种缓存引入。

## 验收顺序

1. 先做源代码与生成入口的静态门，确认只有精确签名进入新入口，其他参数形状回到
   原通用回调。
2. 重建 Windows V8 speed 和 test-probes DLL，核对来源指纹、导出、COFF 关键符号
   与包体变化。
3. 执行原正确性门、原 25 场景 × 40 轮完整非计时负载、identity、native-free、
   weak GC、重入和 teardown 验证。
4. 本轮不启动正式 benchmark。正式计时前重新申请单次授权，旧 c664 成绩不继承
   到新 DLL。

正式合同使用 `directEngineCalls=false`。入口通过公开 GDExtension provider 的 raw
ptrcall 工作，direct-engine-calls 构建只作为实现调试产物，不属于正式验收输入。

上述安全与适用性结论来自当前源码调用图。新入口的真实指令数、包体增量、端到端
收益和长期资格仍属未验证。
