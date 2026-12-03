# 公开 ptrcall 在构建时绑定调用目标

2026-11-10，实施前设计。基线为 Windows V8 speed 公开 GDExtension 的 2874。

## 2874 与 a00b 的差异

**实测。** 两批是独立的原合同五对进程。同一 b6c6 Host、V8 13.6.233.17、High 和
0xfff，GodotJS 入口、生成输入与负载相同。2874 的场景周转从 1.972 降到 1.902 ms，
GodotJS 从 1.661 降到 1.570 ms。前者下降 70.42 µs，后者下降 90.83 µs，差额扩大
20.41 µs。1.1872 → 1.2110 的相对差距来自这两个变化。场景的五个对应槽位中，
本方四个绝对耗时下降，相对比值三个下降，槽 3 和 5 上升。

| 生命周期项 | JsBradge 跨批绝对变化 | GodotJS 跨批绝对变化 | a00b 比值 → 2874 比值 |
| --- | ---: | ---: | ---: |
| 创建与释放 | −1.96% | −4.29% | 1.0782 → 1.1044 |
| 首次返回物化 | −2.30% | −2.64% | 1.0590 → 1.0626 |
| identity 命中 | +1.14% | −4.09% | 1.0069 → 1.0619 |
| 显式释放 | −4.99% | −6.87% | 0.9847 → 1.0046 |
| 父节点销毁 | −3.82% | −5.74% | 1.1027 → 1.1252 |

**由实测推导。** 生命周期五项绝对耗时变化的几何平均为本方 −2.41%、对侧 −4.73%。
五项相对比值均上升，族从 1.0454／1.0661 变为 1.0709／1.1154，超过原
1.05／1.10 预算。只把 identity 比值替换成 a00b 的数，保留其余四项，族的点估计
仍是 1.0596。这是预算算术。

**实测。** 同一 GodotJS 的 25 项绝对耗时全部下降，本方有 19 项下降。业务进程
启动时可用物理内存区间为 a00b 的 4.92–7.22 GiB 和 2874 的 5.92–6.59 GiB，
系统 commit 区间为 40.56–43.23 GiB 和 41.05–42.23 GiB。两批机器状态不同。

**未验证。** 缺少同环境的两版交叉样本，以及场景窗口的核心周期、GC 停顿和缺页
记录。GodotJS 提供了批次变化的实证，无法充当 JsBradge 在另一批次的反事实。
1.99 ns 的 identity 绝对变化以及场景 70.42 µs 的下降均无法分账到代码和机器状态。
[原结果与机器码对照](../../artifacts/windows-v8-public-gdextension/20261110-03/identity-and-scene-audit.json)

## 三方实际调用链

| 阶段 | a00b | 2874 | GodotJS |
| --- | --- | --- | --- |
| 创建及发布 | V8 构造回调、arena reservation、公开 ClassDB 创建及 postinitialize、PublicBinding 关联、ObjectID 和实际类型、parent/tree 读取、map 和 Global、newborn journal | 构造阶段省略 parent/tree 读取，以同代已有 journal 保根，活过回合则在安全点观察 | `ClassDB::instantiate`、`bind_godot_object`、ObjectDB 与 Global、实例 binding。非 Ref 默认强根 |
| 挂接及脱离 | required-Object 签名、同代 pair 准入、参数 raw slots、旧 Typed Host client 的普通 raw 槽、公开 ptrcall、原生回调和 journal 完成 | 同 a00b | `_godot_object_method`、接收者验证、实际参数 Variant、`MethodBind::call`。同一 Godot 场景树操作 |
| 场景读父节点 | 零参数 Object 返回签名、receiver 验证、prepared kernel、普通 raw 槽和公开 ptrcall、原完成检查、pointer map、现有 Global | 同 a00b | `MethodBind::call`、Variant Object 返回、ObjectDB 查找、已有 Global |
| 独立 identity 项 | `getChild(0)`，整数和可省略布尔参数走 primitive 签名入口，raw ptrcall 后进入同一 Object 返回链 | 同 a00b | `get_child(0)`，Variant 与 MethodBind，之后同一 ObjectDB 返回链 |
| 普通连接及回调 | 预建 Callable 经普通 `Object.connect` 和 native slots，脱离触发 Godot `tree_exited` | 同 a00b | 预建 Callable，经 MethodBind 连接，由同一原生信号触发 |
| 销毁 | arena 准入和 tombstone，直接公开 `object_destroy`，原生确认撤销 identity，Global、journal 和 record 收尾，支持 PREDELETE 取消 | 同 a00b 的正常显式销毁。通用回收在取消 journal 前处理待定归属 | 环境验证后 `Object::callp` 调用 free，析构回调撤销 ObjectDB、Reset Global |

**实测（两份已链接 PE）。** 普通 raw client、prepared kernel、公共 Object 返回入口和
map 查询命中相同的非重定位字节。两版的公共返回入口都实际调用对应 map 及已有 record
入口。已有 record 入口的完整机器码变化，命中分支入口到 Global 读取、返回后缀逐指令
一致，栈预留均为 0x50，冷分支跳转目标位置变化。重定位和布局仍可影响性能。零参和
带参签名、挂接及脱离各有多个形状相同的 PE 匹配，未从其中任取一个当成唯一方法地址。

**实测（已有非计时）。** 两版各 40 轮场景，每轮 20,736 次 identity 命中，miss 和
reject 都为零。20,480 个新对象各发布并撤销一次原身份。2874 省略 20,480 次构造归属
读取，双方执行段 journal 状态查询和压力扫描均为零。普通 Typed Host 成功计数每轮
64,256，对应 40,960 次挂脱、20,736 次父节点返回和 2,560 次普通连接。计数是触达范围。

## 删除内部 raw 调用的动态 Host 分派

**实测（源码及机器码）。** 公开方案在同一个 Runtime DLL 内编译 client 与 public
provider。方法解析在注册或首次绑定时已经完成类、签名、hash 及 Host 资格核对。
其后普通 raw 调用仍经过函数局部静态 Host 初始化门，读取 Host 指针和 ABI 函数表，
再调用本 DLL 固定的 provider。当前 release 的普通入口为 325 字节，
`call [r10+68h]` 与 `call [r10+70h]` 分别发往普通和 fused ABI 槽。
GodotJS 的 MethodBind 路径没有这层 DLL 内的动态传输选择。

**设计。** Windows V8 speed 公开模式让两个 raw client 入口在链接期直接调用同一
公开 provider 实现。普通入口保留 TLS fused 资格、先 consume、原 target、完成状态和
一次调用结果记账。显式 unfused 继续忽略外层 fused context。provider 继续检查句柄、
static/instance 匹配并执行原 `object_method_bind_ptrcall`，fused 仍走原目标存活及
binding 查询。注册、固定 vararg 和其它 legacy ABI 入口照原合同。删去两个 raw 入口的
动态 Host 选择、局部静态初始化守卫及 ABI 槽间接分派，直接目标与原函数表使用同一实现。

- **通用性。** 分流依据编译期 provider 与传输种类，覆盖 raw 参数和返回签名。类和
  方法计划不增加字段，无 API 名称或业务分支。独立 identity 与场景读父节点均触达这层。
- **线程、ABA 与回收。** 句柄仍来自同一公开 provider 的验证、由原 method state 持有，
  仍在 Runtime 和 binding 会话关闭之后释放。client 的 opaque handle 边界、null 拒绝、
  receiver 准入、调用前后检查、TLS 栈及嵌套 consume 顺序全部沿用。没有新增对象缓存、
  锁、栈上指针逃逸、GC 状态或重入中重新取 record。
- **包体。** 两个共享入口与现有 provider，预计只有局部代码／符号布局变化。每类 thunk、
  plan、record、缓存和数据布局均无新增。以两份实际 DLL 核验字节数。
- **平台。** 仅 Windows V8 可选 speed，官方 Godot。Windows compact 保留函数表路径。
  Android V8、微信和抖音需各自验证，当前冻结。
- **维护。** 同一 provider 实现服务直接调用和 ABI 表。原 resolver、错误和遥测共用。
  核对直接链接与函数表指向同一实现，验证合法／拒绝、unfused 和 fused 重入。
- **Amdahl 上限。** 被删除的动态传输占比为 `f` 时，忽略布局影响的上限为
  `1/(1-f)`。以 2874 实测对侧时间作固定预算算术，达到场景 1.05 需要本方再降
  252.85 µs／逻辑周期（13.30%）。64256 次是整段运行计数，不能给出 `f`，
  本改造没有足以承诺单独过线的时间份额证据。
- **产品价值。** 若竞品补齐同类传输，官方 Godot 插件交付、类型化 SDK、构建诊断、
  生命周期安全和热重载仍是独立能力。性能用原合同验收。

完成实际 PE 路径和行为夹具后，执行原 57 项所有权、官方模板和编辑器各原 13 项
正确性、release 与 probes 各原 25 场景 × 40 轮完整非计时。以原预算和可观察结果
验证业务、回收和收尾。正式 Windows V8 计时针对新 DLL 单次授权。

## 实施和产物

**实测。** 本轮只改三份 Runtime 源码，另外 109 份及 1,273 份构建输入逐哈希一致。
release `b4b2` 和 probes `1765` 均比 2874 同类产物少 512 字节。release 已链接
普通 raw 入口 325 → 165 字节，显式 unfused 入口 173 → 34 字节。两个入口的真实
控制流均直达同一个公开 provider。普通和 fused provider 的非重定位机器码保持一致。
[源码范围](../../artifacts/windows-v8-public-gdextension/20261110-03/source-scope.json)
[链接证明](../../artifacts/windows-v8-public-gdextension/20261110-03/compiled-public-raw-transport.json)
