# Registry-first 对象构造模型实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 Godot 类的 `new/free/wrap` 对象模型严格以真实 Godot API registry 的 `isInstantiable` / `isAbstract` 为准，避免不可实例化类被任何生成入口误暴露为公开 `new Class()`。

**Architecture:** 生成器在 `buildExposedClasses()` 保留 registry 的构造元数据，`isConstructibleClass()` 直接读取 class metadata，并继续叠加 singleton 与 profile nonConstructible 约束。TS facade 对不可构造类只允许 protected handle-wrapper constructor，运行时无 handle 调用会抛错；C++ native constructor 注册和 object-model manifest 使用同一判断函数。

**Tech Stack:** Node.js CJS 生成器、TypeScript generated facade、Godot GDExtension C++ generated binding、mini-game typed object-model manifest。

---

## Task 1: RED 门禁

**Files:**
- Create: `tests/godot-typed-object-constructor-model-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写行为测试**

测试创建最小 legacy exposure fixture：

```js
const api = {
  classes: [
    { name: "Node", isInstantiable: true, methods: [], properties: [], signals: [] },
    { name: "AbstractBase", isInstantiable: false, methods: [], properties: [], signals: [] }
  ]
};
```

断言 `Node` 公开 `constructor()`，`AbstractBase` 的 object-model manifest 为 `constructible=false`，TS declaration 为 `protected constructor(...)`，C++ 产物不出现 `jsb_typed_construct_AbstractBase`、`memnew(AbstractBase)` 和 `register_constructor(JSB_CLASS_ABSTRACTBASE`。

- [ ] **Step 2: 跑 RED**

Run:

```powershell
node tests/godot-typed-object-constructor-model-regression.cjs
```

Expected: FAIL，当前 legacy exposure 入口会把 `isInstantiable=false` 的类误判为可构造。

## Task 2: 生成器修正

**Files:**
- Modify: `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`

- [ ] **Step 1: 保留 registry 构造元数据**

`buildExposedClasses()` 返回每个 class 时加入：

```js
isAbstract: apiClass.isAbstract === true,
isInstantiable: apiClass.isInstantiable !== false,
isRefcounted: apiClass.isRefcounted === true,
apiType: apiClass.apiType || null
```

- [ ] **Step 2: registry-first 判断 constructible**

`isConstructibleClass()` 必须同时满足：

```js
cls.isInstantiable !== false &&
cls.isAbstract !== true &&
!isSingletonClass(cls, singletonNames) &&
!nonConstructibleNames.has(cls.name)
```

- [ ] **Step 3: TS facade/declaration 构造可见性统一**

生成 TS class 时，非 constructible 类使用 protected constructor，且 `objectHandle` 必须存在；没有 handle 时抛出明确错误。constructible 类保持 `constructor()` 公开入口。

## Task 3: 生成物和聚合门禁

**Files:**
- Regenerate: `js-core/generated/godot.typed.generated.ts`
- Regenerate: `js-core/generated/godot.typed.generated.d.ts`
- Regenerate: `native/jsbradge_runtime/generated/godot_typed_bindings.h`
- Regenerate: `native/jsbradge_runtime/generated/godot_typed_bindings.cpp`
- Regenerate: `mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json`
- Regenerate: `.generated/godot-typed-bindings/*`
- Modify: `docs/project/full-commercial-framework-final-audit.md`

- [ ] **Step 1: 跑 GREEN**

Run:

```powershell
npm.cmd run test:godot-typed-object-constructor-model
```

Expected: PASS。

- [ ] **Step 2: 跑相关聚合门禁**

Run:

```powershell
npm.cmd run test:godot-ts-native-object-constructor
npm.cmd run test:godot-ts-direct-object-model
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: 全部 PASS。

- [ ] **Step 3: 提交推送**

Run:

```powershell
git add .
git commit -m "fix: enforce registry-first object constructors"
git push
```
