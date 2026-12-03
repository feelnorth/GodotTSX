# 公开 GDExtension 直接构造路径成本模型

日期：2026-11-01。目标：解释并修复 Windows V8 speed 的对象创建、显式释放、
父节点销毁和 scene_churn 共同成本。基线为6583正式批次；该批对象生命周期族
1.1145、场景周转1.2305，性能预算未通过。

## 已核对的完整调用链

**实测（源码核验）：** 6583公开GDExtension的
`engine_object_host::construct()`调用 `ClassDBSingleton::instantiate()`，返回一个
`Variant`；随后通过 `variant_get_type_constructor(OBJECT)`把Variant还原为原生
对象指针，临时Variant再析构。RefCounted还要额外走一次公开`reference()`。

GodotJS的native constructor在
`.tools/godot-4.6.2-src/modules/GodotJS/bridge/jsb_transpiler.h`直接执行
`ClassDB::instantiate(original_name)`得到`Object*`，然后在Environment绑定阶段
执行其RefCounted引用处理和ObjectDB登记。它没有经过ClassDB singleton的Variant
返回路径。

官方Godot 4.6.2的`gdextension_interface.cpp`确认公开接口
`classdb_construct_object`直接调用`ClassDB::instantiate_no_placeholders`；该路径
保留`p_notify_postinitialize=true`，因此内建Node3D的完整postinitialize、signal
mutex和普通Object初始化仍执行。当前`classdb_construct_object2`明确关闭
postinitialize，本方案不使用它。

## 本轮删除的完整步骤

仅在可选Windows V8 speed、非编辑器运行时且引擎提供
`classdb_construct_object`时，构造路径改为：

1. 直接通过公开GDExtension函数取得`GDExtensionObjectPtr`；
2. 继续原有binding attach、binding state、identity发布、RefCounted保留和失败回滚。

由此删除一次`ClassDBSingleton::instantiate`的Variant调用边界、Variant object
转换、临时Variant析构，以及相应的godot-cpp包装路径。对象关联、identity map、
GC、Signal事务、Node状态和销毁责任不删除。

编辑器hint为真时保留原`ClassDBSingleton::instantiate`，避免改变编辑器runtime
class placeholder语义。公开函数指针不存在时也保留旧路径，兼容未来关闭deprecated
接口的Godot版本。正式Windows模板是非编辑器运行时，直接路径才会命中。

## 安全证明

- `classdb_construct_object`和旧`ClassDB::instantiate`都由同一Godot ClassDB完成
  native creation；公开接口实现只改变返回载体，不绕过Object构造函数。
- 两者都执行postinitialize；不使用`classdb_construct_object2`，因此不会跳过
  signal mutex或`NOTIFICATION_POSTINITIALIZE`。
- 非RefCounted对象的所有权继续由原Host attach和Runtime显式销毁管理；直接路径对
  RefCounted调用公开`init_ref()`，把构造后的初始引用正规化为Runtime持有的一份。
  只有Variant fallback继续走原公开`reference()`，因此两条路径的引用合同分别明确。
- 直接返回的指针只在当前owner线程使用；没有新增identity缓存、指针map、record
  变体、跨线程读取或ABA窗口。构造失败仍走原`abort_constructed`。
- 函数指针在GDExtension初始化时从同一公开proc resolver取得；为空或编辑器hint
  时回退旧路径，不改变锁序、session、binding callback和回收队列。

## 五维成本与边界

| 维度 | 结论 |
| --- | --- |
| 性能 | 删除构造期间完整Variant往返；预计直接影响所有新建Node链路，实际收益待非计时和正式测量验证 |
| 包体 | 只增加一个函数指针和分支，DLL增加量预计小于数据结构级变化；以构建SHA为准 |
| 平台 | 本轮仅Windows V8 speed动态验证；compact、Android V8、微信/抖音WASM不继承结果 |
| 维护 | 保留旧回退路径；依赖公开deprecated接口在Godot 4.6仍存在，后续版本需重新检查 |
| 正确性 | 保留完整postinitialize、attach、identity、Ref、destroy和rollback合同 |

Amdahl上限只能写成`Tnew/Told = 1-f+h`：`f`是Variant构造/转换/析构在完整对象
事务中的占比，`h`是函数指针分支与fallback检查成本。现有正式汇总不能填写`f`；
本轮不承诺对象链可因此追平。参照实现补齐同样的直接构造后，JsBradge仍保留
官方Godot插件部署、类型化API、构建诊断和脚本reload价值。

## 验证计划

只改`native/jsbradge_runtime/core/jsbradge_public_object_api.cpp`，先构建release和
test-probes，再执行官方编辑器与发布模板原13项正确性、两库原25场景×40轮完整
非计时和源码／产物SHA核验。正式性能需要新DLL完成前置验证后再单独授权；不继承
6583成绩，不重跑冻结平台，不修改Host、SDK或Godot引擎。

## 候选实测结论：拒绝

**实测：** 候选release为`0e1c035d4775332998b10b2e96ddd7b9896d58146ee72b8bbb0636b814cca7c9`。
官方模板第1项safety诊断退出时报告`ObjectDB instances leaked at exit`，恢复基线
在相同诊断中无该泄漏；候选teardown的`nativeDestroyCount`为10，恢复基线为11。
候选没有通过原正确性门，因此不进入完整非计时或正式性能。

**实测：** 候选已从Runtime撤回。恢复6583源码后重新链接的release／probes为
`c18232de55a077de5192abd536571714298120a478c9640e4ed4ef5d1dda573b`／
`b050231aaea3114902c70970105fcc5b31ad3ff0a1221d7371d9482317e12c44`；源码和输入
指纹回到6583，但重新链接SHA不同。恢复产物已通过原57项所有权、官方编辑器／模板
正确性和两库25×40完整非计时；正式性能不继承。

**结论：** 首个候选的泄漏来自错误的RefCounted持有转换，不是构造入口本身已经被
证明不可用；首个候选关闭，不能把它的性能或正确性继承给后续DLL。

## 泄漏根因已定位

**实测（Godot源码与退出日志）：** 泄漏对象是`Resource`，退出时引用计数为1。
Godot 4.6的`RefCounted`构造初始计数为1；GodotJS绑定路径调用`init_ref()`，该
方法会把初始计数正规化为Runtime持有的一份引用。候选直接路径错误地调用了
`reference()`，把计数再加一，随后原Runtime释放只减少一份，留下计数1和ObjectDB
实例。候选失败因此不是构造函数本身不可用，而是RefCounted所有权转换错误。

修正候选必须调用公开`RefCounted.init_ref`（method hash 2240911060），非RefCounted
保持零引用操作；该修正仍保留旧Variant fallback、编辑器fallback和原回滚合同。

## 修正候选前置验收

**实测：** 修正候选release为
`5f2222bd696e4ffd2a340fbaca3b65c841df91ecbaeabca7d18d3cb499b5fb88`，test-probes为
`d5c814f24a24ef8a722ae74753c2da8468716d7a52bddc918f3df8eaca1de57b`。57项所有权、
官方编辑器／发布模板正确性，以及两库原25场景×40轮／642检查点完整非计时均通过。
两库完整报告退出时的record、pending native destroy、pending GC、registry handle、
Host in-flight/live binding均归零；`timingCollected=false`。

**由实测推导：** `init_ref()`修正了首个候选多持有造成的Resource/ObjectDB泄漏，
当前候选可以进入一次全新的正式性能资格流程。不能据此声称对象生命周期或场景周转
已经提速，6583及更早DLL成绩不继承。

**未验证：** 当前SHA的正式性能、长期、compact、Android V8以及冻结小游戏平台。
完整证据见`artifacts/windows-v8-public-gdextension/20261101-03/验收结果.md`和
`acceptance-validation.json`。
