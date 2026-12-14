# `TS2CPP v2` 业务类与跨模块机器码编译规范（防逆向与零 GC 指南）

[English](../en/10_ts2cpp_v2_gdclass_guide.md) | **简体中文**

除了将独立纯数学计算文件（`*.aot.ts`）编译为多线程核函数（详见 [06. 性能优化、`defineStruct` 与 `ts2cpp`](./06_performance_and_aot.md)）之外，GodotTSX 内置了面向完整游戏业务架构的 **`TS2CPP v2`（IL2CPP 级混合编译器）**。

在开启 `--gdclass-aot`（Windows / Android 导出可选开启，**HarmonyOS NEXT 鸿蒙原生导出默认全量开启**）时，构建管线会自动通过 TypeScript `TypeChecker` 扫描全项目源码：
- **凡是 100% 静态强类型、不含 `any` 与动态反射的 `@gdclass` 组件类及跨文件辅助模块**，会自动转译为原生 **C++20** 并直接链接进运行时动态库（`.dll` / `.so`）成为无符号机器码；
- **包含动态语法（如 `JSON.parse` 动态对象、`any`、复杂第三方 `npm` 库）的脚本**，无需手动拆分工程，自动平滑回退至加密字节码（V8 `.v8bc` / 鸿蒙 `JSVM` code cache），且**原生机器码类与动态字节码类支持同场景无缝混用与在线热更覆写**。

---

## 1. 为什么 `TS2CPP v2` 能大幅抬高 AI 时代逆向门槛

传统脚本加密（即便采用无源码字节码）一旦被攻击者 hook 虚拟机加载点或提取常量池，大模型仍可根据保留的引擎类名与方法名字符串快速还原业务逻辑。`TS2CPP v2` 从四个物理层面消除语义线索：

1. **业务逻辑直接坍缩为 C++20 原生机器码**：符合强类型规范的 `@gdclass` 组件不再生成任何 JS 字节码，全部编译为平台原生指令（x86_64 / ARM64），零 GC 分配。
2. **`.rdata` 零明文引擎 API 字符串 + 单包随机洗牌裸 `ptrcall` 槽位**：生成的 C++ 代码不走常规可读名称查找，而是通过每包独立随机种子打乱的整数槽位表（`engine_ptrcall.hpp`）直接发起 `GDExtensionMethodBindPtr` 裸指针调用，ClassDB 类名与方法名在编译期全量异或加密，二进制只读数据段（`.rdata`）中不存在明文引擎方法名。
3. **多编译单元（Multi-TU）分片与链接器函数地址物理洗牌**：业务生成的 C++ 函数被拆分至多个编译单元，并通过 MSVC `/Gy` + `/ORDER`（Windows）与 LLVM Clang `--symbol-ordering-file`（Android / HarmonyOS NEXT）将业务函数与引擎运行时数万个底层函数在 `.text` 代码段中随机交错混排，彻底消灭“连续地址区间即业务逻辑”的逆向靶标。
4. **保留热更新逃生舱**：运行时内置热更版本覆写门禁——当线上 `HotUpdate` 下发了某个类的热修补丁包（`.jse`）时，引擎会自动将对应节点实例切回热更字节码逻辑，兼顾原生机器码防护与线上紧急修 Bug 能力。

---

## 2. `TS2CPP v2` 支持的强类型语法矩阵

团队成员在日常编写业务 TS 代码时，遵循以下强类型规范即可让脚本 **100% 自动晋升为 C++20 机器码**：

| 语法类别 | ✅ 可直接进 C++20 机器码的写法 | ❌ 触发回退至字节码的动态写法 |
| :--- | :--- | :--- |
| **类型注解** | 所有成员变量、函数参数、返回值、空集合均显式标注具体类型（如 `hp: number = 100`、`targets: Node3D[] = []`） | 显式或隐式 `any`、`unknown`、未定型空数组 `const arr = []`、动态增删对象属性 `obj[dynamicKey]` |
| **`@gdclass` 组件** | `extends GodotBehaviour<T>`、`@gdexport` 导出属性、`_ready` / `_process` / `_physics_process` / `_input` 生命周期、强类型成员方法 | 自定义复杂 JS `constructor` 副作用、运行时篡改 `prototype`、`eval` / `new Function` |
| **跨文件辅助模块** | 跨文件 `import` 强类型 `enum`、顶层 `const` 数值/字符串常量、强类型工具 `export function`、**纯数据/状态 `export class`（自动映射为 `std::shared_ptr<T>` 零 GC 原生对象）** | 导入含动态反射的第三方 `npm` 包、`export default` 匿名动态字面量 |
| **泛型容器** | `Array<T>`（`push`/`pop`/`length`/下标访问/`for...of`）、`Map<K, V>`（`set`/`has`/`delete`/`clear`/`size` 及 **`map.get(k) ?? defaultVal`**）、`Set<T>`（`add`/`has`/`delete`/`clear`/`size`） | `WeakMap`、`Proxy`、`Reflect`、`Object.keys/entries` 动态遍历任意字典 |
| **Godot 值类型与单例** | `Vector2` / `Vector3` / `Color` 构造、静态常量（`ZERO`/`ONE`/`UP` 等）与全套几何方法（`add`/`sub`/`lerp`/`dot`/`cross`/`distanceTo`/`normalized` 等）；`Time`、`Input`、`Engine` 常用静态单例调用 | 将引擎对象塞入无类型字面量字典混合传递 |
| **控制流** | `if / else`、三元表达式、`for`、`for...of`、`while`、`do...while`、`switch / case`、`Math.*` 标准数学库 | 捕获并修改外部可变局部变量的复杂异步闭包、`async / await` 状态机 |

---

## 3. 强类型业务代码标准范例（跨模块 100% 进 C++20）

### 3.1 跨文件强类型数据类与枚举（`scripts/combat/CombatTypes.ts`）
```ts
export enum ElementType {
  Physical = 0,
  Fire = 1,
  Ice = 2,
}

export const MAX_COMBO_STACKS: number = 5;

// 纯强类型数据类：TS2CPP v2 自动编译为 C++20 struct + std::shared_ptr，零 V8 堆分配
export class BuffState {
  id: number = 0;
  remainSec: number = 0;
  multiplier: number = 1.0;

  constructor(id: number, remainSec: number, multiplier: number) {
    this.id = id;
    this.remainSec = remainSec;
    this.multiplier = multiplier;
  }

  tick(dt: number): boolean {
    this.remainSec -= dt;
    return this.remainSec > 0;
  }
}

export function calcElementMultiplier(elem: ElementType, stacks: number): number {
  switch (elem) {
    case ElementType.Fire:
      return 1.0 + Math.min(stacks, MAX_COMBO_STACKS) * 0.15;
    case ElementType.Ice:
      return 1.0 + Math.min(stacks, MAX_COMBO_STACKS) * 0.1;
    default:
      return 1.0;
  }
}
```

### 3.2 挂载在场景节点上的组件类（`scripts/combat/HeroCombatController.ts`）
```ts
import { GodotBehaviour, Node3D, Vector3, Input, gdclass, gdexport } from "godottsx/godot";
import { BuffState, ElementType, calcElementMultiplier } from "./CombatTypes";

@gdclass({ name: "HeroCombatController", base: "Node3D" })
export class HeroCombatController extends GodotBehaviour<Node3D> {
  @gdexport({ type: "float", min: 1, max: 500, step: 1 })
  moveSpeed: number = 12.0;

  private cooldowns: Map<number, number> = new Map<number, number>();
  private activeBuffs: BuffState[] = [];
  private comboCount: number = 0;

  _ready(): void {
    this.cooldowns.set(1, 0.0);
    this.activeBuffs.push(new BuffState(101, 10.0, 1.25));
  }

  _process(delta: number): void {
    // 1. Map 读取配合 ?? 默认值自动解包为原生 C++ 值类型，零可空装箱开销
    const cdLeft: number = this.cooldowns.get(1) ?? 0.0;
    if (cdLeft > 0.0) {
      this.cooldowns.set(1, Math.max(0.0, cdLeft - delta));
    }

    // 2. 遍历更新跨文件强类型辅助类
    for (const buff of this.activeBuffs) {
      if (buff.tick(delta)) {
        const bonus: number = calcElementMultiplier(ElementType.Fire, this.comboCount) * buff.multiplier;
        void bonus;
      }
    }

    // 3. Input 单例与 Vector3 零分配位移
    if (Input.isActionPressed("ui_right")) {
      const pos: Vector3 = this.owner.position;
      this.owner.position = pos.add(new Vector3(this.moveSpeed * delta, 0, 0));
    }
  }
}
```

---

## 4. 使用构建期动态语法审计报告（`aot-dynamic-audit.md`）持续提升机器码覆盖率

每次执行带 `--gdclass-aot` 的正式导出（或在 **GodotTSX 构建与全平台发布中心** 勾选 **`启用 TS2CPP v2 强类型脚本转 C++20 机器码`**，以及执行 `prepare-ohos` 鸿蒙原生构建）时，编译器会自动在项目 `.godottsx/` 目录下生成两份审计报告：

- `.godottsx/aot-dynamic-audit.md`（人类可读 Markdown 报告）
- `.godottsx/aot-audit-report.json`（CI 机器可读 JSON 报告）

报告包含：
1. **全项目代码行（LOC）原生机器码覆盖率百分比**（已进 C++20 的 `@gdclass` + 跨模块辅助文件行数占比）；
2. **高性价比改写推荐表（Quick-Win Rewrite Priority）**：将那些“仅因 1~2 处未标类型的空数组或局部 `any` 而回退到字节码”的大体量核心脚本排在最前面，精确给出文件名、行号与改写建议，方便技术负责人按优先级决定哪些核心玩法模块需要消除动态写法。

---

上一篇：[常见问题（FAQ）与 CLI 命令参考](./09_faq_and_cli.md) ｜ 相关章节：[多平台打包、裁剪与热更新](./08_build_and_hotupdate.md) ｜ 返回首页：[文档总目录](../README.md)
