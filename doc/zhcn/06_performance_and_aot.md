# 性能优化、`defineStruct` 与 `ts2cpp` 原生编译

在绝大多数 UI、状态机与常规游戏逻辑中，直接按标准 TypeScript 编写即可获得充裕的帧率。针对密集数学运算、海量实体管理与重度算法场景，本文介绍 GodotTSX 的自动优化机制、内存布局工具与静态编译规范。

完整的可运行代码可参考示例目录 [`sample-game/high-performance-patterns/`](../../sample-game/high-performance-patterns/README.md)。

---

## 1. 编译器自动零分配优化（无需修改业务写法）

在编写常规业务脚本时，构建管线会自动对局部向量运算执行静态逃逸分析与标量拆解，开发者**无需手动维护向量对象池**：

```ts
_process(dt: number): void {
  // 局部读取与链式计算：未向函数外逃逸，编译后拆解为局部标量并走原生快速通道，全程 0 次堆分配
  const current = this.owner.position;
  const target = this.followNode.position;
  const step = target.sub(current).normalized().scale(this.speed * dt);
  this.owner.position = current.add(step);

  // 将坐标存入数组或返回给外部长期持有：发生逃逸，编译器自动保留独立的真实 Vector3 实例，避免引用串改
  this.pathHistory.push(this.owner.getPosition());
}
```

---

## 2. 紧凑连续内存结构体（`defineStruct`）

当场景中存在数千至数万个同类数据实体（如弹幕、RTS 单位状态、ECS 组件、帧同步快照）时，若使用普通 JS 对象数组 `Array<{ x: number, y: number }>`，会产生较高的内存碎片与垃圾回收扫描开销。

使用 `defineStruct` 可以在单块连续的 `ArrayBuffer` 或 `SharedArrayBuffer` 上定义类型安全的紧凑结构体数组：

```ts
import { defineStruct } from "godottsx/godot";

// 1. 声明结构体内存布局（自动按字段字节宽度自然对齐）
export const ProjectileStruct = defineStruct({
  x: "f32",
  y: "f32",
  vx: "f32",
  vy: "f32",
  hp: "i32",
  team: "u8",
});

// 2. 一次性分配 10,000 个实体的连续内存（传入 { shared: true } 可供多线程直接共享）
const projectiles = ProjectileStruct.allocate(10000, { shared: true });

// 3. 使用游标遍历更新（局部不逃逸游标在编译期自动内联为底层 TypedArray 直接下标读写，0 GC）
export function updateProjectiles(dt: number): number {
  const c = projectiles.cursor(0);
  let active = 0;
  for (let i = 0; i < projectiles.length; i++) {
    c.bind(i);
    if (c.hp <= 0) continue;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    active++;
  }
  return active;
}
```

### `defineStruct` 核心接口速查

| 接口 / 属性 | 说明 |
| :--- | :--- |
| `defineStruct(schema)` | 定义结构体类型，字段支持 `"f32" \| "f64" \| "i32" \| "u32" \| "i16" \| "u16" \| "i8" \| "u8"` |
| `Struct.allocate(count, { shared? })` | 分配容纳 `count` 个元素的连续内存视图（`shared: true` 底层分配 `SharedArrayBuffer`） |
| `Struct.over(source, count?, byteOffset?)` | 在已有的 `ArrayBuffer`、`SharedArrayBuffer` 或 `TypedArray` 上零拷贝创建结构体视图 |
| `view.cursor(initialIndex?)` | 创建轻量级游标对象，配合 `c.bind(i)` 在循环中以对象属性语法读写元素 |
| `view.getField(i, field)` / `setField(i, field, v)` | 按元素索引和字段名随机读取或修改单个字段 |
| `view.copyElement(dstIdx, srcView, srcIdx)` | 按整块字节步长直接复制单个结构体元素 |
| `packedArray.toSharedTypedArray()` | 获取 Godot 原生 `Packed*Array` 底层连续内存视图，避免跨语言数组拷贝 |

---

## 3. 纯数值模块静态编译（`ts2cpp` Auto-AOT）

使用 AOT 导出时，导出机需要 Python 和项目使用的 SCons。Windows 目标需要 MSVC x64 C++ 工具链和 Windows SDK，Android 目标需要 Android NDK。单体链接器会核对基础运行库的 provenance 和 SCons 记录的目标文件指纹。使用预编译运行库目标文件完成链接后，可在工程的 `.godottsx/aot-provenance/` 下按最终 DLL 或 SO 的 SHA256 查到基础运行库、目标文件和生成的 C++ 源码指纹。

对于不依赖引擎节点的纯计算函数（如寻路核心、物理场迭代、伤害结算公式、校验哈希），GodotTSX 支持在发布构建时将其直接转译为 **C++20** 并编译为目标平台的原生机器码（Windows / Android / iOS 原生二进制，Web / 小游戏编译为 WebAssembly SIMD）。

### 3.1 支持的语法与类型范围

| 维度 | 支持范围 | 不支持范围（应留在普通业务脚本中） |
| :--- | :--- | :--- |
| **文件顶层结构** | 顶层同步 `export function`、文件内私有辅助 `function`、`type` / `interface`、非导出常量 | `class` 声明（包括纯 `static` 方法的工具类）、`async / await`、导入外部业务模块（仅导入 `Vector2` / `Vector3` 做局部计算除外） |
| **参数与返回值** | `number`、`boolean`、`string`、`void`、`Float32Array`、`Float64Array`、`Int32Array`、`Uint32Array`、`Uint8Array`、`number[]` | Godot 节点/资源引用、自定义类实例、普通对象字面量 `{ a: 1 }`、函数回调 |
| **函数体内部** | 算术与位运算、`if/else`、`for/while/do-while`、`switch`、标准 `Math.*` 函数、局部 `Vector2`/`Vector3` 运算、同文件函数调用 | 调用引擎 API、闭包捕获、`Map` / `Set`、`try / catch`、`console.log` |

### 3.2 模块组织方式（推荐写法对照）

由于静态编译要求模块顶层直接导出纯函数，如果团队习惯以 `DamageFormula.calc(...)` 这样的静态类点号风格调用工具方法，只需使用标准 TypeScript 的 `import * as` 命名空间导入即可保持完全一致的调用体验：

```ts
// ❌ 不支持进入 ts2cpp AOT 的写法：外层包裹了 export class
export class DamageFormula {
  private static clampMin(v: number): number {
    return v < 1 ? 1 : v;
  }
  public static calcHit(atk: number, armor: number, crit: number): number {
    return DamageFormula.clampMin((atk - armor * 0.6) * crit);
  }
}
```

```ts
// scripts/kernels/damage_formula.ts
export function applyHits(hp: Float64Array, attack: number, armor: Float64Array): void {
  for (let i = 0; i < hp.length; i++) {
    const damage = (attack - armor[i] * 0.6);
    hp[i] -= Math.max(1, damage);
  }
}
```

```ts
// 调用处：使用 import * as 聚合导入，调用代码与静态类写法完全相同
import * as DamageFormula from "./kernels/damage_formula";

DamageFormula.applyHits(new Float64Array([100, 200]), 50, new Float64Array([20, 80]));
```

### 3.3 自动识别与显式强校验两种模式

1. **普通 `.ts` 文件（自动识别模式）**
   编译器按模块选择。每个导出函数都须包含循环，或作为 SDK 的 `parallelFor`、`runTaskAsync` 内核传入，并满足纯函数编译条件。模块中有其他短函数导出时，整个模块保留在脚本管线。
2. **`*.aot.ts` 后缀或首行 `// @godottsx-aot` 注释（显式强校验模式）**
   逐实体调用的短函数应留在 V8。仅在需要原生代码保护时对它显式标记，将符合编译条件的函数放入 AOT。Windows speed 实测中，`computeHitDamage` 调用 100 万次的中位耗时为 V8 13 ms、AOT 276 ms。开发阶段仍按普通 TypeScript 运行并支持热重载。Windows 和 Android V8 导出遇到无法精确翻译或无法编译、链接的模块时，将该模块保留为 V8 字节码，并在项目的 `.godottsx/aot-audit-report.json` 中记录原因。

   Windows 和 Android V8 的 `@gdclass` 默认以字节码运行。需要验证某个项目的类晋升时，可在导出命令中加入 `--gdclass-aot` 并查看同一份审计报告。

   Web 侧模块和小游戏独立 Wasm 构建也会保留失败模块的 JavaScript 实现，其他合格模块继续编译。源目录下的 `.godottsx/aot-audit-web.json` 和 `.godottsx/aot-audit-minigame.json` 分别记录最终晋升模块和回退原因。

---

## 4. 关键工作负载实测参考

以下为同一台 Windows x64 设备上，基于官方 **Godot 4.6.2** 对等场景与官方 **Godot 4.6.2 `.NET`（C# RyuJIT）** 的代表性热路径耗时对照：

| 测试场景 | GodotTSX (TypeScript) | Godot 4.6.2 `.NET` (C#) | 说明 |
| :--- | :--- | :--- | :--- |
| **`Node3D` 坐标读写往返 × 200,000 次** | `~26.5 ms` | `~29.3 ms` | 局部 `Vector3` 逃逸消除 + V8 Fast API 原生快速通道 |
| **连续结构体遍历更新（10k 实体 × 多步）** | `~13.3 ms`（`defineStruct`） | 与裸 `Float32Array`（`~13.4 ms`）同级 | 编译期游标静默内联，0 次对象分配 |
| **密集纯数值核函数（物理场 / 弹幕步进）** | 原生 C++20 机器码级别 | RyuJIT 机器码级别 | `*.aot.ts` 经 `ts2cpp` 直接编译为原生二进制 |

---

## 5. 性能优化最佳实践小结

- ✅ **推荐做法**：
  - 高频循环内直接读写 `this.owner.position` 并串联 `.add()` / `.sub()` / `.scale()`，保持中间结果不逃逸；
  - 大规模同构实体状态统一放入 `defineStruct` 连续缓冲区，使用函数内局部 `view.cursor(0)` 遍历；
  - 核心数值算法独立拆分为 `*.aot.ts` 纯函数模块，重度数组迭代进一步结合[`parallelFor` 多核并行](./07_multithreading.md)。
- ❌ **避免做法**：
  - 不要在 `_process` 每帧循环内反复创建 `{ x, y }` 普通对象字面量或 `Array.prototype.map/filter` 临时闭包数组；
  - 不要在 `*.aot.ts` 中外包 `export class` 或混入节点引用操作。

---

## 6. 更新 V8 标量查询的引擎依据

升级 Godot 时，先同步官方的 `godot-js-bridge-demo/extension_api.json`，再从同一版本的 Godot Git 源码中提取无参数标量查询的证据。在仓库根目录运行以下命令。

```powershell
python -m pip install tree-sitter==0.25.2 tree-sitter-cpp==0.23.4
python tools/generate-godot-typed-bindings/extract-fast-api-evidence.py --godot-source <Godot源码目录> --revision 4.6.2-stable
node tests/v8-query-evidence-regression.cjs
npm run generate:godot-typed-bindings
```

将 `tools/generate-godot-typed-bindings/fast-api-evidence.json` 一起提交。审核时可按其中的 commit、文件及行号核对每个方法的实现、字段和绑定。平时运行 `npm test` 只需仓库中的元数据。

Windows 的 compact、speed 在 release 和 shipping 中都默认关闭这条快路径。四组实测中，没有一组同时满足热循环提速、调用点前 100 次耗时持平或下降、千节点帧间隔持平或下降三个条件。对照测量可以在启动前设置 `GODOTTSX_V8_FAST_API=0` 或 `1`。启用时仍会逐项核对准入名单和当前引擎的 MethodBind。[逐构建测量结果](../../fix-batch-d-admission-2026-12-10.md#p7-发行库实测)

例如，开启实验后，热循环中的 `body.isFloorStopOnSlopeEnabled()` 可以命中原生方法快路径。按 SDK 声明区分原生方法和属性辅助函数。当前版本中 `node.processPriority` 与 `node.getProcessPriority()` 读取属性，`node.getProcessPriority2()` 调用 Godot 的 `get_process_priority` 方法。

上一篇：[断点调试与热重载（HMR）](./05_debugging_and_hmr.md) ｜ 下一篇：[多线程与零拷贝并发](./07_multithreading.md)
