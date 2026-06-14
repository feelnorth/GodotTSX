# Native Runtime Puerts-style 架构整理设计

## 背景

当前 JsBradge 已经完成 Godot 编辑器、微信、抖音、Windows、Android 当前商业化基线验收；Windows V8 target evidence 已单独闭合，但 Android V8 target evidence 当前未闭合，不能声明 Windows/Android V8 聚合证据或完整最终商业级闭合。现有 native 实现能够跑通商业基线，但目录和构建结构仍是验证期形态：

```text
native/jsbradge_runtime/
  SConstruct
  src/
    jsbradge_runtime.cpp
    quickjs_runtime.cpp
    v8_runtime.cpp
    javascriptcore_runtime.cpp
    jsbradge_script_language.cpp
    jsbradge_script_instance.cpp
    ...
  third_party/quickjs-ng/
```

这种结构的问题不是“不能运行”，而是长期维护边界不清：Godot GDExtension 绑定、脚本语言集成、通用 bridge/runtime contract、QuickJS/V8/JSC 后端、构建配置都在同一个 `src` 目录内增长。`jsbradge_runtime.cpp`、`quickjs_runtime.cpp`、`v8_runtime.cpp` 等文件已经偏大，后续继续扩展会增加回归风险。

Puerts 的 native 参考结构更接近商业工程形态：

```text
puerts/unity/native/
  puerts/
  papi-v8/
  papi-quickjs/
  papi-nodejs/
  papi-lua/
  papi-python/
  cmake/
  EASTL/
  wsppaddon/
```

它把公共 API/桥接层和不同 JS 后端拆开。JsBradge 后续也应向这个方向演进，但必须保持现有验收结果不回退。

## 目标

1. 将 native 代码整理为接近 Puerts 的分层结构，明确 Godot 绑定层、公共 core 层、JS 后端层、第三方依赖层、构建层。
2. 第一阶段只做结构拆分和构建脚本适配，不改变现有运行语义。
3. 保持当前商业基线不回退：Godot 编辑器、微信、抖音、Windows、Android 与 Windows V8 evidence 继续通过；Android V8 evidence 仍按最终 blocker 跟踪。
4. 为后续 iOS/macOS/JSC target evidence 闭合提供清晰边界，避免继续把 Apple/JSC 逻辑堆入单一大文件。
5. 让新 backend 或平台接入时只需要进入明确目录和 contract，不需要阅读整个 `src`。

## 非目标

1. 本阶段不重新实现 QuickJS、V8、JavaScriptCore 后端。
2. 本阶段不改变 TS 业务 API、小游戏 adapter、PAPI 协议、篮球验收场景行为。
3. 本阶段不声明 iOS/macOS 完整闭合。
4. 本阶段不把 GodotJS 直接替换为本项目运行时，也不引入新的脚本语言模型。
5. 本阶段不重写为 CMake-only；可以预留 CMake 目录，但现有 SCons/Godot 构建必须继续可用。

## 目标目录结构

建议目标结构：

```text
native/
  jsbradge/
    include/
      jsbradge/
        native_js_runtime_backend.h
        native_js_bridge_dispatcher.h
        runtime_descriptor.h
    core/
      jsbradge_runtime.cpp
      jsbradge_runtime.h
      unsupported_native_runtime_backend.cpp
      unsupported_native_runtime_backend.h
    godot/
      register_types.cpp
      register_types.h
      jsbradge_script.cpp
      jsbradge_script.h
      jsbradge_script_instance.cpp
      jsbradge_script_instance.h
      jsbradge_script_language.cpp
      jsbradge_script_language.h
      jsbradge_script_metadata.cpp
      jsbradge_script_metadata.h
      jsbradge_script_resource_loader.cpp
      jsbradge_script_resource_loader.h
      jsbradge_script_resource_saver.cpp
      jsbradge_script_resource_saver.h
    backends/
      quickjs/
        quickjs_runtime.cpp
        quickjs_runtime.h
      v8/
        v8_runtime.cpp
        v8_runtime.h
      javascriptcore/
        javascriptcore_runtime.cpp
        javascriptcore_runtime.h
    third_party/
      quickjs-ng/
    build/
      scons/
        runtime_sources.py
        v8_backend.py
        output_paths.py
      cmake/
        README.md
```

短期为了降低风险，可以保留 `native/jsbradge_runtime/SConstruct` 作为兼容入口，但它应只负责加载 `native/jsbradge/build/scons/*.py` 中的源文件清单、依赖配置和输出路径。

## 分层职责

### include

放对内稳定的 C++ contract，不放 Godot 具体类型之外的业务实现。核心内容：

- `NativeJsRuntimeBackend`
- `NativeJsBridgeDispatcher`
- runtime descriptor / capability / diagnostics 的轻量结构

后续新增 backend 必须通过这些 contract 接入。

### core

负责运行时聚合、backend registry、启动诊断、bundle 安装、bridge dispatch、公共错误结构。它可以依赖 Godot 基础类型，但不应包含具体 QuickJS/V8/JSC API 调用。

### godot

负责 Godot GDExtension 绑定：

- `register_types`
- `ScriptLanguage`
- `ScriptInstance`
- `.ts/.js` 资源加载和保存
- Inspector/脚本槽位相关资源

该层可以调用 core，但不直接操作具体 JS 引擎。

### backends

每个 JS 引擎独立目录：

- `backends/quickjs` 只包含 QuickJS-ng 适配。
- `backends/v8` 只包含 V8/wee8 适配和 inspector/debug hook。
- `backends/javascriptcore` 只包含 JavaScriptCore 适配。
- backend 之间不得互相 include。

### third_party

第三方源码和二进制依赖只放在该层或外部 cache：

- QuickJS-ng 源码继续随仓库提交。
- Puerts backend-v8 继续作为临时第三方 SDK cache，不声明为 JsBradge 自有 V8 SDK。
- 后续自建 V8 SDK 时另开明确目录和 provenance 文档。

### build

构建脚本拆出可测试模块：

- `runtime_sources.py`：按平台和 runtime variant 返回源文件清单。
- `v8_backend.py`：解析 `JSBRADGE_V8_BACKEND_ROOT`、include、lib、libs。
- `output_paths.py`：统一 Windows/Android/iOS/macOS 输出路径。

`SConstruct` 不再使用全局 `Glob("src/*.cpp")`，必须显式引用源文件清单。

## 迁移策略

### 阶段 A：构建清单显式化

保留文件位置不变，先把 `SConstruct` 从 `Glob("src/*.cpp")` 改成显式 source list，并增加测试锁定：

- core/godot/backend 源文件分类清单。
- QuickJS third_party 源文件清单。
- runtime variant 输出路径清单。
- Windows/Android/V8/JSC 平台条件不变。

验收目标：行为不变，但构建脚本已经不依赖“大目录自动扫文件”。

### 阶段 B：移动 backend 文件

先移动低耦合 backend 文件：

- `quickjs_runtime.*` -> `backends/quickjs/`
- `v8_runtime.*` -> `backends/v8/`
- `javascriptcore_runtime.*` -> `backends/javascriptcore/`
- `unsupported_native_runtime_backend.*` -> `core/`

同步更新 include path、SCons source list、回归测试中的路径断言。

验收目标：Windows/Android QuickJS 默认包与 Windows V8 evidence 继续通过；Android V8 evidence 仍按最终 blocker 跟踪。

### 阶段 C：移动 Godot 绑定层

移动 Godot ScriptLanguage/Resource/注册相关文件到 `godot/`：

- `register_types.*`
- `jsbradge_script*`
- `jsbradge_script_language*`
- `jsbradge_script_metadata*`
- `jsbradge_script_resource_loader/saver*`

验收目标：Godot 编辑器 TS 脚本槽位、Inspector exports、native script slot、篮球场景不回退。

### 阶段 D：拆 core 和公共 include

将 runtime contract 和 core 聚合从 `jsbradge_runtime.*` 中拆出：

- backend registry
- bridge dispatcher
- diagnostics/startup summary
- CommonJS bundle installer
- object reference / variant codec 相关公共逻辑

验收目标：大文件规模下降，新增 backend 接入点可被单独测试。

### 阶段 E：文档和门禁收敛

更新 native README、商业验收文档、Puerts 对比报告，新增架构边界门禁：

- 禁止 `SConstruct` 使用 `Glob("src/*.cpp")`。
- 禁止 backend 之间互相 include。
- 禁止 Godot 绑定层直接 include V8/QuickJS/JSC 头。
- 验证 `native/jsbradge_runtime/src` 不再继续作为主实现堆积目录。

## 必跑门禁

每个阶段至少运行：

```powershell
npm.cmd run test:commercial-final-current-state-regression
npm.cmd run test:native-runtime-backend-registry
npm.cmd run test:native-runtime-backend-implementation
npm.cmd run test:native-runtime-variant-staging
npm.cmd run test:godot-ts-commercial-dev-workflow
npm.cmd run test:godot-windows-embedded-export
npm.cmd run validate:native-v8-target-evidence-closed
git diff --check
```

阶段完成后运行：

```powershell
npm.cmd run test:commercial-final-current-state
npm.cmd run validate:commercial-final-closure
```

`validate:commercial-final-closure` 仍应失败，但失败原因必须只剩 Android V8、iOS/macOS/JSC target evidence 相关；不得重新出现微信、抖音、Windows、Android 默认商业基线或 native runtime backend 阻断。

## 风险和控制

| 风险 | 控制 |
| --- | --- |
| 移动文件导致 Godot/GDExtension 注册失败 | 每阶段跑 Godot 编辑器和 Windows export 门禁 |
| V8 include/lib 条件被破坏 | 保留 V8 evidence 闭合门禁 |
| Android so 输出路径变化 | 输出路径集中到 build/scons/output_paths.py 并加回归 |
| 测试断言大量路径失效 | 先改 source list，再移动文件，避免一次性大迁移 |
| 结构变好了但商业行为回退 | `test:commercial-final-current-state` 作为阶段完成硬门禁 |

## 验收结论口径

完成本架构整理后，可以声明：

```text
JsBradge native runtime 已从验证期单模块结构整理为 Puerts-like 分层结构。
Godot 绑定层、公共 core、QuickJS/V8/JSC 后端、第三方依赖、构建逻辑具有明确边界。
除 Android V8、iOS/macOS/JSC target evidence 外，既有商业验收基线不回退。
```

不能声明：

```text
iOS/macOS 已最终闭合。
JSC target evidence 已闭合。
完整最终商业级全平台闭合。
```
