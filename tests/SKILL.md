---
name: tests
title: "JsBradge Windows V8 测试说明"
tags: ["tests", "windows-v8", "runtime"]
---

# Windows V8 测试说明

当前默认测试面只覆盖 Windows V8 开发阶段，不执行 Android、微信、抖音、Apple 或 JSC 的构建与最终验收。

## 当前门禁

- 文档与边界：唯一状态文档、Windows V8 开发阶段边界、中文可读性。
- 主线完整性：以正向清单校验唯一 Windows V8 Object Host 实现、活动文档、构建入口和默认测试闭包。
- Runtime：Engine Object Host session/binding/native-free、V8 stable record、single-validation free、长会话与 reload transaction。
- Engine Typed Host：Windows editor、release template、stage provenance 与运行时语义。
- Benchmark 合同：唯一 canonical workload 入口直接校验每个独立进程的正式产物与 provenance；历史样本不改写，也不作为前置资格。

## 常用命令

- `npm test`
- `npm run test:windows-v8-development-stage`
- `npm run test:windows-v8-active-route`
- `npm run verify:godot-cpp-patch`
- `npm run test:engine-typed-host-windows-stage`

当前 Windows 构建与正确性总门禁的事实只以 `../docs/project/windows-v8-runtime-status.md` 为准。正确性通过不代表性能准入、Windows 冻结或完整商业验收完成。

## 可选 Windows native 准备内核

- 默认仍为 compact。`node tools/native-runtime-build-toolchain/build-windows-v8.cjs --binding-profile=speed --jobs=1` 构建独立 speed release；追加 `--test-probes` 构建独立探针版。
- `npm run test:v8-native-call-profile` 只检查 profile、生成映射和输出隔离，不启动 Godot 或冻结平台。
- `node tests/v8-string-input-regression.cjs` 检查可选 speed 字符串输入接线与 7 项破坏变异，已串入原 `test:v8-call-safety`；实际内容/类型/路径计数纳入原 binding-plan 和 arena 两个非计时入口，不另建性能入口。原生探针另对精确旧解码及通用/typed PackedStringArray 做差分；compact 维持 UTF-8，release 不含计数器。
- `node tests/v8-trusted-call-boundary-regression.cjs` 检查私有 Data 布局与已知 record 分配地址的分路，已由原 validation-phase/method-boundary 入口调用，保留原 9/7 项变异并新增 8 项。binding-plan 记录地址查询与 Node 实际 query，另有原生方法重入 JS 时创建 600 个 Node 的真实页扩容用例；arena 的 generation 人工改写属于 guard 单测，不称为真实并发 ABA。
- `node tests/v8-native-plan-admission-regression.cjs` 检查speed固定元数据冷准入、getter后动态检查和通用入口保留，13项源码破坏变异由原native-slot-kernel门运行；原native-method-entry门另编译实际资格函数，执行40项检查，不调用默认initializer。storage门保留原7项变异与公共容量检查，不再要求固定callback重复调用通用validator。均不计时、不证明并发或性能闭合。
- `node tests/v8-post-call-fast-path-regression.cjs` 检查speed无 Object 参数后处理早分支位于 visited 载体之前，并保留下层 receiver／Node 状态校验和非零 Object 参数去重；4项源码破坏变异必须拒绝。实际计数由speed binding-plan／arena回归核对，不计时。
- `node tests/v8-node-state-projection-regression.cjs` 检查Host查询成功后的speed状态不变早返回、native_destroyed acquire保护、状态变化setter和flags投影保留；5项源码破坏变异必须拒绝，不计时。
- `node tests/v8-container-receiver-once-regression.cjs` 检查speed公共写入口复用本次shape判别、compact保留原路径和原registry/runtime_id/active/type验证；7项源码破坏变异必须拒绝，已接入native-call-profile门。
- `npm run test:v8-container-receiver`／`npm run test:v8-container-receiver-speed` 使用已构建的对应release和probes DLL，在固定共同宿主执行117项公开容器正确性检查；probes另执行原100,000 wrapper容器矩阵及foreign-registry／registry错误优先级检查。须先准备对应两份产物与共同宿主；有1 GiB观察阈值／60秒超时，不计时、不跑benchmark，不以通过代替GC全并发或性能验收。
- 同一命令追加 `--compile` 编译生产query控制流，compact／speed各17项状态路由检查；Host／record／setter是受控替身，只补分支证明，不代替实际DLL的arena、GC或线程验证。
- `npm run test:v8-speed-correctness` 验证已经构建的 speed release/test-probes 的调用、安全、session 和 Object Host arena；不运行 benchmark，不代替默认完整阶段或正式长期会话。
- speed 产物位于 `.generated-checks/native-runtime-speed/windows/`；其定向证据在原证据目录的 speed 子目录，不覆盖 compact／canonical 报告。正式入口支持显式 --binding-profile=speed，但不把定向结果当成正式性能。
- `npm run validate:windows-v8-canonical-admission -- --binding-profile=speed` 检查选定产物、版本资格与隔离用户目录启动；compact 使用同一入口且为默认。版本通过后启动十个不加载 benchmark／JsBradge DLL 的最小 Godot 进程，验证日志和用户目录写入。退出码 2 表示版本或启动条件拒绝，不是性能测试失败；本命令不创建正式进程或样本。
- `node tests/windows-v8-canonical-profile-admission-regression.cjs` 使用模拟执行器和假 DLL，检查 profile 传递、真实文件暂存、探针／模式／版本拒绝以及旧无标签证据，不执行实际 benchmark。
- `node tests/windows-v8-startup-environment-regression.cjs` 检查双方命令的目录隔离、大小写别名、父环境保持、无效目录及链接写入目标拒绝。
- `node tests/windows-v8-startup-preflight-regression.cjs` 在真实文件 fixture 上替代子进程边界，检查十个目录映射、失败日志留存、失败不重试／不进入采样和准入失败分类；不启动真实 Godot。上述两项及 profile 预检接线回归均在默认 Windows 阶段内。

## 同库共同宿主（非计时）

- `npm run build:windows-v8-canonical-common-host -- --jobs=1` 构建独立 .v8136shared 宿主；需要已准备的本地 SDK、固定参照源码和 MSVC／SCons。保留原 GodotJS checkout、旧模块 junction、旧宿主与四份 Runtime DLL，不构建冻结平台。
- `npm run validate:windows-v8-canonical-common-host` 只核对隔离宿主的完整来源、实际消费配置、SDK 与四份 Runtime provenance 的一致性和产物字节。
- `node tests/windows-v8-shared-dependency-host-regression.cjs` 检查模块隔离、构建／来源合同；`node tests/windows-v8-shared-host-seals-regression.cjs` 以临时 fixture 检查 SDK 换库／集合偏差、模块污染与 DLL／provenance 篡改拒绝。
- `node tests/windows-v8-shared-dependency-compile-regression.cjs` 使用已准备模块的实际 SCons 编译参数、编译器和 INCLUDE，编译最小正向与负向头文件次序对照。此项需要本地 MSVC 和导出配置，不是可在无 SDK 环境运行的纯静态测试。
- `node tests/run-windows-v8-shared-host-smoke.cjs` 在新宿主执行 GodotJS 基础语义，并启动当前四份 JsBradge DLL 核验实际 V8 版本；不采集耗时或启动正式 benchmark。
- 上述专项回归需显式执行，未加入默认完整阶段；它们不替代原完整 arena／reload／长期会话。非计时准入通过仍不代表获准采样，正式入口必须另获新的单次明确授权。
