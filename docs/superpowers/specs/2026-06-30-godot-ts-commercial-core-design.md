# Godot TS Commercial Core 设计规格

## 背景

当前 JsBradge 已经证明微信、抖音、Windows、Android 可以运行同一个篮球样例，但这不等价于“可以直接用于新商业项目”。现有代码仍存在通用 runtime 被样例业务污染、平台打包器围绕篮球 profile、typed API 覆盖面不足、Godot 对象不能在 TypeScript 中自然构造和管理生命周期等问题。

本规格重置后续目标：不再把“篮球样例四端可运行”当成最终目标，而是把 JsBradge 做成可用于新 Godot 项目的 TypeScript 商业开发框架。

## 研究依据

### GodotJS 的关键实现

本次重新检查了 `godotjs/GodotJS` 源码和 README。核心结论：

- `GodotJSScriptLanguage` 接入 Godot `ScriptLanguage`，让 JS/TS 脚本成为 Godot 脚本资源。
- `ObjectReflectBindingUtil::reflect_bind` 遍历 Godot `ClassDB::ClassInfo`，把 Godot 类暴露成 JS class。
- GodotJS 为 class 生成 method、property、signal、constant、enum，并建立 JS 原型继承链。
- JS 对象 internal fields 保存 native pointer 和 class type。
- `ObjectDB` 维护 native pointer 与 JS object 的绑定，处理 Godot 对象失效、JS GC、RefCounted、非 RefCounted 对象。
- JS 侧 `free()` 调用 Godot 对象释放逻辑，且 GC finalizer 对 JS-owned/non-JS-owned native object 采取不同策略。
- 结构体值类型有独立构造路径，例如 `Vector3` 不是业务特调，而是绑定系统的一部分。

对应参考：

- `.generated/research/GodotJS/bridge/jsb_object_bindings.cpp`
- `.generated/research/GodotJS/bridge/jsb_environment.cpp`
- `.generated/research/GodotJS/bridge/jsb_object_handle.h`
- `.generated/research/GodotJS/bridge/jsb_reflect_binding_util.h`
- `.generated/research/GodotJS/weaver/jsb_script.cpp`

### Puerts 的关键实现

本次重新检查了本仓库内 `puerts/puerts` 文档。核心结论：

- Puerts 开发期可以走动态能力，但发布期强调 StaticWrapper。
- StaticWrapper 的目的不是手写单个 API，而是提前生成项目需要的类型和成员绑定，避免反射查找与 Invoke。
- Binding 列表由项目配置决定，可以根据项目真实依赖生成。
- Filter 控制哪些成员允许被 JS 访问，防止发布包暴露不该开放的接口。
- 生成绑定同时生成 TypeScript d.ts，保证业务侧有类型提示和编译检查。
- BlittableCopy 用共享内存/值类型优化降低结构体传递 GC 成本。

对应参考：

- `puerts/puerts/doc/unity/zhcn/wrapper/wrapper.md`
- `puerts/puerts/doc/unity/zhcn/wrapper/filter.md`
- `puerts/puerts/doc/unity/zhcn/wrapper/blittablecopy.md`

## 当前真实状态

### 可以保留的基础

- Godot WebGL direct 路线已经在微信、抖音跑通，后续不能退回小游戏侧业务重绘。
- 编辑器、Windows、Android 嵌入 JS runtime 的基础链路存在。
- QuickJS-ng、V8、JSC 后端选择和 no-fallback 思路是正确方向。
- `ScriptLanguage`、`.ts` 资源挂载、Inspector exports、生命周期 dispatch、source map/debugger 基础可以继续演进。
- typed binding、typed call frame、typed return、小游戏 typed ABI 的基础方向正确。
- 篮球样例可以继续作为验收样例，但不能进入通用 runtime、平台 adapter 或商业框架核心。

### 不能再作为完成口径的内容

- 不能因为篮球样例四端可运行，就声明框架可用于新商业项目。
- 不能因为某些 typed binding smoke 通过，就声明通用 Godot API 已经可用。
- 不能因为平台包能启动，就声明微信/抖音商业 SDK 已经完整。
- 不能用 fixture、单样例 benchmark 或部分样本替代 GodotJS/Puerts 级别的对象模型和绑定体系。

## 最终框架目标

JsBradge Commercial Core 的目标是：

> TypeScript 业务代码可以像使用 Godot 原生脚本一样创建、持有、调用、释放 Godot 对象；同一套 TS 业务代码可以运行在 Godot 编辑器、Windows、Android、微信、抖音；平台侧只替换 JS runtime 和 dispatch backend，不复制业务逻辑。

最低可用形态必须支持：

```ts
import { Node3D, RigidBody3D, Vector3, ResourceLoader, PackedScene } from "jsbradge/godot";

const root = getTree().currentScene;

const parent = new Node3D();
parent.name = "RuntimeRoot";
root.addChild(parent);

const ball = new RigidBody3D();
ball.position = new Vector3(0, 1, 0);
ball.applyCentralImpulse(new Vector3(0, 8, -18));
parent.addChild(ball);

const scene = ResourceLoader.load("res://actors/enemy.tscn") as PackedScene;
const enemy = scene.instantiate() as Node3D;
parent.addChild(enemy);

ball.free();
```

如果这类代码不能作为普通业务写法成立，就不能宣称达到本规格目标。

## 架构设计

### 1. Godot 原生对象模型

新增统一对象模型，替代“样例服务 + 少量 typed 方法”的开发方式。

核心能力：

- JS/TS 侧 class 对应 Godot native class。
- `new Node3D()` 创建 Godot C++ `Node3D` 实例。
- JS wrapper 保存 native object handle 和 typed class id。
- native object store 记录 handle、class id、generation、ownership、RefCounted 状态。
- Godot 对象被释放后，旧 JS wrapper 调用必须抛出结构化错误，不能访问野指针。
- `free()`、`queueFree()`、GC finalizer 的行为必须按 ownership 区分。

对象所有权规则：

| 对象来源 | JS 是否拥有释放权 | GC 行为 | 显式 `free()` |
| --- | --- | --- | --- |
| `new Node3D()` 创建的非 RefCounted 对象 | 是，直到加入 scene tree 后仍允许显式释放 | GC 只释放未被 scene tree 接管且仍 JS-owned 的对象 | 调用 Godot free/queue_free，并失效 wrapper |
| Godot 场景中已有对象 | 否 | GC 只解除 JS wrapper，不删除 Godot 对象 | 默认禁止直接 free，除非 API 明确请求 |
| RefCounted/Resource | 按 Godot 引用计数 | JS wrapper 保持引用，GC 时 unref | `free()` 不作为默认业务 API，使用引用释放 |
| PackedScene.instantiate 返回对象 | JS 初始拥有，加入 tree 后由 Godot 生命周期接管 | 视接管状态决定 | 允许显式释放 |

### 2. 绑定生成体系

绑定不能再靠手工列几个篮球方法。必须由 Godot API 元数据驱动生成。

输入来源：

- Godot `extension_api.json`
- 必要时补充运行时 `ClassDB` 扫描报告
- 项目级 exposure 配置

输出产物：

- TypeScript class facade
- TypeScript d.ts
- C++ class id / method id / property id / signal id
- C++ typed fast path wrapper
- fallback Variant slow path wrapper
- 小游戏 typed ABI manifest
- 覆盖率与未支持原因报告

生成策略：

- 默认生成商业常用 API 集，不追求第一阶段全量 100%。
- 支持项目配置追加 class/member。
- 支持 Filter 排除 editor-only、不稳定、不可导出的接口。
- 发布门禁必须证明业务实际用到的 Godot API 都有绑定或明确 slow path。

### 3. 调用路径

调用路径分两层：通用对象模型和高性能 typed fast path。

默认业务调用：

```text
TS facade -> JS native wrapper -> native object store -> generated typed binding -> Godot MethodBind/ptrcall
```

允许的慢路径：

```text
TS facade -> JS native wrapper -> Variant slow path -> Godot MethodBind
```

慢路径只允许用于低频、不支持 typed ABI 的接口，并且必须在报告中统计。不能把 slow path 伪装成高性能路径。

禁止路径：

- TS 业务直接拼字符串 op。
- 平台 adapter 写业务快捷方法。
- C++ runtime 内置具体游戏业务。
- GDScript 作为商业发布主路径。
- 静默 fallback 到 PAPI 或旧 dispatcher。

### 4. TypeScript 开发体验

业务开发者需要看到的是 Godot API，不是桥接内部细节。

目标体验：

- TS 能 import Godot class。
- 编辑器内 `.ts` 脚本可以挂载到 Godot 节点。
- Inspector exports 继续支持。
- VSCode/Chrome 调试继续支持。
- 类型声明来自生成器，不手写维护。
- 错误信息指向 class、method、property、signal 和当前 backend。

示例结构：

```text
game/
  src/
    scripts/
      PlayerController.ts
      EnemySpawner.ts
    scenes/
      Main.tscn
  jsbradge.project.json
```

项目 manifest 示例：

```json
{
  "name": "my-commercial-game",
  "mainScene": "res://scenes/Main.tscn",
  "tsEntry": "src/scripts/main.ts",
  "godotApiExposure": "config/godot-api.exposure.json",
  "targets": {
    "editor": { "runtime": "quickjs" },
    "windows": { "runtime": "v8" },
    "android": { "runtime": "v8" },
    "wechat": { "runtime": "host-jsvm" },
    "douyin": { "runtime": "host-jsvm" }
  }
}
```

### 5. 小游戏平台同构运行

微信、抖音不能有第二套游戏业务。

小游戏平台只允许做：

- JSVM 入口适配。
- Godot WebGL direct 初始化。
- 资源装载。
- 输入和生命周期转发。
- 日志诊断。
- typed ABI 到 Godot WebAssembly 的分发。

同一份 TS bundle 必须能运行在：

- Godot 编辑器：内嵌 JS runtime。
- Windows/Android：内嵌 JS runtime。
- 微信/抖音：宿主 JSVM。

小游戏 typed ABI 必须从同一份 Godot API exposure 生成，不能手写平台专用篮球 method id。

### 6. 性能策略

性能路线采用 GodotJS + Puerts 的组合：

- GodotJS 对象模型：JS class 绑定 Godot native class，JS wrapper 持有 native pointer/handle。
- Puerts StaticWrapper 思路：发布期按项目 exposure 生成高性能 typed wrapper 和 d.ts。
- 常用值类型走 typed ABI，减少 Variant 装箱和 JS 对象拆装。
- 高频 API 使用 MethodBind/ptrcall 或直接 C++ typed call。
- 低频 API 使用显式 slow path，并在报告中计数。
- benchmark 必须以真实同机样本作为外部性能声明依据。

性能验收不接受单点特调。`method_call_empty`、`property_get_set`、`vector3_set_position` 只作为通用路径探针；修复必须降低整类调用成本。

## 与现有代码的边界

### 必须迁出的内容

- `JsBradgeBasketballRuntimeService` 及其业务职责。
- runtime 内部篮球 method id。
- 微信/抖音 adapter 中的 `basketball_manager` 固定映射。
- 打包器中强制篮球 profile 的默认商业路径。
- 文档中对当前范围作出过早完成结论的表述。
- PAPI 在商业主路径、默认样例和性能报告中的主路径地位。

### 可以保留但降级的内容

- 篮球样例：保留为 sample 和验收项目。
- PAPI：如果保留，只能作为 legacy/debug 兼容层，默认关闭，不参与商业性能声明。
- 旧 GDScript headless 测试：只用于编辑器工具或历史语义对照，不作为发布主路径。

## 验收定义

在不考虑 iOS/macOS 的当前范围内，只有全部满足以下条件，才能进入“新项目可用”验收：

1. TS 可以 `new` 至少覆盖商业常用集的 Godot class。
2. TS 可以调用生成的 method/property/signal，不写底层 op 字符串。
3. JS wrapper 持有 native handle，生命周期有自动门禁覆盖。
4. Godot 对象失效后 JS 调用有结构化错误，不崩溃、不野指针。
5. 篮球样例完全通过通用 Godot API 实现业务，不依赖篮球 C++ 服务。
6. 微信/抖音/Windows/Android/编辑器使用同一份 TS bundle。
7. 平台 adapter 不包含具体游戏名、篮球对象名、篮球 method id。
8. GodotJS 直接 benchmark 至少在通用对象创建/释放、方法调用、属性读写、Vector3 写入、信号/回调上语义可比。
9. 如果某些 case 慢于 GodotJS，报告必须写明原因和优化计划，不允许声明性能已超过。
10. 文档和最终报告不能出现与证据不一致的“完整商业级闭合”表述。

## 阶段拆分

### 阶段 A：状态重置和反向门禁

目标：停止错误闭合表述，防止继续往通用 runtime 写游戏业务。

交付：

- 重写最终目标和最终审计报告。
- 增加 no-gameplay-in-runtime 门禁。
- 增加 no-platform-gameplay-hardcode 门禁。
- 将 PAPI 标为 legacy/debug，不允许作为商业主路径。

### 阶段 B：Godot native object model

目标：TS 侧可以创建、持有、释放 Godot native object。

交付：

- native object store。
- JS wrapper internal handle。
- `new Node3D()`、`new RigidBody3D()`、`free()`、`queueFree()`。
- RefCounted/Resource ownership 规则。
- ObjectDB 失效保护和 GC/finalizer 回归测试。

### 阶段 C：生成式 Godot API 绑定

目标：按 Godot API 元数据生成 class/method/property/signal/d.ts。

交付：

- exposure 配置。
- generator 输出 TS facade、C++ ids、typed bindings、小游戏 ABI manifest。
- 商业常用 API 覆盖集。
- Filter 和 coverage report。

### 阶段 D：样例业务迁移

目标：篮球样例从“内建 C++ 服务”迁回“普通 TS 游戏项目”。

交付：

- 篮球创建、发球、计分、材质、相机/灯光恢复全部由 TS 通过通用 API 完成。
- 删除篮球 C++ 服务和平台 hardcode。
- 四端重新构建验收。

### 阶段 E：小游戏平台同构 API

目标：小游戏 host 复用同一 API exposure 和同一 TS bundle。

交付：

- 微信/抖音 package manifest 驱动。
- typed ABI 从 exposure 生成。
- host adapter 无游戏业务 token。
- 微信/抖音 runtime evidence 证明同一 TS bundle 和同一对象模型。

### 阶段 F：性能闭环

目标：与 GodotJS 形成可比 benchmark，并让慢点归因到通用路径。

交付：

- object create/free 语义对齐。
- signal/callback 语义对齐。
- method/property/vector3 三类探针重新采样。
- 报告只在真实同机样本闭合后允许性能声明。

## 非目标

- 不在本阶段实现 iOS/macOS/JSC 目标设备闭合。
- 不把 GodotJS 源码直接复制进项目。
- 不为了单个篮球样例写 C++ 特判。
- 不在小游戏侧重写 Godot 游戏业务。
- 不承诺第一阶段全量覆盖 Godot 所有 API；但必须支持项目 exposure 按需扩展。

## 风险和约束

- Godot 对象生命周期复杂，必须优先实现失效保护，否则会出现崩溃和难定位问题。
- Godot API 全量生成会很大，必须支持 exposure/filter，否则包体和编译时间不可控。
- 小游戏平台不能使用原生 V8/QuickJS，必须让 host JSVM 和 native runtime 共享同一 TypeScript API 表面。
- 旧 PAPI 和篮球服务如果继续留在默认路径，会持续污染验收结果。
- 任何“当前已经完整商业级”的文档都必须被新证据替换，否则会误导新项目决策。

## 决策

后续按“Godot native object model + Puerts-style generated wrapper”的路线执行。当前分支和旧验收报告只能作为历史基线，不再作为新项目可用结论。

实施前必须先写实现计划，并按阶段 A 到 F 依次推进。每个阶段完成后必须有自动门禁和人工验收边界；没有证据时只能报告缺口，不能报告完成。
