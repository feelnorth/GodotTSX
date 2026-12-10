# E6 自建 Godot 编辑器路线清单（按第 12 节批准并更正）

核对提交为 `b3d1471c`，分支为 `main`。本清单对应工单第 12 节、E6 第 1 步。表中的行号、调用关系和搜索结果均以这个提交为准。

建议从产品构建和默认门禁移除自建 Windows 编辑器及模板。C 批报告列出的八个失败子步骤中，一个专门要求官方 Godot 启动失败，另外七个覆盖属性、对象或运行时行为，应该迁到官方宿主继续运行。现有 GodotJS 对比宿主的 provenance 已经过期。保留模块的八个源文件，供用户以后授权 E1 时重建。

## 拟删除

| 路径或 npm 脚本 | 用途及 `git grep` 结果 |
| --- | --- |
| `tools/engine-typed-host-build/build-windows-editor.cjs`、`tools/engine-typed-host-build/build-windows-template-release.cjs` | 两个入口通过 SCons 将模块编进关闭 GodotJS 的私有编辑器或模板。`package.json:39–42` 是它们的四个构建或检查入口。`tests/engine-object-host-regression.cjs:20–21`、`tests/engine-typed-host-windows-stage-regression.cjs:25` 等还把脚本当作源码证据，见“需要修改”。官方运行时构建、官方导出和 GodotJS 构建器均未调用这两个入口。 |
| `tools/engine-typed-host-build/registered-godot-patch.cjs`、`tools/engine-typed-host-build/gettext/msgfmt.cjs`、`tools/engine-typed-host-build/gettext/msgfmt.cmd` | 私有编辑器构建的补丁加载和翻译工具。命中自建编辑器构建目录及 `tests/engine-typed-host-windows-stage-regression.cjs:15–49`。产品 SDK、GDExtension 和对比宿主没有引用这三个文件。 |
| `third_party/godot-engine-patches/0001-split-editor-translation-sources.patch` | 拆分编辑器翻译源码，命中 `build-windows-editor.cjs:203`、`tests/engine-typed-host-windows-stage-regression.cjs:45,248`、`third_party/godot-engine-patches/registry.json:8`。同步删除注册表中这一项。另一条补丁见“保留”。 |
| `tools/recover-windows-v8-stage-host-records.cjs`、`tests/engine-typed-host-windows-build-regression.cjs` | 前者只恢复私有编辑器和模板的两份旧 provenance（第 20–29、46 行），后者只校验私有编辑器构建、命令和来源。按文件名检索，`package.json`、`tools/`、`tests/` 中没有产品执行入口。删除脚本无需触碰本机的产物或回执。 |
| `tools/native-runtime-variant/export-windows-runtime-variant.cjs` | 第 130–166 行强制指定私有模板路径、模块和回执。唯一导入方是 `tests/windows-runtime-variant-export-regression.cjs:9`，该测试另在第 13 行读其源码。先将该回归中的公共导出性质接到现行导出器，再删除旧导出器。 |
| `tests/run-engine-typed-host-runtime-validation.cjs` 和 `test:engine-typed-host-runtime` | 第 32–38 行要求官方 Godot 返回 `JSB_ENGINE_TYPED_HOST_REQUIRED`、私有编辑器成功。`package.json:68,73` 调用。先把第 100 行起具有产品意义的正向检查（初始化、ABI、能力位）放进官方运行用例。 |
| `build:engine-typed-host-windows-editor`、`validate:engine-typed-host-windows-editor`、`build:engine-typed-host-windows-template-release`、`validate:engine-typed-host-windows-template-release`、`validate:engine-typed-host-windows-stage-artifacts` | `package.json:39–43,73` 和 `tests/windows-v8-active-route-regression.cjs` 的入口名单命中。前四个绑定两份旧构建脚本，最后一个无参数调用 stage 校验器，会核对私有编辑器和模板。校验器本身有其他调用方。 |

## 保留

| 路径或入口 | 现行调用及 `git grep` 结果 |
| --- | --- |
| `native/godottsx_engine_typed_host/` 下的 `SCsub`、`config.py`、`register_types.cpp`、`register_types.h`、`engine_typed_host.cpp`、`engine_typed_host.h`、`engine_object_host.cpp`、`engine_object_host.h` | 官方 GDExtension 不把此目录编成编辑器模块。`tools/windows-v8-canonical-commercial/build-common-host.cjs:32,88,259–268` 把模块目录传给 `custom_modules` 并逐文件记录来源。`build-common-host-shared-v8.cjs:297` 将同一目录和 GodotJS 并列传入。`tools/windows-v8-acceptance-package/assemble.cjs:70` 也引用该模块。审核者运行 build-common-host.cjs --check 退出 1（windows_v8_canonical_common_host_stale），现有 provenance 仍记录改名前的 native/jsbradge_engine_typed_host。保留八个源文件供以后经用户授权重建。 |
| `tools/windows-v8-canonical-commercial/`、`tools/rebuild-windows-v8-common-host-records.cjs`、`tools/validate-windows-v8-rebuilt-common-host.cjs`、`tests/helpers/v8-current-shared-host.cjs`、`tests/v8-current-shared-host-regression.cjs`、`tests/windows-v8-canonical-common-host-build-regression.cjs` | 服务于明确选择的 GodotJS 共同宿主和 E1 对比。`tests/helpers/v8-validation-host.cjs:29` 还有产品验证共用的回退调用，移除该调用即可保留独立的对比宿主入口。`tools/windows-v8-acceptance-package/kit/pack.gd` 也由公开工具 `tools/windows-v8-public-gdextension/build-and-verify-kit.cjs:880` 调用。 |
| `third_party/godot-engine-patches/registry.json` 和 `third_party/godot-engine-patches/0002-gdextension-methodbind-release-argument-types.patch` | `tools/windows-v8-canonical-commercial/build-common-host.cjs:36–37`、`tools/rebuild-windows-v8-common-host-records.cjs:36`、`tests/windows-v8-canonical-common-host-build-regression.cjs:18,66` 都引用 0002。 |
| `tools/engine-typed-host-build/validate-windows-stage.cjs` | 第 37–65 行核验 release、test-probes 两份 DLL 的来源、新鲜度、ABI 和相同源码指纹，并要求产物哈希不同。`tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs:450–454` 在公开路线加 `--runtime-only`，在另一条显式对比路线使用完整检查。`tools/windows-v8-public-gdextension/audit-measurement.cjs:23`、`prepare-measurement.cjs:24`、`seal-measurement.cjs:50` 也引用该路径。保留这两个调用合同，默认产品门禁只走运行时检查。 |
| `native/godottsx_runtime/core/` 下的 `godottsx_engine_typed_host_abi.h`、`godottsx_engine_object_host_abi.h`、`godottsx_engine_typed_host_client.cpp`、`godottsx_engine_object_host_client.cpp`、`godottsx_public_gdextension.h`、`godottsx_public_typed_api.cpp`、`godottsx_public_object_api.cpp` | 公开头直接包含两份 ABI。公开目标的两个 client 选择 DLL 内的 provider。共同源表 `native/godottsx_runtime/build/scons/runtime_sources.py:33–34`、Web 源表 `native/godottsx_runtime/web/web_sconstruct.py:161–162` 和单体链接 `tools/godottsx-aot/link-monolithic-native-runtime.cjs:130–131` 都列出 client。 |
| `tools/engine-typed-host-signature-analysis/`、`generate:engine-typed-host-signature-analysis`、`tools/generate-godot-typed-bindings/` 及其生成的绑定 | `package.json:73` 在产品阶段运行生成器和签名检查。两个目录都在 `tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs:524–525,558–559` 的构建输入中。生成绑定的条件编译见下表。 |
| `tools/native-runtime-variant/stage-native-runtime-variant.cjs`、`tools/native-runtime-variant/generate-staging-report.cjs` | 二者处理 Runtime 变体的暂存、选择和报告。检索私有模板文件名，该目录内只在拟删除的 Windows 导出器命中。 |
| `README.md`、`doc/`、`projects/basketball-comparison/`，以及本机 `.tools/godot-4.6.2-src/`、`.generated-checks/`、`artifacts/` 和演示工程被忽略的模板文件 | 检索自建编辑器模式和模板名，用户文档中 `README.md:40` 要求官方原版和默认模板。封存的篮球对比工程独立使用自己的 SDK 和库。`git ls-files` 在这些本机目录及旧 Windows EXE/回执上无条目，`.gitignore:51–52` 仍用于屏蔽本机副本。 |

## 需要修改

| 路径或入口 | 现状和拟修改内容 |
| --- | --- |
| `tests/run-windows-v8-public-gdextension-current-full-nontiming.cjs`、`tests/run-windows-v8-public-gdextension-bounded-nontiming.cjs` 及 `tests/helpers/v8-public-nontiming.cjs` | P4 是 25 场景产品正确性套件。移除固定共同模板，使用核验过的官方 Godot 4.6.2 headless；需要发版模板时核验官方 Windows 模板条目。保留 40 轮逐轮结果、release/probes 对照及退出清理。换宿主后的结果与旧记录不可直接比较。 |
| `tests/helpers/v8-validation-host.cjs`、`tests/run-engine-object-host-arena-validation.cjs` | 前者第 22–31 行按文件是否存在选择 Standard、Mono，再回退共同宿主。后者第 24–48、69–102 行还有共同宿主、旧编辑器和回执的选择。统一用固定的官方 Standard 默认路径 `.tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe`，保留 `GODOTTSX_OFFICIAL_GODOT_BIN` 显式选择经核验的官方发行版。校验实际 EXE 的 SHA256、归档回执的官方 SHA512 和条目核验状态。文件、回执缺失或哈希不符时，失败信息列出预期路径。保留 arena 的 release/probes、新鲜度、退出清理和计数断言。 |
| `tests/helpers/v8-validation-launch.cjs`、`tools/windows-v8-public-gdextension/verify-official-template.cjs` | 启动器第 17 行也调用 `inspectCurrentValidationHost`。模板校验器第 37 行的回执写的是 `archiveFullHashVerified:false`，只证明官方压缩包条目。将导出模板条目校验与上一行的验证宿主准入分开，保留现行打包启动功能，防止模板回执被当作完整归档 SHA512 证明。 |
| `test:engine-typed-host-windows-stage`、`test:windows-v8-development-stage`、`tests/engine-typed-host-windows-stage-regression.cjs`、`tests/windows-v8-active-route-regression.cjs` | `package.json:73,95` 串接了产品测试与私有编辑器检查。Windows 阶段回归第 122–135、149–185 行覆盖公开 ABI 构建描述、各变体标签、导出排除规则、生成一次和检查顺序。保留这些约束，将新鲜度步骤改为运行时校验，更新 active-route 的名单和顺序断言。 |
| `test:engine-typed-host-full-property`、`test:engine-object-host-runtime`、`test:engine-object-host-arena` | `package.json:69,71,73` 对应 `tests/run-godot-v8-full-property-family-direct-binding-validation.cjs`、`tests/run-engine-object-host-runtime-validation.cjs` 及 arena 入口。改用核验过的官方宿主和公开模式。保留属性读写、对象构造、引用和销毁用例。同步修订 `godot-js-bridge-demo/tests/headless_full_property_family_direct_binding_validation.gd` 中的模式期望。`headless_engine_object_host_validation.gd` 也由 `tools/windows-v8-public-gdextension/smoke.cjs:22` 调用。 |
| `test:windows-v8-runtime-reload-transaction`、`test:windows-v8-commonjs-script-instance-lifecycle`、`test:windows-v8-runtime-long-session`、`test:windows-v8-runtime-stability`、`test:windows-v8-runtime-soak` | `package.json:90–95` 和 `tools/windows-v8-runtime-validation/validation-inputs.cjs:21–51` 显示默认私有编辑器及回执。目录内 `run-reload-transaction.cjs`、`run-commonjs-script-instance-lifecycle.cjs`、`run-long-session.cjs`、`run.cjs` 和对应 `tests/windows-v8-*-regression.cjs` 一起迁移产品默认选择及报告字段。保留各场景的实际执行、事务、清理和时长要求。`godot-js-bridge-demo/tests/headless_windows_v8_commonjs_script_instance_lifecycle_validation.gd` 的模式期望一并对齐。 |
| `tests/engine-typed-host-regression.cjs`、`tests/engine-object-host-regression.cjs`、`tests/full-property-family-direct-binding-regression.cjs` 及下列直接读旧模块的回归 | `git grep` 命中 `tests/engine-typed-host-{basic-value,complex-container,object-singleton,static-method,two-scalar,vararg}-regression.cjs`、`tests/v8-{engine-object-host-constructor,fused-post-call-host,method-boundary,name-immediate-copy}-regression.cjs`、`tests/helpers/engine-typed-host-vararg-fixture.cjs:8`。将产品断言指向实际公共 provider 的签名、参数、错误、调用次数和销毁行为。公开调用路径可在 `native/godottsx_runtime/core/godottsx_public_typed_api.cpp:446–505,622–625` 查到。保留有实质行为的 `--compile` 夹具。 |
| `tests/windows-runtime-variant-export-regression.cjs`、`tests/public-gdextension-migration-regression.cjs` | 前者第 13–30 行兼查包纯度、加载器、启动证据及私有模板，第 48 行起还有对过期 DLL 和错误包内容的负例。将公共性质迁到现行导出器的回归，撤下私有模板输入。后者第 12–58 行仍使用历史压缩包和源文件字节比较，按文件名在产品 npm、tools 和其他测试中查无调用。第 66 行起仍有公开 method hash、ptrcall、解绑顺序、在途回调、构造及本地 provider 选择断言。这些当前性质应进入活跃门禁，旧迁移证明单列移除。 |
| 产品诊断中的旧宿主选择 | `git grep` 命中 `tests/run-godot-methodbind-ptrcall-resolver-validation.cjs`、`tests/run-godot-v8-backend-payload-singleton-validation.cjs`、`tests/run-v8-fast-api-dispatch-diagnostic.cjs`、`tests/run-v8-native-callable-method-diagnostic.cjs`、`tests/run-v8-ref-gc-publication-diagnostic.cjs`、`tests/run-windows-v8-native-cost-profile.cjs`。另查 `tests/run-v8-{container-receiver-validation,invocation-lease-native-free-validation,typed-return-carrier-validation,method-route-reachability}.cjs` 的模式参数。产品入口改传公开模式、复用官方宿主准入。`tools/windows-v8-benchmark-core/godottsx-runner.cjs:47–48,588,680` 同时接受两种模式，保留对比调用方显式选择的语义。 |
| `tools/windows-v8-benchmark-core/run-windows-benchmark.cjs`、`tests/windows-v8-benchmark-orchestration-regression.cjs` | 编排器第 22–28、119–126 行给 GodotTSX 一侧填入私有编辑器和旧模式，测试第 177–178 行锁定了这两个默认值。拟移除这项私有默认，只更改对应的编排断言。`tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs:109–140` 显式给双方传入已准入的共同宿主并给 GodotTSX 传模式。`tools/windows-v8-benchmark-core/godotjs-runner.cjs:33` 的路径属于 GodotJS 一侧。对比调用、采样合同和历史记录各自保留。 |
| `godot-js-bridge-demo/export_presets.cfg`、`tests/basketball-area-scoring-regression.cjs` | `export_presets.cfg:59` 的 `Windows Embedded JS` 发版预设指向旧模板。篮球测试第 54–57 行将其从演示工程复制进临时工程。预设使用已安装的官方 Windows 模板，移除这次手工复制，用真实篮球场景继续验收开发/发版、30/120 FPS 和三球各得 1 分。其他平台预设各自保留。 |
| `native/godottsx_runtime/core/godottsx_runtime.cpp` 中的模式分支，以及调用方传入的 `engine-typed-host-required` | `godottsx_build_config.h:11–19`、`godottsx_runtime.cpp:1182–1217` 表明 Windows/Android V8 **会编译**把旧拼写归一到 `public-gdextension` 的分支，两个 client 取 DLL 内的公开 provider。其余构建**会编译**另一侧，非 V8 含 QuickJS/JSC。Web 将 V8 变体设为 0，编译共同 client，正常 JS dispatcher 初始化走自己的会话安装路径。建议修改产品调用参数，保留共享源码。直接删 `#else` 会同时改变其他平台。 |
| `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs` 的 `emitEngineHostAvailabilityLines` | 第 2833–2839 行的宏是 `GODOTTSX_DIRECT_GDEXTENSION_CALL`。`native/godottsx_runtime/SConstruct:373` 从 `direct_engine_calls` 生成这个宏。默认 Windows/Android 运行时走 `godottsx_engine_typed_host() != nullptr`，显式 Windows speed direct 构建编译 `engine_host_available = false`。Web 的宏设为 0（`web_sconstruct.py:155`）。建议保留生成器两侧，修订把该条件等同于“私有编辑器”的测试断言。 |
| `SKILL.md`、`tests/SKILL.md`、`tests/project-doc-status-regression.cjs`、`docs/project/windows-v8-runtime-status.md` | `SKILL.md:18` 将公开路线写作尚未迁移。`tests/SKILL.md` 的 Windows 阶段说明和 `tests/project-doc-status-regression.cjs:137–138` 仍提到历史宿主。更新当前操作说明和门禁引用。E6 实施完成后在状态文档末尾追加里程碑，R11 实测完成后同处写清静态/编译用例数量及对 93.347 和 C 批报告的更正。 |

## 可复核的检索

以下命令在仓库根目录对审前提交执行。`git grep` 对没有匹配的路径返回 1。

```powershell
git grep -nIF -e 'build-windows-editor.cjs' -e 'build-windows-template-release.cjs' -e 'registered-godot-patch' -e 'msgfmt' b3d1471c -- package.json tools tests
git grep -nIF -e '0001-split-editor-translation-sources' -e '0002-gdextension-methodbind' b3d1471c -- tools tests third_party/godot-engine-patches
git grep -nIF -e 'recover-windows-v8-stage-host-records' -e 'engine-typed-host-windows-build-regression' b3d1471c -- package.json tools tests
git grep -nIF -e 'validate-windows-stage.cjs' -e 'export-windows-runtime-variant' -e 'windows_engine_typed_host_release.exe' b3d1471c -- package.json tools tests godot-js-bridge-demo/export_presets.cfg .gitignore
git grep -nIF -e 'native/godottsx_engine_typed_host' -e '"godottsx_engine_typed_host"' -e 'custom_modules=' b3d1471c -- tools/windows-v8-canonical-commercial tools/windows-v8-acceptance-package tests
git grep -nIF -e 'godottsx_engine_typed_host_client.cpp' -e 'godottsx_engine_object_host_client.cpp' b3d1471c -- native/godottsx_runtime tools/godottsx-aot
git grep -nIF -e 'engine-typed-host-required' -e 'godot.windows.editor.x86_64.exe' -e 'windows-editor.provenance.json' b3d1471c -- tests tools godot-js-bridge-demo/tests
git grep -nIF -e 'inspectCurrentValidationHost' -e 'archiveFullHashVerified' -e 'archiveSha512' b3d1471c -- tests/helpers tests/run-engine-object-host-arena-validation.cjs tools/windows-v8-public-gdextension
git grep -l -F -- '--compile' b3d1471c -- 'tests/*-regression.cjs'
git grep -nIE 'engine-typed-host-required|windows_engine_typed_host|自编译|自建.{0,6}编辑器|定制.{0,6}编辑器' b3d1471c -- README.md doc/
git ls-tree -r --name-only b3d1471c -- native/godottsx_engine_typed_host .tools .generated-checks artifacts godot-js-bridge-demo/export_templates
```

按以上范围实施，拟修改的文件不进入运行时源码指纹或构建输入，预计无需重编。若实施确需修改 `native/godottsx_runtime/`、生成器或签名分析等构建输入，按工单 1.3 重编 13 个产物，同步 provenance、H1 副本和状态记录，R3 交审核者重跑。

## 本次交审状态

- R12 已提交 `d2676431`。binding-plan 报告回归通过 28 个负例。compact/speed 各自的 release 和 test-probes 四组均已验证，speed test-probes 缺少复用计数会失败。
- R13 已提交 `b3d1471c`。移除子进程 PATH 后，两项直接回归均退出 0。分别核对 22 个入口、3,244 个回调，两项各执行 10 个负例。
- 审核者在 `fe86cae4` 运行 R3，退出 0，用时 13 分 18 秒。
- R11 的 `--compile` 检索命中 27 个测试文件，均保留。审核者更正为基线 14 个通过、13 个失败，与原因表一致。全部 27 个均逐项复测。
