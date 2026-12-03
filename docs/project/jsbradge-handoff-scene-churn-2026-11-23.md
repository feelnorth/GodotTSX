# JsBradge Windows V8 scene_churn 交接

更新时间：2026-11-23

这份文档用于下一位 AI 继续处理 JsBradge 的 Windows V8 性能主线。当前目标是继续缩小 `scene_churn` 与 GodotJS 的差距，同时保持公开 GDExtension、对象 identity、weak 回收、重入和 native-free 语义。

## 当前结论

标准 public GDExtension speed 版本已经完成一次原合同正式测试。

- 正式 run 为 `windows-v8-canonical-mechanisms-20261123T050133Z-12064`
- JsBradge release DLL 为 `838eebf8ceac3d742342927ccadd4c5e77c2595cd29c077d69294159c8b3a7bf`
- test-probes DLL 为 `e66709b8cf00ad8ce51e5f6631c4e2436a6244d61869d72a1defecc6b8bf2f7b`
- 共同 Host 为 b6c6，SHA256 为 `b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9`
- 双方 V8 都是 `13.6.233.17`
- typed host mode 是 `public-gdextension`
- `directEngineCalls=false`
- 五对进程、原25场景、原预算、原20轮预热和20轮采样均完成
- 7/7 机制族通过
- `frame_mixed` 和 `data_pipeline` 通过
- 24/25 项通过，唯一未过的是 `scene_churn`
- `longSession` 为 `null`
- `finalCommercialClaimAllowed=false`

正式报告中的 blocker 是 `workload:scene_churn:relative-budget-exceeded` 和 `long-session:evidence-missing`。

## 最新 scene_churn 结果

本批 `scene_churn` 的 JsBradge 几何均值为 `1,692,704.935 ns`，GodotJS 为 `1,542,481.826 ns`，比值为 `1.097391`，bootstrap upper 为 `1.130990`。原门槛是 `1.05 / 1.10`，所以点估计仍慢约 9.74%，统计上界也没有闭合。

五个进程的直接值如下。

| 进程 | JsBradge ns | GodotJS ns | 比值 |
| --- | ---: | ---: | ---: |
| 1 | 1764192.500 | 1513302.500 | 1.165790 |
| 2 | 1657815.000 | 1586445.000 | 1.044987 |
| 3 | 1706077.500 | 1512260.000 | 1.128164 |
| 4 | 1652076.250 | 1544265.000 | 1.069814 |
| 5 | 1685758.750 | 1557403.750 | 1.082416 |

与 c664 正式批次相比，scene_churn 比值从 `1.134205` 降到 `1.097391`。c664 的 JsBradge 与 GodotJS 绝对几何均值分别是 `1,781,718.992 ns` 和 `1,570,897.371 ns`。这是跨批观察，不能把全部改善唯一归因于新入口。两批不是同一次交错 A/B。

## 当前25项完整结果

原子场景的单位是 ns/op，三个商业负载的单位是 ns/逻辑 round。

| 场景 | JsBradge | GodotJS | 比值 | 结果 |
| --- | ---: | ---: | ---: | --- |
| object_create_free | 2591.047 | 2553.252 | 1.014802 | 通过 |
| object_return_first_materialization | 22017.726 | 20813.073 | 1.057880 | 通过 |
| object_identity_cache_hit | 154.819 | 159.403 | 0.971245 | 通过 |
| object_explicit_free | 1064.546 | 1126.187 | 0.945265 | 通过 |
| node_parent_destroy | 3157.263 | 3180.882 | 0.992575 | 通过 |
| method_call | 79.367 | 95.610 | 0.830114 | 通过 |
| property_get_set | 172.087 | 188.019 | 0.915268 | 通过 |
| vector3_write | 775.053 | 789.384 | 0.981845 | 通过 |
| builtin_vector_method | 11.205 | 738.988 | 0.015162 | 通过 |
| signal_callback | 414.874 | 398.622 | 1.040772 | 通过 |
| array_create_push_get_mutate | 1671.087 | 2786.230 | 0.599766 | 通过 |
| dictionary_create_set_get_mutate | 1903.683 | 3680.812 | 0.517191 | 通过 |
| packed_byte_array | 748.993 | 1171.987 | 0.639080 | 通过 |
| packed_int32_array | 716.803 | 1228.349 | 0.583550 | 通过 |
| packed_int64_array | 813.288 | 1366.825 | 0.595020 | 通过 |
| packed_float32_array | 716.431 | 1237.323 | 0.579017 | 通过 |
| packed_float64_array | 757.440 | 1294.391 | 0.585171 | 通过 |
| packed_string_array | 2134.773 | 2487.868 | 0.858073 | 通过 |
| packed_vector2_array | 2501.082 | 3873.866 | 0.645629 | 通过 |
| packed_vector3_array | 2881.329 | 4019.301 | 0.716873 | 通过 |
| packed_vector4_array | 3108.700 | 4022.085 | 0.772907 | 通过 |
| packed_color_array | 3379.145 | 4435.997 | 0.761755 | 通过 |
| frame_mixed | 491664.434 | 670018.071 | 0.733808 | 通过 |
| scene_churn | 1692704.935 | 1542481.826 | 1.097391 | 未通过 |
| data_pipeline | 810637.861 | 857269.551 | 0.945604 | 通过 |

## 正式证据位置

- 正式报告位于 `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261123T050133Z-12064/canonical-mechanism-report.json`
- 正式输入位于 `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261123T050133Z-12064/canonical-mechanism-input.json`
- GodotJS 对照 JSON 位于 `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261123T050133Z-12064/godotjs-core-comparison.json`
- GodotJS 对照 Markdown 位于 `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261123T050133Z-12064/godotjs-core-comparison.md`
- 正式报告 SHA256 为 `c9a9260869674b3fb6cb97ceef26e2012e0fc29e5b7433ea12f2e662b4c0e213`
- 正式输入 SHA256 为 `a3bb706c61c8f5b7fdb1b21e57e10519571a567d188b12c3f9dbc122cc61afc8`

## 当前 Runtime 改动

设计文档位于 `docs/project/jsbradge-zero-arg-borrowed-object-route-design-2026-11-23.md`。

主要代码在 `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp`。

- `v8_direct_typed_zero_arg_borrowed_object_method_call` 是新的签名级 callback，约在 9250 行附近
- `v8_callback_for_generated_method` 在标准 public speed 分支约 10441 行选择该入口
- 选择条件是生成 spec 的 `const`、零参数、`OBJECT` 返回和 `BORROWED_OBJECT` ownership
- 该入口不按 API 名称选择，因此覆盖 `Node.getParent()` 以及其他相同签名
- 它删除通用 signature frame、空参数准备、typed call-result 包装和对应分派层
- 它保留 receiver token、callback Data、record 地址证明、epoch、generation、class、active、native-destroyed、pin 或 invocation lease、raw ptrcall 后存活检查、identity map、weak Global、native-free 和 teardown
- 标准 public 构建通过公开 provider 的 raw ptrcall 工作
- `directEngineCalls=true` 产物只用于实现检查，不属于正式 public GDExtension 合同

## 非计时验证

标准 public release DLL 已完成原25场景 × 40 轮完整非计时负载。

标准 test-probes DLL 也已完成原25场景 × 40 轮完整非计时负载，并通过 identity、native destroy、weak 回收、teardown 和 journal 相关断言。

验证目录如下。

- release `.generated-checks/windows-v8-public-gdextension-full-nontiming/1795409330322-30764`
- test-probes `.generated-checks/windows-v8-public-gdextension-full-nontiming/1795409551283-37080`

`node tests/v8-native-method-entry-regression.cjs` 已通过，生成入口、11,890 个 native mapping、供给帧构造和40项 plan admission 检查均通过。

若以下旧源码快照回归失败，不要直接改期望哈希。

- `tests/v8-direct-scalar-admission-regression.cjs`
- `tests/v8-native-plan-admission-regression.cjs`
- `tests/v8-required-object-admission-regression.cjs`
- `tests/v8-object-return-boundary-regression.cjs`
- `tests/v8-post-call-fast-path-regression.cjs`

这些夹具当前固定了更早工作树的 `v8_typed_bindings.cpp` 历史哈希。它们与真实 Host 的 release/probes 非计时验证是两个不同层次，不能把历史快照失败写成新 DLL 运行失败，也不能未经审查批量更新哈希。

## GodotJS 对照调用链

GodotJS 方法入口在 `.tools/godotjs-source/bridge/jsb_object_bindings.cpp` 的 `_godot_object_method`，主要步骤如下。

1. `Environment::check_internal_state`
2. `TypeConvert::js_to_gd_obj`
3. 按实际 argc 构造 `Variant` 参数数组
4. `TypeConvert::js_to_gd_var`
5. `MethodBind::call`
6. 销毁参数 Variant
7. `TypeConvert::gd_var_to_js`
8. `gd_obj_to_js` 通过 ObjectDB 取已有 wrapper

GodotJS 的对象返回转换在 `.tools/godotjs-source/bridge/jsb_type_convert.cpp`。它使用 Environment 的 ObjectDB 和强 Global。它没有 JsBradge 的 callback slot epoch、Runtime pointer map、Node journal 和 PublicBinding association。

JsBradge scene_churn 的计时体位于 `tools/windows-v8-canonical-commercial/workload-runtime-source.cjs`。

- 每轮先检查256个 persistent Node 的 parent
- 每轮创建512个 transient Node
- 每个 transient Node 执行构造、addChild、getParent
- 前64个 transient Node 还执行 connect
- 随后执行 removeChild 和显式 free
- 40轮合计 20,480 次构造、20,480 次挂接、30,720 次 getParent、2,560 次 connect、20,480 次脱离、20,480 次 free

## 长期证据

最新正式 speed report 的 `longSession` 固定为 `null`。原因是 `run-common-host-mechanisms.cjs` 的正式 speed 合同只负责25场景计时，代码在报告构造时直接写入 `longSession: null`。长期资格是另一条独立入口。

cfc14540 曾有一份官方 Godot 4.6.2 长测通过报告，但 DLL 身份不同，不能迁移给 c664、838eebf8 或后续 DLL。

不要用旧 DLL 的长期结果填充当前版本，也不要因为25场景完成就宣称长期资格闭合。

## 已封存的失败

第一次授权新 DLL 的正式尝试使用了自定义 direct DLL 路径，run 为 `windows-v8-canonical-mechanisms-20261123T044239Z-35164`。

- 失败阶段是 `canonical-admission`
- `timingStarted=false`
- GodotJS 进程数为0
- JsBradge 进程数为0
- raw sample 数为0
- 失败原因是自定义 `--runtime-dll` 只传给后续加载路径，阶段校验仍检查默认旧 `release-v8-speed` 的 c664 provenance
- failure manifest 位于 `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261123T044239Z-35164/failure-manifest.json`

该授权已消耗，之后切换到标准 public 路径并重新取得了新授权。不要把这次零样本失败与正式性能结果混合。

## 当前版本身份

- 当前分支 `codex/full-commercial-framework`
- 当前 HEAD `1d2f048ff467ba9083f463497573c0c7469a3657`
- 稳定 main `c17d284652206d48a49c8a8095776f5898c6d383`
- 工作树很脏，必须保留全部未提交成果
- 禁止 `git reset --hard`
- 禁止 `git clean`
- 禁止 `git checkout --`
- 禁止整树覆盖
- 不修改 main
- 不构建 Android、微信、抖音、iOS、macOS、JavaScriptCore 或 Node.js
- 不迁移 GodotJS 工程

## 永久边界

- 不复活 ABI4 InstanceBindingLifetimeInterest
- 不复活 listener、route、observer 叠补丁
- 不使用 per-thunk PIC
- 不使用 owner-thread 无锁 ObjectDB
- 不引入 stable record 变体
- 不把引擎状态镜像进脚本堆
- 不使用 PAPI
- 不使用字符串 op 或 JSON 分发
- 不使用 GDScript 业务 fallback
- 不为单 API benchmark 特调
- 不增加第四种 identity cache
- 不把 GodotJS 的 ObjectDB 直接复制成产品实现
- 不重新论证“通用稳定领先 GodotJS 20%”
- 不从一个汇总比值反推另一个汇总数字
- 每条判断标注实测、由实测推导或未验证假设

## 下一位 AI 的建议工作顺序

1. 先读本交接文档、最新 `windows-v8-runtime-status.md` 93.278 到93.280，以及零参数借用 Object 设计文档。
2. 逐段复核标准 public speed 中 `getParent` 是否确实选择新 callback。不要仅凭 scene_churn 比值归因。可以先做源码选择器审计或增加非计时 route counter，不能先跑正式 benchmark。
3. 用现有完整调用图继续拆分 addChild、removeChild、connect、free 的必要准入和 Godot 原生工作。只有证明可安全删除整层步骤，才允许继续改 Runtime。
4. 不要删除 receiver ABA、generation、native-free、identity、weak、重入后存活或 teardown 证明。
5. 如果实现新的 Runtime 方案，先写中文设计和五维成本模型，再改代码。
6. 完成 release/probes 构建、原正确性和原25×40非计时验证后，正式性能测试前再次申请单次授权。
7. 正式测试使用标准入口和标准产物路径，不传 direct DLL 覆盖参数。标准命令如下。

```powershell
node tools/native-runtime-build-toolchain/build-windows-v8.cjs --binding-profile=speed --jobs=1
node tools/native-runtime-build-toolchain/build-windows-v8.cjs --binding-profile=speed --test-probes --jobs=1
node tests/run-windows-v8-public-gdextension-current-full-nontiming.cjs release
node tests/run-windows-v8-public-gdextension-current-full-nontiming.cjs test-probes
```

正式测试必须在新的明确授权后执行。

```powershell
node tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs --binding-profile=speed --typed-host-mode=public-gdextension
```

不要把旧 c664 报告、direct-engine-calls 产物或 cfc14540 长测报告混入新正式统计。

## 交接判断

当前版本已经从 13.42% 差距降到 9.74% 点估计差距，但 scene_churn 的统计上界仍未闭合。24项其它正式项通过，不能据此宣称整体商业验收完成。下一位 AI 需要继续寻找真实的通用调用链成本，不能围绕小 helper 反复特调，也不能用跨批结果冒充因果 A/B。
