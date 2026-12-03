# 在公开类解析时选择构造方式

2026-11-10，实施前设计。Windows V8 speed，基线 b4b2。

## 0.169 ms 的证据边界

**实测。** b4b2 与 2874 使用同一 b6c6、双方 V8 13.6.233.17、五对进程和相同业务输入。
本方场景由 1.902 降到 1.839 ms／逻辑周期，少 62.45 µs。原样的 GodotJS 同期由
1.570 升到 1.670 ms，增加 100.00 µs。差额 0.331 → 0.169 ms，由这两个实测变化
共同产生。b4b2 批内五对的场景差额分别为 +207.95、+251.06、+170.02、−49.09、
+243.12 µs。本方四个同序槽位绝对耗时下降，批内仅一对快于 GodotJS。

**实测。** GodotJS 的 25 项绝对耗时均上升，生成输入、业务结果及执行文件相同。
可用物理内存范围 5.92–6.59 → 7.32–9.13 GiB，commit 41.05–42.23 →
43.62–45.83 GiB，亲和性和优先级相同。两版各 40 个非计时场景窗口逐轮完全对齐
20,480 次构造、销毁确认和 newborn journal 取消，20,736 次 identity 命中、
64,256 次 typed 调用、零 miss／reject、零场景执行段归属读取及压力扫描。最后一项
指 arena 对账，provider 的构造归属省略由独立计数确认。

**由实测推导。** b4b2 的已确认代码收益是从每次 raw typed 传输中删除本 DLL 的 Host
静态门和函数表分派。两个批次能确认本方绝对耗时下降、相对差距缩小及竞品变化，
还不能把 62.45 µs 按指令、布局、调度或 GC 分账。0.169 ms 是整场景的差值，
没有单阶段排他计时。创建与释放和父节点销毁的本方绝对耗时同期上升，不能用它们
与场景相减来估算构造时间。[逐槽位、原计数及已链接 PE](../../artifacts/windows-v8-public-gdextension/20261110-04/constructor-chain-audit.json)

## 三方实际链路

| 阶段 | 2874 | b4b2 | GodotJS |
| --- | --- | --- | --- |
| 构造 | 生成 facade／native ctor、arena 预留、公开 Object provider 再查 session 和 editor hint、ClassDB 直接构造／完整 postinitialize、实际 Ref 分类、PublicBinding 关联和 ObjectID、pointer map／Global、newborn journal | 同 2874 | FunctionTemplate／new.target、`ClassDB::instantiate`、`bind_godot_object`、ObjectDB／Global、native instance binding；非 Ref 一般保持强根 |
| 挂接和脱离 | 双 token canonical 准入、参数 raw slots、旧动态 Typed Host 槽、公开 ptrcall、Godot 场景树及 journal 完成 | 公开 provider 直接链接，原准入和完成保留 | ObjectDB receiver／参数检查、实际参数 Variant、`MethodBind::call`，执行同样 Godot 场景树操作 |
| 读父节点 | 零参原生返回签名、receiver 校验、raw 传输、完成、pointer map／Global | 同一返回链，raw 传输移除动态 Host 分派 | `MethodBind::call` 的 Variant Object、ObjectDB 复用 Global |
| 信号 | 预建 Callable，经普通 `Object.connect`，脱离发出 `tree_exited` | 普通 raw 传输变化，业务相同 | 预建 Callable 经普通 MethodBind，脱离发出相同信号 |
| 销毁 | 旧 token tombstone，已准入 Node 直接公开 `object_destroy`，同步回调撤 identity，Global／journal／record 回收及 PREDELETE 取消恢复 | 同 2874 | ObjectDB 验证后 `Object::callp(free)`，native binding 回调移除 ObjectDB 和 Reset Global |

GodotJS 源文件与共同 Host 消费的七份源逐字核对。该链不读 Engine editor hint
来选择构造返回路径。当前公开 provider 的 PublicBinding 分配和共享 library
token 仍负责多 Runtime／godot-cpp 与原生回调共存。构造、挂脱、销毁、identity
和孤儿回收均有独立职责。普通连接没有进入受管 typed Signal 缓存。

## 将宿主构造选择移到类解析

**实测（两版实际 PE）。** 现有 `jsbradge_public_construct_attached_for_journal`
经会话、线程和 OPEN 准入后调用 739 字节的独立 `construct`。后者重读同一
session magic、线程、OPEN，然后调用 SDK 的 `Engine::get_singleton` 和
`Engine::is_editor_hint`。SDK singleton 已缓存，正常热路不重复创建包装。
editor hint 仍经缓存 MethodBind 的公开 ptrcall。直接构造与编辑器 Variant 回退
共用同一个函数，非 Ref 直接构造也执行 0x60 栈预留及栈保护序言。两版该入口及
实际 attach、binding state 的非重定位机器码一致。不能把栈容量说成逐字清零。

**设计。** 仅 Windows V8 speed，复用 `EngineObjectClassHandle` 保存一个已选择的
构造函数指针。ClassDB 的类型存在和可构造性检查继续执行。原函数可用时，第一次
类解析经公开 `OS.has_feature` 识别已知 4.6.2 模板。正向 `template` 和反向
`editor` 同时满足才绑定已有的原生构造及 `init_ref`。否则绑定原逐次 editor hint
判断。公开原生函数缺失则绑定已有 Variant 构造。宿主判定在类注册阶段调用一次，
不创建 SDK OS wrapper，也不进每次构造的工作栈。

独立 `construct` 接口保留自己的准入。构造加关联已经完成同一会话准入，在第一个
可能重入的操作之前直接调用类句柄中的构造函数。它不再借独立接口重做同一组校验。
原生构造返回之后，按原 `attach_with_state` 重新检查 session、owner、OPEN、记录
及原生绑定。editor hint 和 Variant 构造位于独立函数中，原生模板入口没有这两段
工作或 Variant 临时对象。

- **为何能通用。** 选择依据为已公开绑定的 class handle、公开函数可用性和宿主能力。
  所有可构造的类都走同一入口。实际对象继续用原 `is_refcounted`、`is_node`、
  ObjectID 及归属逻辑。没有按方法名、类名或场景特判。
- **编辑器与失败证明。** 固定 4.6.2 `OS::has_feature` 对 tools 构建无条件认
  `editor`，对 non-tools 构建无条件认 `template`。对应 `Engine::is_editor_hint`
  在 non-tools 下恒为 false。自定义 `template` 标签无法让 tools 构建绕过
  `editor` 检查，自定义 `editor` 只会使选择保守。不同版本、OS singleton、
  MethodBind 或查询不明确时按原路径。godot-cpp 原动态 editor hint 保留，
  包括同一编辑器二进制作为普通游戏运行时的选择。
- **线程、ABA、回收。** 类解析仍限主线程。函数地址随原 class handle 发布，
  在 session 清空前存活，无引擎指针缓存或新 identity 表。构造前的 OPEN 和
  owner 是同一无重入区间，构造后保留动态重验。原引擎 postinitialize、
  Ref 初始引用、已存在关联、失败 abort、generation、PREDELETE、journal、
  GC 和回收沿用原协议。
- **性能。** 删除每次模板构造的宿主模式查询及 Variant 兼容入口的公共栈责任，
  一并消除构造加关联对独立构造接口的重复准入。类句柄有一次间接调用，替代
  原独立接口调用。实测包含的阶段与代码尺寸用 PE 和非计时验证，耗时份额待测。
- **包体。** 一份共享原生构造和兼容回退，既有类句柄增加一枚函数指针。
  不增加对象 record、binding 或生成类副本。实测 DLL 字节数和 handle 大小。
- **平台。** Windows V8 speed 在官方模板与编辑器验证，compact 继续 Variant
  构造。Android V8、微信与抖音需要独立的公开宿主能力证明，当前冻结。
- **维护。** 一个共享的构造选择，不需要逐 API 适配。未来升级 Godot 时先复查
  OS tag／editor hint 语义，未知版本仍用原兼容行为。
- **Amdahl。** 设删掉的排他占比为 `f`，新增分派摊销为 `h`，总加速上限为
  `1/(1-f+h)`。固定本批对侧，达到场景点预算 1.05 需再降 85.40 µs／逻辑周期
  （4.64%）。没有当前排他计时，不能从 20,480 次构造推定该改动足以过线。
- **产品价值。** 若对照补齐相同能力，官方 Godot 插件部署、类型化 SDK、诊断、
  构建与热重载，以及 Node 自动回收仍有独立价值。

实施先验证模板／编辑器／旧版本／公开函数缺失的构造选择与引用回退，再执行原
57 项所有权、官方模板和编辑器各 13 项原正确性，以及两库各原 25×40 完整非计时。
构造选择使用实际 provider 探针和发布 DLL 链接证据。新 DLL 的正式测试单次授权。
