# 官方 Godot GDExtension 迁移实施合同

日期：2026-10-30。承接用户要求继续实际改造；先于本批 Runtime 编辑记录。

## 目标与范围

默认 Windows V8 DLL 只消费公开 GDExtension。保持现有生成绑定、native slots、
ptrcall、Variant codec、V8 arena、identity map、GC、reload 和诊断语义。
删除两项引擎私有 proc-address 的部署依赖，不构建引擎，不迁移 GodotJS。
c88a、共同 Host 和既有资格原件保留；新 DLL 不继承其成绩。

## 统一的 library binding 所有权

**实测（源码核验）：** 公开 token 为入口收到的 library；godot-cpp 也使用它。
原每 Runtime session token 不能直接作为公开 token。把 Runtime record 覆盖
godot-cpp wrapper 会破坏其全部 Object 转换，不能采用。

**设计，待验证：** DLL 在入口提供三个公开 binding 函数的 SDK 适配，
其它 proc-address 原样传递。引擎中始终只有该 library 的一份 binding，
由 DLL 所有：包含可选 godot-cpp wrapper 及其原 callbacks、各 session 的
既有 record 关联。SDK 仍得到原 Object wrapper；arena 得到原 record。
没有新的 JS identity map，也不改 godot-cpp 源码、ABI 或 Object 布局。
不提供 listener 注册、事件订阅或调用效果路由；原 Host 的 free/ref 两种
回调职责整体迁入这份 binding，原 Host 与新实现不同时参与对象管理。

每份 binding 的互斥保护关联的加入、精确解除和通知。native-free 同步通知
所有仍注册的 session，让原 arena 在回调返回前完成失效和 exact erase。
Ref 回调保留原返回值合取、受控最后释放和回调在途计数。SDK wrapper 释放
放在 Runtime native-free 通知之后。session detach 只移除其关联，不删除
其他 Runtime 或 SDK wrapper。空 binding 可保留到原生销毁；不持有原生 Ref。
常规调用不遍历这些关联；只有已有 attach/lookup/detach/ref/free 边界进入。

锁序：引擎 binding 锁 -> 本地 binding 锁 -> 原 arena 的同步失效/队列发布。
本地锁内不调用会再次取得引擎 binding 锁的 API；不进入任意业务回调。
owner-thread Ref true 保留原 V8 root 提升，worker 仅发布。已有 generation/
epoch、队列 pin 和 finish_close 的 live/in-flight 归零门保持。仍不承诺任意
worker 可在主线程使用 Object 的同时销毁它；不扩大 Godot 的线程合同。

原生 DLL 配置保持 reloadable=false。脚本 reload 关闭各 session，再建新
session；正常扩展关闭须先关闭 Runtime、排空其关联，再结束 SDK/资源接入。
不把原生带活对象热卸载算入本批已支持能力。

## 方法准入和调用

注册期用公开 ClassDB 方法资料核对 static、vararg、返回、参数、Object 类、
容器约束和默认值。按固定 Godot 的兼容 hash 算法核对当前完整签名，再调用
classdb_get_method_bind，避免兼容 hash 回退冒充当前签名相等。元数据缓存
限定在注册期；热入口只消费不可变已审核句柄和原 native slots。
公开 object_method_bind_ptrcall 执行原 ptrcall；fixed-vararg 继续用公开
object_method_bind_call。副作用发生后不以失败为由再执行兼容调用。
原 fused 完成条件、alive 检查和 binding-state 查询保留在 DLL。

## 构造与回收

采用公开 ClassDB.instantiate：与原 ClassDB::instantiate 共用完整构造、
postinitialize 和 placeholder 策略，避开直接 construct_object2 省略内部
postinitialize 阶段的差别。从返回 Variant 提取原生 Object，不强制创建
godot-cpp wrapper；RefCounted 在临时 Variant 释放前取得一份 retain，
移交给原 arena，避免重复 init_ref。发布失败仍走原 abort 事务。
Node 挂接、Ref 实际计数使用公开 ptrcall；销毁使用 object_destroy。
不能删挂树保护、取消销毁回滚、精确 retain 归还或外部引用保护。

## 成本、通用性与验证

- 删除完整私有引擎模块部署要求；不是承诺删掉所有生命周期工作。
- 统一替换全体方法/对象边界，不按 API、场景或跑分名分支。
- 性能：公开 ptrcall 保留 native slots；状态查询和构造增加 ABI/Variant
  成本，binding 共用增加本地同步；实际影响待测，不能预支追平结论。
- 包体：增加 DLL 内适配代码和每个已绑定原生 Object 的关联存储，删除
  定制引擎分发依赖；具体字节由构建记录，speed 仍为可选模式。
- 平台：只改造/构建 Windows V8；Android、微信、抖音继续冻结，Web/WASM
  不直接继承 DLL 可行性。没有将新实现扩散到冻结平台。
- 维护：集中一份公开 ABI 适配与版本签名校验，无 SDK/引擎补丁叠加。
- Amdahl：未知旧私有边界占比 f，且有新成本 h；只能写
  S=1/(1-f*r+h)，不填写百分比。首要收益是官方引擎插件交付。
- 参照补齐后的价值：类型化 API、可选包体、构建诊断、脚本 reload 和稳定性。

先进行 SDK wrapper/双 Runtime/free/ref/关闭的实际验证，再运行原正确性及
两库原25场景×40轮非计时负载。只允许适配部署身份和官方引擎入口，保持
原业务断言、预算、失败记录。正式性能测试前单次请求授权。

本文的设计不是迁移通过结果；实施/失败/验证状态将按实际产物追加。

## 2026-10-30：官方引擎验证中的 Callable 自检故障

**实测（原崩溃、调试栈和 COFF 核验）：** e974 的 arena 验证在
`run_v8_runtime_function_callable_dispose_probe` 结束处崩溃。DLL RVA
`0x3032574` 对应自检偏移11044；原对象文件偏移11026调用
`V8Runtime::dispose`，11040调用第一处 `DisposeGlobal`。崩溃的最内层
是 V8 `GlobalHandles::NodeSpace<Node>::Release`，RVA `0x74255`。
三个自检局部 Global 的析构晚于显式 Isolate 销毁；该代码在 c88a 源码中
已存在。不能把这个故障归因于公共 Object binding 适配。

修复只改变自检所有的三个 Global：先 Reset，再 dispose Isolate；同时
让自检回调的计数器与保存该回调的 Global 同作用域。所有原业务断言保留。
不改生产生命周期协议、identity、GC、Host 或引擎，性能收益不适用。
栈、原 DLL、原失败报告、匹配机器码和修复前源码均保留。修复后仍须完成
原 arena 正确性及全部非计时验证，不能以本定位代替迁移通过。

## 2026-10-30 实施结果

**实测：** b947 release／67fc probes已构建；官方标准编辑器和release导出模板
各原13项动态正确性通过。官方release模板上两库原25场景×40轮、642检查点
及计数/回收断言通过，43业务函数和17份SDK逐字保持，原预算未改。普通TS
脚本槽工程、官方编辑器导入/运行、官方模板导出后的EXE及独立包TS重新编译
后运行均通过。本批未构建或修改引擎、SDK或冻结平台。

**实测：** 新release比c88a增加28KiB。源码等价核对证明原arena/生产调用主体
未改（部署标签除外），只有前述自检寿命修复；新增成本集中在公开ABI适配。
编辑器完整负载原300秒超时仍保留为失败。发布模板使用PCK＋项目MainLoop
适配原测试脚本，未改业务、加入场景节点或放宽超时。

**由实测推导：** 本批覆盖功能可用官方Godot＋GDExtension交付。**未验证：**
本版与GodotJS的性能差距、原长期资格、compact及冻结平台，不继承c88a结果。
交付、失败和证据入口见
[本轮验收结果](../../artifacts/windows-v8-public-gdextension/20261030-02/验收结果.md)。
