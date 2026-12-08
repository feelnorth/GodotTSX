# GodotTSX 性能与正确性修复工单（2026-12-08）

本工单来自 2026-12-08 对当前工作区的架构与性能审查。执行者负责实现修复；审核者（Claude）只审核，不改代码。

本文件放在仓库根目录，不要移进 `docs/`：`tests/project-doc-status-regression.cjs` 对 `docs/` 下的文件有白名单，新增文件会使 `test:project-doc-status` 失败。

**修订记录**
- 2026-12-08 补充（回答执行者在 C3 中的提问）：新增 1.3 的"差分测试判定基准"规则和 C9；C9 放在批次 B。

---

## 0. 需要用户先拍板的决定

执行者遇到下列决定时，以用户的答复为准；用户没有答复的，按"推荐"执行，并在交付报告里写明。

| 编号 | 决定 | 推荐 | 代价 |
| :--- | :--- | :--- | :--- |
| D1 | `@gdclass` 自动晋升 C++20 在 C3 差分测试通过前是否默认关闭 | 默认关闭，保留显式开启开关 | 93.342 的"零配置晋升"暂时不生效 |
| D2 | Windows/Android V8 的默认 `binding_profile` 是否从 `compact` 改为 `speed`（必须在 C2 完成后） | 改为 `speed` | Windows DLL 大约 +5.9 MB（66.2 MB → 72.1 MB），Android arm64 每个 ABI 大约 +10.8 MB（66.9 MB → 77.7 MB） |
| D3 | 普通 TS 模块自动晋升 AOT 是否只限含循环或被 `parallelFor` / `runTaskAsync` 用作内核的函数 | 是；`.aot.ts` 和 `// @godottsx-aot` 显式标记保持现状 | 部分小函数不再晋升 |
| D4 | 是否授权在修复后跑一次正式 GodotJS 对比基准（E1） | 由用户决定 | 按项目规则需要用户单次明确授权 |

---

## 1. 工作方式与硬性约束

### 1.1 开工前
1. 基线已完成：93.339 到 93.342 的改动已提交为 `e29590f1`。审核时按 `e29590f1..HEAD` 的范围看修复提交。
2. 直接在 `main` 上提交。本项目不使用功能分支；推送由用户决定。
3. 基线检查（审核者已在当前工作区跑过）：`npm run check` 通过；`npm run test:full-stack-performance-optimizations` 通过（SDK 裁剪保留 23/944 类，`.jse` 1786.4 KiB，Godot 无头运行 1246 ms）。

### 1.2 每个工单项的流程
1. 先写能复现问题的测试，确认它在当前代码上失败。
2. 再修复，确认测试通过，并跑第 5 节的门禁。
3. 一个工单项一个提交（必要时几个），提交信息以编号开头，例如 `fix(scalarizer): C1 snapshot fast-read components`。
4. 标为"需验证"的项：先写测试验证。问题不成立的，提交测试，在交付报告里给出证据，不改代码。

### 1.3 硬性约束
- 不重编 Godot 引擎，只用公开 GDExtension 接口（项目约束，见 `docs/project/windows-v8-runtime-status.md` 第 3 行）。
- 保持现有默认：`lifetimeBackend=public-gdextension-v1`、`directEngineCalls=false`、`GODOTTSX_V8_STRONG_NON_REF_WRAPPERS=0`。
- 不加针对具体场景、类名或 API 名的特判（仓库有反硬编码门禁，见 93.310、93.311）。
- 不运行正式 GodotJS 对比基准，除非用户对 E1 给出明确授权。
- 不改动商业保护逻辑（加密容器、反调试、完整性校验、混淆），本工单只在 P3 明确允许调整 `@gdclass` 生成代码在循环内的常量解码与状态机包裹。修复如果需要动保护逻辑，先停下来报告。
- AOT 编译器遇到不能精确实现 JS 语义的写法，一律判为不可晋升并回退 V8 字节码，同时写入审计报告；不做近似翻译。
- 差分测试的判定基准是 JS 语义加 Godot 语义（与 GDScript `@export var` 的行为一致），不是当前的 V8 实现。差分不一致而错在 V8 一侧时：
  - 不要修改 C++20 去迁就 V8；
  - 在本工单新开一个工单项（从 C9 往后编号），写明位置、证据和修复要求；
  - 在差分测试里把该用例标为"已知 V8 缺陷，待 Cx 修复"，然后继续当前批次；
  - 在交付报告里列出新开的工单项。

  这类情况不需要停下来提问。只有判断不了哪一侧符合语义时才停下。
- 改了原生代码就用现有脚本重编，并同步 provenance（见第 5 节），然后在 `docs/project/windows-v8-runtime-status.md` 末尾追加里程碑条目，沿用现有格式，区分"实测"和"未验证"。
- 不改与工单无关的代码，不回退基线里已有的改动。
- 需要的环境（Android NDK/模拟器、微信/抖音开发者工具等）不具备时，说明原因并跳过对应测试，不要伪造结果。

### 1.4 批次与审核点
每完成一个批次就停下，提交交付报告（格式见第 4 节），等审核通过后再开始下一批。

| 批次 | 内容 | 是否重编原生 |
| :--- | :--- | :--- |
| A | C1、C3、C4（编译器部分）、C5、P2（晋升规则部分）、E2 | 否 |
| B | C2、C4（运行时数字格式化）、C6、C7、C8、C9（与 P5 一起做）、C10、P1、P2（调用桥部分）、P4、P5、P6、H1 | 是 |
| C | P3、E3、E4 | P3 否；E3、E4 视情况 |
| D（需另行确认） | P7、P8、P9、E1 | 是 |

---

## 2. 正确性问题

### C1 向量标量化器在发版构建里算错（P0，已复现）

**位置**
- `tools/godottsx-vector-scalarizer/scalarize-ts-vectors.cjs:1817-1826`：快路径读取后，分量按 `okVar ? _jbvs[i] : 回退值` 在使用处才读取。
- 同文件 `:2497-2506`：`add` / `sub` 直接组合两侧的分量表达式（`min`、`max` 等同理）。
- 同文件 `:3174-3186`：`_jbvs` 是 `__jsb_vf.s`，全模块共用一份。
- `native/godottsx_runtime/backends/v8/v8_fast_vector_bridge.cpp:358-360`：每次 `gv3` 都覆盖同一块 `scratch[0..2]`；`:1768-1770` 创建这块唯一的 4 槽 `Float64Array`。

**启用条件**
- 关闭 sourcemap 时启用标量化（`tools/godottsx-cli/godottsx-cli.cjs:729-730`），也就是发版构建。
- `__jsb_vf` 在所有 V8 构建都会安装（`native/godottsx_runtime/backends/v8/v8_runtime.cpp:2219`），compact 和 speed 都受影响。
- 已提交的 HEAD 版本也有这个问题，不是 93.339 到 93.342 引入的。

**复现**：对下面的源码调用 `scalarizeTsVectorSource`：

```ts
import { GodotBehaviour, Node3D, gdclass } from "godottsx/godot";
@gdclass({ name: "Chaser", base: "Node3D" })
export class Chaser extends GodotBehaviour<Node3D> {
  target!: Node3D;
  Update(dt: number): void {
    const d = this.owner.position.distanceTo(this.target.position);
    const off = this.target.position.sub(this.owner.position);
    console.log(d, off.x);
  }
}
```

输出里两次 `gv3` 都执行完后才读取分量，两个操作数都读 `_jbvs[0..2]`。快路径生效时 `d` 恒为 0，`off` 恒为零向量。

**修复要求**
- 每次快路径读取之后，立刻把分量拷进独立的局部变量，后面的表达式只引用这些局部变量。
- 检查所有读 `_jbvs` 的生成点（Vector2/3/4、Color、Quaternion、Rect2，以及读写组合），都必须"读完立刻快照"。
- 不得用关闭快路径的方式"修复"。

**验收**
- 在 `tests/vector-fast-io-and-struct-cursor-inlining-regression.cjs` 增加用例。mock 的 `__jsb_vf` 必须模拟真实语义：所有 `gv*` 共用同一个 `s` 数组，每次调用都覆盖它。
- 用例覆盖同一表达式里有两次引擎读取的情况：`distanceTo`、`sub`、`add`、`min`、`max`、`lerp`、`dot`、链式 `a.position.sub(b.position).length()`，以及 Vector2、Color、Quaternion 的对应写法（只覆盖标量化器支持的方法）。
- 每个用例同时运行变换后和变换前的代码，结果逐分量相等。
- 先确认新用例在当前代码上失败。

---

### C2 生命周期钩子靠文本扫描识别（P0，代码已核实，运行影响需测试确认）

**位置**
- `native/godottsx_runtime/godot/godottsx_script_metadata.cpp:342-355`：C++ 按行首前缀扫描，只认 `Update(`、`Update (`、`async Update(`、`public Update(`、`override Update(`。
- 同文件 `:848-860`：没有显式 `lifecycle` 元数据时使用上面的扫描结果。
- `tools/godottsx-script-metadata/parse-godottsx-script-metadata.cjs:205-217`：构建期的 JS 正则允许修饰符组合，但同样是文本扫描。
- speed 下按扫描结果决定是否 `set_process`：`native/godottsx_runtime/godot/godottsx_script_instance.cpp:1376-1381`；`has_method` 同理（`:420-457`）。

**问题**
- speed 构建下，这些写法的 `Update` 不会被调用：
  - `Update` 继承自另一个文件里的基类；
  - 箭头函数属性 `Update = (dt: number) => {...}`；
  - 在 C++ 扫描下还有 `protected Update(`、`public override Update(`。
- 行首是 `update(` 的普通调用语句会被误判为有钩子，这只影响性能。
- 开发期（运行时解析 `.ts`，走 C++ 扫描）和发版（构建期 JS 解析）规则不同，同一个脚本可能一边会调用、一边不调用。

**修复要求**
- 构建工具用 TS AST 加 TypeChecker 算出每个类（含继承链）实际拥有的生命周期方法，写成显式 `lifecycle` 元数据。
- 运行时 C++ 扫描只在没有构建期元数据时兜底，规则与 JS 版本对齐。
- 确认编辑器开发路径也能拿到构建期元数据；拿不到的，在报告里说明原因和兜底规则。

**验收**
- 新增测试，覆盖上面每种写法在 speed 和 compact 下的情况，断言"是否开启 process"与"类是否真有 Update"一致。
- 同一组样例，JS 和 C++ 两套解析的结果一致。

**依赖**：P1(a) 和 D2 必须在 C2 完成后进行。

---

### C3 `@gdclass` 晋升 C++20 后语义与 JS 不一致（P0，部分已核实）

范围：`tools/godottsx-aot/aot-eligibility-and-gdclass-compiler.cjs`（93.342 新增）。

**已核实**
- 非布尔的 `a || b` 编成 `gtx_or_num(a, b)` / `gtx_or_str(a, b)` 函数调用（定义在 `:2124-2130`），两边都会先求值，`a || f()` 里的 `f()` 每次都执行。
- `a && b` 把两边强转为布尔并返回布尔（`:1314-1316`）；JS 返回的是操作数本身。
- `<`、`<=`、`>`、`>=` 两边都转成数字（`:1346-1360`），字符串比较结果错误。
- `Math.round` 映射到 `std::round`（`:1509`），负的 .5 结果不同：`Math.round(-2.5)` 在 JS 里是 -2，这里是 -3。
- 资格检查的类型检查用 `strict: false`（`:161`）。

**需验证（来自审查子代理，未经审核者确认）**
- 数组按 `std::vector` 值语义处理，`const list = this.items; list.push(x)` 改的是副本（约 `:1772-1779` 及字段访问处）。
- 数字转字符串格式与 JS 不同，例如 `0.1 + 0.2` 打印成 "0.3"（约 `:2138-2145`）。
- 数组越界读返回 0，读已释放对象返回默认值而不抛错（约 `:2197-2212`、`:2269-2272`）。

**修复要求**
- `||`、`&&`、`??` 生成短路条件表达式，并返回操作数的值。
- 关系运算按操作数类型分派，字符串按 UTF-16 码元比较。
- `Math.round` 按 JS 语义实现，包括 `-0` 和 `0.49999999999999994` 两个边界。
- 数组要么实现引用语义，要么拒绝会产生别名的写法。
- 数字转字符串使用最短往返格式，与 `Number.prototype.toString` 一致。
- 越界和已释放对象的行为要么与 V8 版本一致，要么拒绝晋升。
- 资格检查改为 `strict: true`，至少开启 `strictNullChecks` 和 `noImplicitAny`。
- 做不到精确实现的写法，判为不可晋升并写入审计报告。

**验收**
- 建立差分测试：一组 `@gdclass` 样例（覆盖上面每一项和常见业务写法），分别以 V8 和 C++20 在同一场景、同一输入下运行，比较可观察输出（属性值、信号参数、打印内容），结果全部一致。
- 差分测试通过之前，默认开关按 D1 执行。

---

### C4 纯函数 AOT 语义偏差（P0，部分已核实）

**已核实**：数字转布尔用 `x != 0`（`tools/godottsx-aot/compile-ts-aot.cjs:1046-1051`），NaN 被当成真值；JS 里 NaN 是假值。

**需验证**
- 字符串按 UTF-8 字节存储，`.length` 取 `size()`（`:1586-1588`），`charCodeAt` 对非 ASCII 字符的结果可能也不对。
- `Math.round` 实现为 `floor(x + 0.5)`（`:3526-3534`），只在 `0.49999999999999994` 和 `-0` 两个边界与 JS 不同。
- 宿主侧数字转字符串输出 17 位有效数字，`0.1` 变成 "0.10000000000000001"（`native/godottsx_runtime/core/godottsx_bundle_crypto.cpp` 约 `:3023-3033`）。

**修复要求**
- NaN 判断改为 `(x == x && x != 0)` 或等价写法。
- 字符串：实现 UTF-16 语义，或拒绝对非 ASCII 结果敏感的操作（`length`、`charCodeAt`、下标）。
- 补齐 `Math.round` 边界。
- 数字格式化改为最短往返（运行时部分需要重编原生，放在批次 B）。

**验收**：V8 与 AOT 的差分测试，输入覆盖 NaN、`-0`、`±Infinity`、超过 2^31 的整数、非 ASCII 字符串和取整边界。

---

### C5 通过资格检查但编译失败的模块会让整个导出失败（P1，需验证）

**问题**
- `export function sumAll(xs: number[])` 能通过资格检查，但生成的包装器在默认分支把 `double` 传给数组参数（`tools/godottsx-aot/compile-ts-aot.cjs:3006-3029`），导致 C++ 编译失败。
- 单体链接失败时直接抛错（`tools/godottsx-aot/link-monolithic-native-runtime.cjs:411-416`），整个导出中断。

**修复要求**
- 资格检查拒绝不支持的参数类型，让这类模块回退 V8。
- 单个模块编译失败时，把它剔除并回退 V8，写入审计报告，导出继续进行。

**验收**：含 `number[]` 参数的模块，要么正确编译运行，要么回退 V8；两种情况下导出都成功。

---

### C6 `_input` 事件参数经过 JSON（P1，需验证）

**位置**
- `native/godottsx_runtime/core/godottsx_runtime.cpp:5264-5268`：speed 快路径只接受 method_id 1、2、3、5、6，`_input`（4）不在其中。
- `native/godottsx_runtime/backends/v8/v8_runtime.cpp:108-120`：`make_script_instance_data` 不处理 Object 类型。
- 同文件 `:2803-2806`：回退到 `dictionary_to_json` 加 `JSON::Parse`。

**问题**
- Godot 的 JSON 会把 Object 序列化成字符串，TS 的 `OnInput(event)` / `_input(event)` 可能收到字符串而不是 InputEvent。
- 每个输入事件还要走一次全量实例遍历（据子代理报告在 `godottsx_runtime.cpp:3754-3824`）。

**验证**：写一个运行期测试。场景里放一个有 `_input` 的 TS 节点，用 `Input.parse_input_event` 注入 InputEventKey 和 InputEventMouseButton，在 TS 里检查 `event` 的类型和字段；speed、compact 都要测。

**修复要求（问题成立时）**：给 `_input` 加一条与 Update 同类的快路径，事件以 arena 包装对象传入，不经过 JSON。

---

### C7 原生对象上 `node.call("name", ...)` 抛错（P1，代码已核实，运行期需验证）

**位置**
- `native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp:9429`：基础方法 `call` 被装成内部按数字 method id 派发的入口。
- 同文件 `:10177-10180`：参数不是数字就抛 `JSB_METHOD_NOT_BOUND`。

**问题**：Godot 标准的 `Object.call(name, ...args)` 在原生对象上可能用不了。

**验证**
- 先确认 SDK 是否另有动态调用 API。
- 再确认生成的 SDK 内部是否依赖这个内部 `call`。
- 最后写运行期测试，确认 `node.call("foo", 1)` 的实际行为。

**修复要求（问题成立时）**
- 内部派发入口改用一个不与 Godot API 冲突的内部名，同步更新所有调用方和混淆器的保留名单（`tools/godottsx-obfuscator/ast-obfuscator.cjs` 里有类似 `__jsb_vf` 的条目）。
- `call(name, ...args)` 按 Godot 语义实现，方法名的 StringName 要缓存。

---

### C8 快速向量 setter 可能在 Fast API 调用中重入 JS（P0，需验证）

**位置**：`native/godottsx_runtime/backends/v8/v8_fast_vector_bridge.cpp:245-310`。快速 setter 只按签名接纳：只要是一个向量参数、返回 void 的 setter 都会被接纳。

**问题**
- V8 Fast API 回调里不允许执行 JS。
- 有些 setter 会同步发信号或通知，例如 `Sprite2D.set_offset` 会发 `item_rect_changed`。信号如果连着 TS 回调，就会在 fast call 里重入 JS，结果未定义，可能崩溃。
- `v8_typed_bindings.cpp:13394-13398` 关掉生成绑定的 Fast API，注释里担心的就是同一类问题。

**验证**
- 写一个运行期测试：TS 把 `item_rect_changed`（或其他同步信号）连到回调，再用会被标量化的写法循环设置 offset/position。
- 在 release speed 构建上运行足够多次，确保触发 TurboFan 优化（fast call 只在优化后的代码里生效）。
- 观察回调是否被调用，以及是否崩溃或报错。

**修复要求（问题成立时）**：快速 setter 只接纳已证明不会同步发信号或通知的 setter；其余的拒绝接纳，走普通路径。

---

### C9 TS 写入 `@gdexport` 字段后，Godot 的 `get()` 读到旧值（P0，已核实，2026-12-08 补充）

**位置**
- V8 路径：`native/godottsx_runtime/godot/godottsx_script_instance.cpp:1771-1789` 的 `get_exported_property` 只读 C++ 侧的 `exported_properties` 缓存。
  - 这个缓存只在引擎侧 `set()` 时更新（`:1741-1769`），TS 对字段的写入不会回到缓存。
  - `13fba7c4` 已有这个问题，不是 93.339 到 93.342 引入的。
- C++20 路径：通过 `native_aot_vtable->get_property` 直接读实例字段，行为正确。
- 执行者的复现测试：`tests/gdclass-aot-semantics-regression.cjs`。

**决定**：Godot 的 `get()` 必须返回 TS 字段的当前值，与 GDScript `@export var` 和 C# `[Export]` 一致。不要把 C++20 的属性读取改成和 V8 一样。

**影响**：凡是通过 `get()` 取值的地方，现在都会拿到初始值，或上一次由引擎设置的值。包括：
- GDScript 读取 TS 节点的属性；
- `Tween.tween_property` 取起始值；
- `Node.duplicate()`、`PackedScene.pack()`；
- 远程检查器；
- `@tool` 脚本在编辑器里保存场景。

**修复要求**
- JS 实例存活时，引擎的 `get()` 读取 JS 字段的当前值，按导出声明的类型转成 Variant，同时顺带更新缓存。
- TS 写导出字段不能因此增加开销：不要把字段改成访问器，也不要每次写入都调用原生。推荐的做法是在 `get()` 时读取。
- speed 路径下 `get()` 不得走 Dictionary/JSON 通用路径。与 P5 一起做，使用 P5 预先算好的 StringName。
- JS 实例还没建立或已经销毁时，返回缓存值或默认值，保持现状。
- 非主线程调用 `get()` 时不进入 V8，返回缓存值，并在报告里注明这个限制。
- 在活跃的 JS 回合中重入必须正确：TS 调用 GDScript 方法，该方法再读这个 TS 节点的导出属性。

**验收**（V8 与 C++20 两条路径都要通过）
1. TS 写字段后，GDScript 用 `node.field` 和 `node.get("field")` 都读到新值。
2. GDScript `set()` 之后 TS 读到新值（现有行为，不能回归）。
3. TS 修改字段后，`Tween.tween_property` 从新值开始。
4. TS 修改字段后，`node.duplicate()` 得到新值。
5. 在 Update 里 TS 调用 GDScript 方法，方法内读取该 TS 节点的导出属性，读到新值。
6. 节点进入场景树之前，`get()` 返回默认值。
7. 类型覆盖 int、float、String、Vector3、NodePath，以及一个 Resource 引用。
8. P5 的 1e5 次 `Object.get` 微基准附上修复前后的数字。

**批次 A 怎么处理**
- 不改 C++20 的属性读取。
- 如果 D1 按推荐执行（晋升默认关闭），A 批不加临时回退规则，只在差分测试里把这个用例标为"已知 V8 缺陷，待 C9 修复"。
- 如果用户选择保持晋升默认开启，A 批临时让改写导出字段的类回退 V8，保证开发和发版行为一致；B 批完成 C9 后删除这条临时规则。

---

### C10 GDScript 调用 TS 自定义方法时丢失返回值（A 批实测，待 B 批修复）

- 在 `tests/gdclass-aot-semantics-regression.cjs` 的同一场景里，TS 方法 `currentHits()` 依次返回 1 和 2。GDScript 通过 `subject.call("currentHits")` 获取结果，Windows speed 的 C++20 路径两次结果为 1、2，V8 路径两次结果均为 null。同次调用前后的信号和日志已验证 TS 字段的值。
- 检查 `native/godottsx_runtime/godot/godottsx_script_instance.cpp` 的自定义方法派发分支（约 739–773 行），以及 `godot.behaviour.call_method` 返回的数据结构。该分支只有在多层字典形状匹配时才回传结果，其余路径回传空 Variant。
- B 批保留 C++20 的现有行为，在 V8 路径将 JS 返回值按脚本方法契约转为 Variant。验证数值、布尔、字符串、null 和 void，同时保留方法的副作用与错误传播。修复后删除差分测试中 C10 的预期失败分支。

---

## 3. 性能问题

### P1 默认 compact 配置下每个节点都会被派发生命周期（P1，已核实）

**位置**
- 默认配置是 compact：`native/godottsx_runtime/build/scons/output_paths.py:245`、`tools/godottsx-cli/godottsx-cli.cjs:654`（`init`），以及 `godot-js-bridge-demo/addons/godottsx_runtime/native-runtime-selection.json`。
- compact 下对每个挂脚本的节点都执行 `set_process(metadata.auto_process)`（`godottsx_script_instance.cpp:1383-1384`），而 `auto_process` 默认为 true（`godottsx_script_metadata.h:42`）。
- `has_method` 对 `_process` 等名字一律返回 true（`godottsx_script_instance.cpp:420-457`）。
- 生命周期调用要经过 Dictionary 加 JSON（`v8_runtime.cpp:2803-2806`）、执行一段控制台排空脚本（`v8_fast_console.cpp:873-877`），还要做堆统计采样（`godottsx_runtime.cpp:9085-9100`）。执行者需确认这三项在 compact 下是否每次调用都执行。

**影响**：正式基准测的是 speed。用默认配置安装的用户，每个脚本节点每帧派发两次（process 加 physics），每次都走上面那条重路径，拿不到基准里的性能。README 里"按需回调零空转"的说法目前只对 speed 成立。

**修复要求**
- (a) compact 与 speed 一样，只给声明了钩子的节点开启 process/physics（依赖 C2）。
- (b) 控制台排空和内存采样每帧最多执行一次，不随每次生命周期调用执行；或者只在有待输出内容时执行。
- (c) 按 D2 的决定，修改 CLI `init` 默认值、演示工程的 selection 文件和 `output_paths.py` 的默认值（只针对 Windows/Android V8），同时更新 README 的说法。

**验收**：测量 1000 个挂脚本的节点（其中 10% 有 Update）的帧时间，compact、speed 各一组，给出修复前后的数字和测量方法；功能测试不回归。

---

### P2 小函数自动晋升 AOT 反而变慢（P1，调用路径已核实，耗时为估算）

**位置**
- 自动晋升条件没有热度或体量判断：`tools/godottsx-aot/compile-ts-aot.cjs:38-106`；AOT 默认开启（子代理报告在 `godottsx-cli.cjs:1677`）。
- 每次调用都创建 `std::vector<std::string>` 并 `reserve`，只要有参数就会堆分配：`native/godottsx_runtime/backends/v8/v8_worker_pool.cpp:1838-1839`。
- 每次调用结束、计数归零时都加锁并 `notify_all`：`native/godottsx_runtime/core/godottsx_bundle_crypto.cpp:4054-4059`。主线程串行调用时，每次都会走到这里。
- `__jsb_a` 是普通 FunctionCallback，不是 Fast API。

**影响（估算）**：README 示例 `computeHitDamage` 会被晋升。每次调用大约 150–300 ns，而 TurboFan 把它内联后大约 1–3 ns。

**修复要求**
- (a) 按 D3 收紧自动晋升规则。
- (b) 调用桥：没有字符串参数时不分配；用一个原子的"有等待者"标志，只在卸载方确实在等待时才加锁通知。
- (c) 可选：参数和返回值全是 double 的签名改用 V8 Fast API。

**验收**：微基准，从 JS 调用 `computeHitDamage` 1e6 次，比较纯 V8 与 AOT 的耗时。凡是会被自动晋升的函数，都不得比纯 V8 慢。给出数字和测量方法。

---

### P3 `@gdclass` C++ 访问引擎走反射，热循环里常量运行时解码（P1，子代理报告，需验证）

**位置（子代理报告）**
- `tools/godottsx-aot/aot-eligibility-and-gdclass-compiler.cjs:2249-2296`：引擎访问走 `Object::get` / `set` 和 `callv`，每次调用新建 Array，并做 ObjectDB 查找。
- 同文件 `:2092-2102`：数字字面量每次都从 `volatile` 全局解码。
- 同文件约 `:1892-1911`：方法体包在状态机里，循环没有豁免。

**影响**：V8 路径用的是缓存好的 MethodBind 加 ptrcall，C++ 版本反而更慢；`volatile` 读取让编译器无法展开或向量化循环。

**修复要求**
- 引擎方法按类解析一次 MethodBind 并缓存，用 ptrcall 调用；属性访问走缓存的 getter/setter MethodBind。
- 循环体内不做 `volatile` 常量读取，也不包状态机；常量解码提到函数入口。纯函数 AOT 已经有循环外提，可以参照。
- 这是本工单唯一允许调整生成代码混淆方式的地方，只限循环体和每帧调用的方法。

**验收**
- 基准一：1000 个节点的 `@gdclass` Update 读写 position 并调用一个引擎方法，比较 C++20 版与 V8 版的帧时间，C++20 不得更慢。
- 基准二：1e6 次数值循环，比较 C++20 与 V8。

---

### P4 TS 创建的节点超过 32 个后，每个 JS 回合都遍历全部节点（P1，代码已核实，量级取决于负载）

**位置**
- `native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp:3980-3990`："未变化"缓存只在 JS 创建的节点数不超过 32 时，由批量路径设置。
- 同文件 `:4085` 起：超过 32 时逐个遍历全部节点，每个节点 1–2 次 ptrcall。
- 调用点（子代理报告）：`native/godottsx_runtime/backends/v8/v8_lifecycle_dispatch.cpp:1792-1795`，在每个外层 JS 回合进入时调用。

**修复要求**
- 按 32 个一块分块批量校验，全部通过后同样设置缓存；或者改为基于场景树变化的增量跟踪。
- 保持现有生命周期不变量和 test-probes 计数的语义。

**验收**
- 用 test-probes 构建：1000 个由 TS 创建且在树中的节点，其中 100 个有 Update。稳定运行时，`node_state_query_count` 每帧的增量不随节点数增长（若改用新指标，说明它的含义）。
- 全量 25 场景 × 40 轮非计时套件通过。

---

### P5 引擎读写 `@gdexport` 属性时做字符串比较（P2，已核实）

**位置**：`native/godottsx_runtime/godot/godottsx_script_instance.cpp:200-212`，每次 get/set 都把 StringName 转成 String，再按导出名逐个比较（子代理报告在 `:1741-1790`）。`get_property_list` 每次调用都重建（`:214-228`）。AnimationPlayer、Tween 写普通属性时也会走这条路径。

**修复要求**
- 实例化时预先算好导出属性的 StringName，用指针比较或 `HashMap<StringName, index>`。
- 属性列表按脚本缓存，热重载时失效。

**验收**：测试覆盖导出属性和非导出属性的 get/set，以及热重载后属性列表的更新；微基准比较修复前后 1e5 次 `Object.get` 的耗时。

---

### P6 快速向量桥：失败结果不缓存，Fast API 调用中创建句柄（P2，部分已核实）

**位置**
- `v8_fast_vector_bridge.cpp:263`：`required_argument_count != sig.argument_count` 时拒绝。
  - `Control.set_position` 带默认参数 `keep_offsets`，但 `scalarize-ts-vectors.cjs:289-290` 把它登记成快路径目标。
  - 结果是每次调用都先失败一次，再走普通路径。
  - 失败结果也不缓存（`:247-307`）。
- `v8_fast_vector_bridge.cpp:147`：在 Fast API 调用路径里用 `GetInternalField(1)` 创建 Local 句柄，周围没有 HandleScope。是否导致句柄累积需验证。

**修复要求**
- 失败结果按 (class, method) 缓存。
- 标量化器只登记必选参数个数与签名一致的 setter。
- 快路径里避免创建句柄（例如把 generation 存进对齐指针字段），或者显式开 HandleScope。

**验收**：循环 1e6 次写 `Control.position`，确认不再每次都先走失败的快路径（用计数或计时）；句柄数量不增长。

---

### 第 D 批（需另行确认，本轮默认不做）

- **P7 生成绑定的 Fast API 被整体关闭。** `v8_typed_bindings.cpp:13394-13398` 里 `v8_fast_api_enabled()` 直接返回 false，已编译的 6018 个 CFunction 都没有使用。先写设计说明：哪些方法可以放开（不重入 JS、不分配、错误行为等价）以及测试方案，审核通过后再按白名单实现。
- **P8 值类型返回值要回到 JS 构造。** Vector3 等返回值从 C++ 调 JS 构造函数（`v8_typed_bindings.cpp:7726-7738`）；Transform3D 等用 `Object::New` 加逐字段 `Set`（`:7921-7972`）。可以改为暂存 `Float64Array` 加 JS 垫片，方案要附带分配次数的测量。
- **P9 `parallelFor` 没有最小工作量阈值。** `v8_worker_pool.cpp:1399-1400` 里分块大小为 `max(64, n/16)`。加一个阈值，总工作量低于它时在主线程串行执行，并测量 fork/join 的开销。

---

## 4. 证据与工程

### E1 正式对比基准重跑（需要用户授权，D4）
- 最后一次正式对比是 `d6662409`（2026-11-28，93.289），之后的 52 个里程碑都没有重跑。
- 得到授权后，按状态文档里的原合同执行一次，不重试、不补样：
  ```
  node tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs --binding-profile=speed --typed-host-mode=public-gdextension
  ```
- shipping 构建从未正式测过。如果用户同时授权，再补一组 shipping 的测量。

### E2 性能数字要能复现，测试要能拦住变换错误
- 93.340 记录的数字（`10.1x`、`67.6x`、`2.7x`、冷启动 `490.45 ms → 45.48 ms`、堆 `44.65 MB → 3.65 MB`），在仓库里找不到产出它们的基准脚本。要么补上可复现的基准脚本，要么在状态文档里把这些数字标为"未验证"。
- `tests/full-stack-performance-optimizations-regression.cjs` 只打印耗时，没有性能断言。子代理还报告：它的"开发模式"运行用的是发版 bundle（约 `:349-354`），所以 `:413` 的 `deepEqual` 比较不出变换错误。请改成开发运行用未变换的 bundle，并加入 C1 那种"同一表达式两次引擎读取"的场景。

### E3 单体链接的可追溯性
- 目标文件缓存按修改时间选最新的完整 `config-*` 目录，不校验指纹（`tools/godottsx-aot/link-monolithic-native-runtime.cjs:192-212`），可能链进过期的目标文件。加上指纹校验。
- 重新链接出来的产物只返回 SHA256，不写 provenance（`:441-452`）。补写 provenance。
- 在 `doc/` 的用户文档里写明：使用 AOT 时，导出机器需要 MSVC 或 NDK，以及 Python。

### E4 shipping 构建的帧时间分布（只测量、只报告）
- 同一个场景，release 与 shipping 各测一次：N=100 和 N=1000 个节点，各运行 60 秒，报告帧时间的 p50、p95、p99、最大值，以及尖峰是否有周期。
- 背景：审查子代理报告 shipping 里有周期性检查，每 64 次触发一次较重的扫描，每帧触发 2–3 次，AOT 实例每次调用也会触发。审核者没有核实这一点。
- 不要改动相关代码，把测量结果交给用户决定。

### H1 杂项（需用户确认）
- **Android release 目录没有同步。**
  - `godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release/{arm64,x86_64}/libgodottsx_runtime.so` 是 93.340 的构建（`0d36b44b` / `6d1d3030`）。
  - `release-v8` 目录是 93.342（`4e888e1a` / `cd7d6541`）。
  - 演示工程的 `.gdextension` 在 Android 的 debug 和 release 导出都加载 `android/release`。
  - Windows 的 `release`、`debug` 与 `release-v8` 是同一个文件。先确认 Android 也应采用同样的对应关系，再复制并核对哈希。
- **根目录的 `dbg.obj`、`rfc.obj`、`test.obj`。** 它们是 12-08 上午留下的编译中间文件，没被 `.gitignore` 覆盖（规则只有 `native/**/*.obj`）。经用户确认后删除，可以再加一条 `/*.obj` 忽略规则。

---

## 5. 门禁清单

**每个批次都要跑**
```
npm run check
npm run test:zero-constraint-optimizations
npm run test:full-stack-performance-optimizations
npm run test:breakthrough-trifecta
npm run test:developer-guide-patterns
npm run test:cross-platform-multithreading
npm run test:v8-multithreading
npm run test:high-performance-path-gates
npm run test:windows-v8-active-route
npm run test:windows-v8-commercial-security
npm run test:project-doc-status
npm run test:source-chinese-readability
```

**改了原生代码后加跑**
```
npm run build:native-runtime-windows-release-v8
node tools/native-runtime-build-toolchain/build-windows-v8.cjs --binding-profile=speed
npm run build:native-runtime-windows-shipping-v8
npm run test:v8-speed-correctness
npm test
npm run test:mobile-shipping-and-jsc
```
- 如果动到 Android 或 Web 的产物：`npm run build:native-runtime-android-release-v8`、`npm run build:native-runtime-android-release-v8-speed`、`npm run build:native-runtime-web-release`，再跑 `npm run test:cross-platform-stage`。
- 重编后同步全部受影响产物的 provenance，并在交付报告里列出新的哈希。

---

## 6. 交付报告格式（每个批次一份）

1. 提交列表。
2. 逐项说明：
   - 状态：已修复 / 不成立 / 推迟；
   - 改动了哪些文件；
   - 新增了哪些测试；
   - 测试命令和输出摘录（先失败、后通过）；
   - 修复前后的测量数字和测量方法（凡是验收里要求了数字的）。
3. 与本工单不一致的地方，以及原因。
4. 重编了原生代码的，列出新产物的哈希和 provenance 文件，以及 `windows-v8-runtime-status.md` 新增条目的位置。
5. 没跑的门禁，以及原因。

---

## 7. 本工单不覆盖的范围

启动流程和商业保护子系统（字节码加载、V8 启动标志、混淆对 JIT 的影响）的审查被安全过滤中断，没有完成。本工单不包含这部分，执行者也不要自行扩展到这部分。
