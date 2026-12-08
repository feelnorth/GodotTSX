# A 批交付报告 · 2026-12-08

审核范围为 `e29590f1..HEAD`。按 D1 默认关闭 `@gdclass` 晋升，按 D3 收紧普通 TS 模块的自动晋升。C9 和 P5 留到 B 批处理。本批实测新增 C10。

## 提交与复现

下表列出主要改动。用 `git show --stat <提交>` 可查该项的完整文件清单。

| 工单项和状态 | 提交及主要文件 | 修复前证据与修复后验证 |
| --- | --- | --- |
| C1 已修复 | `c7aaaf08`，`scalarize-ts-vectors.cjs`、`vector-fast-io-and-struct-cursor-inlining-regression.cjs` | 两个读取共用暂存区时，变换后的一组距离为 0，JS 对照约为 7.071。修复后，每次成功读取立即快照分量。新测试以同一块四槽缓冲覆盖 Vector2/3/4、Color、Quaternion、Rect2，逐项比较原始表达式和变换结果。命令为 `npm run test:zero-constraint-optimizations`。 |
| C3 已修复本批编译器项 | `ec4c45e2`、`684d3127`、`00047bc9`，类资格分析和生成器、导出 CLI、`gdclass-aot-semantics-regression.cjs` | 原生成代码会提前求值短路右侧，把数值操作数转成布尔，并按数值比较字符串。现在同一 Godot 场景分别导出为 V8 和 C++20，逐次判断短路副作用、UTF-16 顺序、打印、信号和数值格式。实测包括 `0.30000000000000004`、`1e-7`、`0.000001`、`100000000000000000000`、`1e+21`。数组别名、可能越界的读取、不能证明存活的对象、隐式 any 和不支持的进制都有具体回退原因。运行 `node tests/gdclass-aot-semantics-regression.cjs`，两个 V8 已知缺陷见下文。 |
| C4 已修复编译器部分 | `769f75d9`，`compile-ts-aot.cjs`、`pure-aot-semantics-regression.cjs` | 原来的非零判断把 NaN 当成真值，原取整在 `0.49999999999999994` 上得到 1。用 JS 与实际编译的 Wasm 对同一组输入做 `Object.is` 对照，覆盖负零、无穷大、大整数及内联和循环里的取整。可能依赖非 ASCII UTF-16 的长度、下标和字符码操作回退。运行 `node tests/pure-aot-semantics-regression.cjs`。宿主数字格式化留到 B 批。 |
| C5 已修复 | `90a6187d`、`e67b80c4`，纯函数和类 AOT 编译器、CLI、单体链接器、裁剪构建器、`aot-export-fallback-regression.cjs` | 修复前，导出 `number[]` 参数时 C++ 包装器把 `double` 传给数组形参，编译终止。修复后，数组 ABI、UTF-16 语义、原生编译错误三种情况各自记入审计，能编译的函数继续晋升。Windows 发版场景调用全部四个模块，结果为 55376。运行 `node tests/aot-export-fallback-regression.cjs`。 |
| P2 已修复晋升规则 | `256b633f`，纯函数选择器、Windows/Android/iOS 导出和 Web/小游戏收集器、用户文档、`aot-promotion-policy-regression.cjs`、`aot-promotion-benchmark.cjs` | 修复前短函数、混合模块及传给同名业务函数的函数均会晋升。现在以 TS 符号识别 SDK 的两个并行入口，覆盖别名、命名空间和带 options 的重载。由于包装器按模块替换，只要有一个导出函数既无循环也未作内核，整个普通模块留在脚本侧。显式标记仍可选择短函数。运行 `node tests/aot-promotion-policy-regression.cjs` 和下方微基准。调用桥留到 B 批。 |
| E2 已修复 | `ea128fa0`，`full-stack-performance-optimizations-regression.cjs`、`docs/project/windows-v8-runtime-status.md` 第 93.340 节 | 新断言在原开发对照上读到 `release-single-bundle`。现在分别生成未变换的开发包和发版包，再在 Godot 中逐字段比较结果。两者的 `last.position.sub(first.position).x` 均为 382.5。SDK 生成模块从 6,780,250 B 降至 341,364 B，保留 23/944 类。本次发版 .jse 为 1787.7 KiB，开发包无头运行 1133 ms。仅 SDK 大小和语义进入断言。用 `npm run test:full-stack-performance-optimizations` 复现。 |

P2 的补充提交 `c3428ba2` 覆盖局部 `const` 持有调度函数与内核函数的写法。修复前测试少晋升了 `constAlias.ts`，修复后该模块和直接导入内核的模块都通过准入。

另有门禁接线提交 `8d9aece9`。项目的活动主线门禁会拒绝新增 npm 入口。现在通过现有的 `test:full-stack-performance-optimizations` 和 `test:breakthrough-trifecta` 运行四个新回归。P2 微基准用下方的独立 Node 命令运行。E2 通过最终入口复跑，SDK 字节数和类别数与第一轮相同，发版 .jse 为 1787.8 KiB，开发包无头运行 1482 ms。

C3 的补充回归中，修复前生成器允许非整数数组下标赋值，并将下标截断为整数，破坏了 JS 对数组长度的约定。现在以 `ARRAY_INDEX_WRITE` 回退。Android NDK 28.1 已交叉编译并链接类生成器采用的浮点 `std::to_chars` 接口。

C5 另行使用 `node tests/aot-export-fallback-regression.cjs --android` 导出 Android arm64 APK。Windows 和 Android 的审计都记录三个回退模块以及继续晋升的 `ok.aot.ts`。Windows 已验证场景运行，Android 已验证打包和审计。

93.340 所列 10.1×、67.6×、2.7×、冷启动 490.45 → 45.48 ms、V8 堆 44.65 → 3.65 MB 已标为「未验证」。这次 E2 测量针对 SDK 文件字节数，并未重测这些历史数字。

## P2 测量方法

`node tests/aot-promotion-benchmark.cjs` 在 Windows x64 的同一个 speed 发版进程测量同一算法的 V8 和 AOT 路径。从 TS 调用 `computeHitDamage`，每路预热 10 万次，随后每组计时 100 万次，两路交替先后，共五组。还测量一个自动晋升的平方和循环，每组 1,024 次处理同一份含 32,768 个数值的 Float64Array。每组都核对两路校验和。耗时单位为毫秒。

| 工作负载 | V8 五组 | AOT 五组 | 中位数 V8 / AOT |
| --- | --- | --- | --- |
| 短函数，显式选择 AOT 作比较 | 18、12、13、13、12 | 274、278、286、276、270 | 13 / 276 |
| 数组平方和，自动晋升 | 37、35、42、39、40 | 36、37、36、35、36 | 39 / 36 |

短函数每组校验和为 `153478809.13001734`。自动晋升取决于代码形状和内核用途，以上数字仅覆盖给定输入规模，任意循环和工作负载的速度仍取决于实际输入及调用成本。

再次运行包含循环中位数断言的脚本，短函数 V8 / AOT 中位数为 24 / 522 ms，数组循环为 53 / 49 ms，校验和一致。两轮测量的绝对耗时有波动。

## 差分中的已知 V8 缺陷

- **C9，既有工单。** 同一 TS 方法已写入导出字段，C++20 的 Godot `get()` 返回新值，V8 返回初始空字符串。新值通过两次断言，V8 的这一种实际输出标为预期失败。C9 与 P5 同批修复。
- **C10，本批新增，提交 `2be19bd8`。** 同一场景中 GDScript 调用 `currentHits()`，C++20 返回 1、2，V8 两次均返回 `null`。信号和打印验证了方法的副作用。测试要求两次调用都产生观察值，缺失记录或其他错误结果都会使测试失败。

## 门禁与原生产物

工单第 5 节共列出 12 项批次门禁。通过的 11 项如下。

| 门禁 | 结果 |
| --- | --- |
| `npm run check` | TypeScript 无错误 |
| `npm run test:zero-constraint-optimizations` | 快读组件快照与游标检查通过 |
| `npm run test:full-stack-performance-optimizations` | 开发包和发版场景输出一致。C3 差分含 C9、C10 两项预期失败 |
| `npm run test:breakthrough-trifecta` | 向量循环分配 50,002 → 1，Web Wasm 实际执行，Windows 和 Android 临时裁剪构建通过。纯函数语义、晋升策略和失败回退均有回归 |
| `npm run test:developer-guide-patterns` | 文档、严格类型检查、开发态与商业发版范例通过 |
| `npm run test:cross-platform-multithreading` | Wasm SIMD、Android ELF64 和 iOS 静态 C++ 检查通过 |
| `npm run test:v8-multithreading` | compact、speed 的开发和发版路径全部通过 |
| `npm run test:high-performance-path-gates` | 性能路径和反硬编码门禁通过 |
| `npm run test:windows-v8-active-route` | 现有 npm 入口清单校验通过 |
| `npm run test:project-doc-status` | 文档状态门禁通过 |
| `npm run test:source-chinese-readability` | 中文可读性门禁通过 |

`npm run test:windows-v8-commercial-security` 未执行。该脚本会构建并运行针对其他进程的 DLL 注入器，没有独立运行普通导出检查的开关。本批实际运行了发版资源纯净性门禁 `npm run test:release-resource-purity` 和 Windows 发版场景。完整商业安全门禁仍待验证。

本批改动集中在构建工具、回归和文档。门禁在临时目录为样例编译并链接了 DLL、SO、Wasm 和 APK。仓库交付的原生运行库和 Godot 引擎均沿用基线，本批无新增正式产物哈希、provenance 或原生里程碑。E1 正式对比留待单独授权。
