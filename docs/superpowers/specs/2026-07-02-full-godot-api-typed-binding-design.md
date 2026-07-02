# JsBradge 全量 Godot API 与高性能 typed binding 五阶段设计

## 背景

当前 `codex/full-commercial-framework` 分支已经形成可运行的阶段性基线：Godot 编辑器、Windows、Android、微信小游戏、抖音小游戏均已有 TypeScript 业务链路，篮球样例可作为回归样例，native typed binding、小游戏 typed ABI、V8/QuickJS 后端和部分 GodotJS 同机 benchmark 已有自动门禁。

这仍然不是最终完整商业级框架。当前 generated API 仍由 `commercial-typed-api.exposure.json` 控制，覆盖规模是商业常用集合，不是 GodotJS 式全量 Godot API。很多类的方法、属性、信号为空或不完整，`variantSlowPathMembers` 仍存在，typed binding 与 ptrcall 也没有系统化覆盖全量可静态类型 API。

本设计把长期目标拆成五个阶段执行。五个阶段全部完成并通过证据验收前，不得把项目称为“最终完整商业级”。

## 目标

最终目标是在当前排除 macOS、iOS、JavaScriptCore、Node.js 运行目标的范围内，把 JsBradge 做成可直接启动大型商业 Godot TypeScript 项目的框架：

- 默认像 GodotJS 一样可使用 Godot 公开 API，不要求项目组手工把每个 API 加入 exposure 才能调用。
- 业务 TypeScript 可以创建、持有、调用、释放 Godot class，例如 `new Node3D()`、`new RigidBody3D()`、`new Button()`。
- 全量 API 通用层与高性能 typed fast path 同源生成，TS 类型、native binding、小游戏 typed ABI、coverage 报告和性能报告使用同一份 registry。
- 高频 API 走 typed binding 或 ptrcall/direct call；低频或复杂 API 可以走明确标记的 generic Variant path，但不能伪装成 fast path。
- 微信/抖音小游戏与 native/editor 使用同一套 TypeScript 业务和 API registry，不允许平台侧写游戏业务、不允许双场景或剥离 TS 脚本。
- 性能声明必须来自真实同机 benchmark。没有同机 C#/GodotJS 样本时，只能声明内部门禁结果，不能对外宣称领先。

## 非目标

- 本阶段不纳入 macOS、iOS、JavaScriptCore、Node.js 运行目标验收。
- 不复制 GodotJS 或 Puerts 源码，也不把 GodotJS 作为运行时依赖。
- 不用篮球样例定义 runtime 架构；篮球只保留为回归样例。
- 不通过平台 adapter、C++ gameplay service、GDScript gameplay fallback 或硬编码业务方法绕过引擎脚本链路。
- 不再把 exposure 当作 API 可用性白名单。

## 方案对比

### 方案 A：继续扩大 exposure

做法是继续手工增加 `commercial-typed-api.exposure.json`，把项目用到的类、方法、属性加入生成器。

优点是改动小，能延续当前门禁。缺点是项目组每遇到新 API 都要改框架配置，很多 class 会继续出现空 methods/properties，无法达到 GodotJS 的默认可用体验。这个方案不能作为最终路线。

### 方案 B：完全采用 GodotJS 式通用 Variant 层

做法是遍历 Godot `ClassDB` 或 `extension_api.json`，把公开 class、method、property、signal、enum、constant 全量生成到 TypeScript，调用统一走 `MethodBind::call` 和 Variant 编解码。

优点是易用性接近 GodotJS，API 覆盖完整。缺点是热点调用会承担 Variant 装箱、参数数组、返回值转换和动态分发成本，难以满足 Puerts 式高性能目标。

### 方案 C：全量通用层 + typed/ptrcall 快路径

做法是先建立 GodotJS 式全量通用 API 层，保证所有公开 API 默认可用；再建立 Puerts 式 generated typed fast path 和 ptrcall/direct call 热点层。API registry 同源生成，exposure 改名或迁移为 fast path profile 和裁剪 profile。

这是推荐方案。它同时解决“项目组能不能直接用 Godot API”和“热点调用能不能高性能”两个问题。通用层兜住完整性，typed/ptrcall 层负责性能，小游戏 typed ABI 从同一 registry 同步生成。

## 总体架构

```text
Godot extension_api.json / ClassDB dump
        |
        v
Full API Registry
        |
        +--> TypeScript facade / d.ts / docs
        +--> native generic binding metadata
        +--> native typed binding metadata
        +--> ptrcall/direct-call profile
        +--> mini-game generic ABI manifest
        +--> mini-game typed ABI manifest
        +--> coverage and performance reports
```

运行时调用路径分两层：

```text
默认完整性路径：
TS -> generated full Godot API -> native generic dispatcher -> MethodBind + Variant -> Godot C++

热点性能路径：
TS -> generated typed wrapper -> native object handle -> typed binding / ptrcall -> Godot C++

小游戏路径：
TS -> generated full Godot API -> shared mini-game ABI registry
   -> typed ABI 命中：typed buffer / wasm memory / host JSVM
   -> generic ABI 命中：generic Variant-compatible ABI / host JSVM
```

## 核心组件

### Full API Registry

新增全量 API registry 作为生成源，不再由 exposure 决定 API 是否存在。registry 必须包含：

- class 名、继承、是否抽象、是否 singleton、是否 constructible；
- method 名、参数、默认值、返回类型、是否 const、是否 vararg；
- property 名、getter、setter、类型、usage、只读信息；
- signal 名和参数；
- enum、constant、bitfield；
- 类型可生成等级：typed fast path、ptrcall candidate、generic Variant path、unsupported with reason。

输入优先级为真实 Godot API dump。没有真实 dump 时，fixture 只能用于测试生成器行为，不能作为最终覆盖证据。

### TypeScript Facade

TS 层要像 GodotJS 一样提供自然的 Godot class 使用方式：

```ts
const node = new Node3D();
node.position = new Vector3(1, 2, 3);
node.lookAt(targetPosition, Vector3.UP);
parent.addChild(node);
```

生成器必须输出 `.ts` 和 `.d.ts`，并保证编辑器、Windows、Android、微信、抖音使用同一套业务 API 形态。平台差异只能存在于 runtime backend，不得暴露成两套业务写法。

### Native Generic Binding

generic 层负责完整性。它使用 class id、method id、property id、signal id 映射到 Godot `ClassDB`、`MethodBind`、`Object::get`、`Object::set`、signal connect/emit。参数和返回值走 Variant codec。generic 层是商业能力的一部分，但不是性能外宣路径。

### Typed Binding 与 Ptrcall Profile

typed 层负责性能。生成器根据 API 类型信息自动识别可静态绑定成员：

- builtin 标量：bool、int、float、String、StringName、NodePath；
- 常用 math/value：Vector2、Vector3、Vector4、Color、Quaternion、Basis、Transform2D、Transform3D、Rect2、Plane、AABB；
- Object/RefCounted/Resource/Node handle；
- typed array、packed array、Dictionary、Array、Callable、Signal 按阶段补齐。

ptrcall/direct call profile 只覆盖类型完全确定、签名稳定、收益明确的热点 API。profile 可以由配置控制裁剪范围，但不能决定 API 是否可用。

### Object Model 与 Lifetime

JS 对象必须持有 native handle/private pointer，并由 native object store 管理：

- ObjectDB 失效检测；
- generation 防旧 handle 复用；
- RefCounted 引用保持；
- JS GC finalizer 与显式 `free()` / `queueFree()`；
- native owned 与 JS owned 区分；
- 已释放对象调用必须 fail-closed，返回明确错误。

### 小游戏 Typed ABI

微信/抖音共享同一份 ABI registry。小游戏平台没有内嵌 V8/QuickJS，但不能因此重写游戏业务。小游戏路径必须：

- 从同一 Full API Registry 生成 method/property/signal id；
- typed fast path 使用 typed buffer 或 WASM memory；
- generic path 使用 Variant-compatible ABI；
- 输入、生命周期、信号、错误码语义与 native 一致；
- 构建流程不能互相删除微信/抖音产物；
- 远程资源、缓存、模板版本要有可验证 freshness gate。

## 五阶段计划

### 阶段 1：全量 Godot API 通用层

目标是达到 GodotJS 式默认 API 可用性。项目组不需要修改 exposure 就能调用 Godot 公开 API。

交付物：

- API dump 采集工具和版本锁定；
- Full API Registry schema；
- 全量 TS facade 和 d.ts；
- generic MethodBind/Variant dispatcher；
- class/method/property/signal/enum/constant coverage 报告；
- exposure 到 profile 的迁移文档。

验收证据：

- coverage 报告显示 API 来源是真实 Godot dump；
- 空 methods/properties class 必须有真实 Godot 元数据证明，不能来自生成缺失；
- 随机抽样 Godot class 可在 TS 中 new/call/get/set/connect；
- 微信/抖音/Windows/Android/编辑器使用同一 API 形态。

### 阶段 2：自动 typed fast path

目标是把可静态类型 API 自动生成 typed binding，不再靠人工为每个成员写特调。

交付物：

- typed eligibility analyzer；
- typed binding generator；
- typed return ABI；
- typed property get/set；
- typed signal connect/emit；
- fast/generic/unsupported coverage 报告。

验收证据：

- 生成报告列出每个 API 的路径和原因；
- typed fast path 覆盖率按 class/category 统计；
- 当前商业常用 API 全部进入 typed 或明确 generic；
- 不允许字符串 op 分发和旧 PAPI 回到商业热路径。

### 阶段 3：复杂类型补齐

目标是大型商业项目常用类型不再退化成不可控 `unknown` 或临时 Variant 包装。

交付物：

- Array、Dictionary、PackedArray、TypedArray；
- Callable、Signal、RID；
- RefCounted、Resource、PackedScene 生命周期；
- Transform2D、Transform3D、Basis、Quaternion、Rect2、AABB；
- enum/bitfield 强类型；
- TypeScript 类型推导与 runtime codec 一致性门禁。

验收证据：

- 类型 roundtrip 测试覆盖 native 和小游戏；
- d.ts 能表达常用复杂类型；
- generic path 仍可用，但类型缺失必须出现在 coverage 报告；
- 商业样例至少覆盖资源加载、UI、信号、物理、动画、音频。

### 阶段 4：ptrcall/direct call 高性能路径

目标是热点调用达到 GodotJS 同机同场景同量级，核心 bridge case 不慢于 GodotJS；与 C# 的差距必须可量化。

交付物：

- ptrcall candidate analyzer；
- generated ptrcall/direct call thunk；
- native object/value external storage；
- 无动态分配 call frame；
- benchmark runner：JsBradge、GodotJS、C#；
- 性能预算门禁。

验收证据：

- object create/free、method call、property get/set、Vector3 write、signal callback 等核心 case 有真实同机数据；
- benchmark 记录设备、Godot 版本、runtime backend、commit；
- 没有同机样本时报告明确 `externalPerformanceClaimAllowed=false`；
- 性能结论只覆盖已测 case，不泛化到未测 API。

### 阶段 5：小游戏 typed ABI 全量同步

目标是微信/抖音与 native/editor 共用全量 registry，typed ABI 和 generic ABI 都可由同一源生成。

交付物：

- mini-game full API registry；
- typed ABI manifest；
- generic ABI manifest；
- WASM memory typed buffer；
- batch dispatch；
- host JSVM 生命周期、输入、信号、错误码一致性；
- 微信/抖音 package freshness gate。

验收证据：

- native/editor 与小游戏 method/property/signal id 一致；
- 同一 TS 业务无需改代码即可构建微信和抖音；
- 篮球、UI/资源、信号/动画/音频样例四端一致；
- 微信/抖音平台 adapter 不含游戏业务 hardcode；
- 重新构建不会加载旧远程资源或旧模板。

## 错误处理

所有 runtime error 必须结构化：

- `JSB_CLASS_NOT_FOUND`
- `JSB_METHOD_NOT_FOUND`
- `JSB_PROPERTY_NOT_FOUND`
- `JSB_TYPE_MISMATCH`
- `JSB_OBJECT_DISPOSED`
- `JSB_THREAD_VIOLATION`
- `JSB_PLATFORM_UNSUPPORTED`
- `JSB_ABI_VERSION_MISMATCH`
- `JSB_REMOTE_ASSET_STALE`

错误必须包含 class、member、path、backend、runtime kind、api registry version、commit 或 package version。不能只输出平台原始异常。

## 测试与验收

每个阶段都必须有三类证据：

- 生成证据：registry、coverage、manifest、d.ts、C++/JS generated 文件一致；
- 自动门禁：Node 测试、native build gate、package freshness gate、性能预算；
- 人工验收：编辑器、Windows、Android、微信、抖音。

最终验收前必须生成一份总审计报告，逐项回答：

- 是否默认可用 Godot 公开 API；
- 哪些 API 走 typed fast path；
- 哪些 API 走 ptrcall/direct call；
- 哪些 API 仍是 generic Variant path；
- 哪些 API unsupported，原因是什么；
- 与 GodotJS 的易用性差异；
- 与 GodotJS/C# 的同机性能差异；
- 微信/抖音与 native/editor 的 registry 是否一致；
- 是否存在平台业务 hardcode、GDScript gameplay fallback、C++ gameplay service。

## 文档与迁移

旧 `commercial-typed-api.exposure.json` 需要迁移为 profile：

- `fastPathProfile`：选择哪些 API 优先生成 typed/ptrcall；
- `packageTrimProfile`：发布包裁剪；
- `diagnosticProfile`：调试、日志、覆盖报告；
- `platformProfile`：平台支持边界。

迁移完成后，文档中不得再把 exposure 描述为“项目组新增 API 的必经步骤”。项目组新增 Godot API 使用需求时，默认流程应是升级 Godot API dump 或开启已有 API 的 fast path profile。

## 完成判定

五个阶段全部完成并且以下证据同时成立，才允许声明“最终完整商业级”：

- 全量 API 通用层闭合；
- typed fast path 自动生成闭合；
- 复杂类型闭合；
- ptrcall/direct call 性能路径闭合；
- 小游戏 typed/generic ABI 全量同步闭合；
- 编辑器、Windows、Android、微信、抖音通过人工验收；
- 同机 GodotJS/C# 性能报告允许外部声明；
- 总审计报告没有未闭合 blocker。

在此之前，任何通过测试或样例运行成功都只能称为阶段性进展。
