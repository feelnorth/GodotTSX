# JsBradge 编辑器工作流、VS Code 真断点与扩展指南

基于**官方原版 Godot 4.6.2 编辑器 + 公开 GDExtension（`JsBradge`）**，无需重新编译 Godot 编辑器源码。

---

## 一、原生方式新建与挂载 `.ts` 脚本（零样板）

就像在 Godot 中新建并挂载 GDScript 一样：

1. **在左侧文件系统新建**：在 Godot `文件系统` 面板任意文件夹上**右键 -> 新建 -> 脚本（Script）**（或在场景节点上点击右上角**附加脚本**按钮），在 `Language` 下拉框选择 **`JsBradgeTS`**，模板选择 `Default`、`Tool (@gdtool)` 或 `Empty`，输入路径如 `res://scripts/ts/PlayerController.ts` 点击创建即可自动生成零样板 `.ts` 文件。
2. **直接拖拽挂载**：直接把左侧文件系统中的 `.ts` 文件拖进右侧 **检查器（Inspector）-> `Script`** 槽位即可绑定，节点基类会自动识别（默认按 `@gdclass({ base })` 匹配），所有 `@gdexport` 属性会直接出现在 Inspector 上供策划/开发可视化调节。

直接用标准 TypeScript 类搭配 `@gdclass` / `@gdexport` / `@gdtool` / `@gdsignal` 装饰器即可完成绑定、信号声明与属性导出：

```ts
import { GodotBehaviour, gdclass, gdexport, gdsignal, Vector2, Color } from "jsbradge/godot";

@gdclass({ name: "PlayerController", base: "CharacterBody2D" })
@gdsignal("onDamaged", ["amount:int", "source:string"])
export class PlayerController extends GodotBehaviour {
  @gdexport({ type: "float", min: 0, max: 600, step: 5 })
  speed = 220;

  @gdexport("Vector2")
  spawnOffset = new Vector2(16, -8);

  @gdexport("Color")
  tint = new Color(1, 1, 1, 1);

  @gdexport("PackedScene")
  projectileScene: unknown = null;

  @gdexport({ type: "int", hint: "enum", hintString: "Idle,Move,Attack" })
  initialState = 0;

  Start(): void {
    // Inspector 中配置好的 speed / spawnOffset / tint / projectileScene 会在 Start() 前自动注入 this
    this.emitSignal("onDamaged", 10, "trap");
  }

  Update(delta: number): void {
    void delta;
  }
}
```

- **信号与直跳 VS Code**：类级 `@gdsignal("name", ["arg:type"])` 与字段级 `@gdsignal` 会直接暴露在 Godot `节点 -> 信号` 面板并支持可视化连线；在编辑器**双击 `.ts` 文件**将通过 `code -g <abs_path>:<line>:<col>` 直接跳转到 VS Code 精确行列。
- **生命周期自动推导**：未在 `@gdclass({ lifecycle: [...] })` 中显式指定时，按类中实际定义的 `Start` / `Update` / `PhysicsUpdate` / `OnInput` / `OnDestroy` 自动推导挂载。
- **支持拖拽/Inspector 编辑的类型**：`float`/`number`、`int`、`bool`/`boolean`、`string`、`StringName`、`NodePath`（含有效节点类型过滤）、`Vector2`/`Vector2i`/`Vector3`/`Vector3i`/`Vector4`、`Color`、`Rect2`/`Rect2i`、`Array`、`Dictionary`、`enum(...)` 下拉、`range(min,max,step)` 滑条、`multiline`、`file(...)` 以及 `PackedScene` / `Texture2D` 等 Godot `Resource` 拖拽框。
- **零节点全局虚拟机托管**：V8 运行时由 `JsBradgeScriptLanguage`（`ScriptLanguageExtension`）在引擎语言层全局常驻托管（`_frame()` 驱动定时器/CDP/HMR，`_finish()` 退出释放），**任何新建场景无需手动摆放 `JsBradgeRuntime` 节点或配置 Autoload**，挂上 `.ts` 按 `F5` / `F6` 直接运行，跨场景切换不销毁虚拟机。

---

## 二、统一命令行与分阶段增量编译（对标 Cocos Creator）

`jsbradge-cli` 将**开发预览期（单文件 1:1 极速增量编译）**与**发布导出期（全量合并压缩单包）**明确分离，大型项目改动单个脚本也不会全量重打包：

- **开发/预览阶段（默认 `bundle`）**：采用 `bundle/.incremental-cache.json` + `.sdk-stamp.json` 时间戳与大小双校验，将 `scripts/**/*.ts` 与 `scenes/**/*.ts` 1:1 独立编译为 `bundle/<rel>.js` + `.js.map`。修改 1 个 `.ts` 脚本时**仅重编该 1 个文件**（未改动脚本与 SDK 0ms 跳过），同时保留模块级独立 SourceMap 供 VS Code 与内置调试器精准命中断点。
- **发布/导出阶段（`bundle --release --minify`）**：仅在正式出包或小游戏导出时，将所有业务模块合并压缩为单一 `bundle/entry.js`。

```bash
# 1. 新项目接入（部署运行时二进制、JsBradge Studio 编辑器插件、SDK、tsconfig.json 与 VS Code launch.json）
npm run jsbradge -- init --project E:/path/to/your_game --profile compact

# 2. 开发期：单文件 1:1 极速增量编译（仅重编改动 .ts，生成独立 .js.map）
npm run jsbradge -- bundle --project E:/path/to/your_game --sourcemap --watch

# 3. 发布期：合并压缩为单一生产级 bundle/entry.js
npm run jsbradge -- bundle --project E:/path/to/your_game --release --minify

# 4. 升级已有项目底座（安全覆盖 addons/ 与 libs/jsbradge/，补齐 tsconfig.json 与 launch.json outFiles）
npm run jsbradge -- upgrade --project E:/path/to/your_game --profile compact
```

---

## 三、像 Unity / Cocos Creator 一样的一键断点调试（VS Code 或 Godot 内置面板任选）

V8 后端内置标准 HTTP（`/json/list`、`/json/version`）与 RFC 6455 WebSocket 调试服务（非调试/Release 模式默认零开启开销，编辑器启动游戏默认自动监听 `9229`）：

1. **方式一：直接在 VS Code 按 F5 一键启动并断点调试（推荐）**
   - 在 Godot 左侧文件系统**双击任意 `.ts` 文件**，将直接用 `Code.exe` 打开整个项目工作区并定位到对应行列（同时自动写入 `.vscode/launch.json`）。
   - 在 VS Code 的 `.ts` 代码行号左侧打红点断点，直接按 **`F5`**（默认第一项 **`Launch Godot & Debug TS (F5)`**）即可自动拉起 Godot 游戏并首帧连接断点；若游戏已在 Godot 中通过 `F5` 运行，也可在 VS Code 选 **`Attach JsBradge V8 (9229)`** 直接附加。
2. **方式二：直接在 Godot 编辑器内点击行号打断点调试（无需切出编辑器）**
   - 打开底部 **`JsBradge Studio -> 源码与 CDP 调试`** 面板：顶部选好 `.ts` 脚本，直接在代码左侧行号点击打上**红点断点**，再点击工具栏 **`▶ 断点运行游戏`**（或对已运行的游戏点击 **`连接运行中游戏`**）。
   - 命中断点时编辑器内置代码视图会自动跳转到对应 `.ts` 源码行并显示**黄色当前执行箭头**，右侧实时展示 **`调用栈`**、**`this` 与局部变量**，支持 **`继续` / `单步跳过` / `单步进入` / `单步跳出`** 与下方表达式回车求值。
3. **单模块无感热重载（CommonJS `re-require` HMR）**：底部 **`TS 构建与监听`** 提供 **`F5 运行自动开启 CDP 9229 断点`**、**`双击 .ts 直接用 VS Code 打开`** 与 **`运行中自动热重载 (HMR)`** 三个持久化开关（默认全部开启）。游戏运行中在 VS Code 修改任意 `.ts` 按 `Ctrl+S` 后，后台仅增量编译被改动的单个 `.js` 模块，并在当前存活 V8 上下文内自动清除该模块 CommonJS 缓存重新 `require`、原地替换已挂载实例的类原型方法——**无需编写任何 `OnReload()` 钩子，不重跑 `Start()`，不丢失运行中内存变量（如当前得分/血量），也不断开 VS Code 的 `F5` 断点调试连接**（语法报错时自动回滚保留原模块缓存）。
4. **Android 真机联调**：连接 USB 后执行 `adb forward tcp:9229 tcp:9229`，VS Code 同样可以直接打断点调试手机上的 TS 代码。

---

## 四、可视化引擎裁剪与防裁坏体检（`JsBradge Studio`）

在 Godot 底部面板 **`JsBradge Studio -> 引擎裁剪与导出`** 页签（对应配置文件 `res://jsbradge.trim.json`）：

1. **选择预设或自定义勾选**：可在 `full-3d`、`2d-standard`、`2d-ultra`（2D 极致小包 `<3 MB` 装入主包）间切换或自由勾选禁用 `3D`、物理、导航、`FreeType/TextServerFB`、`Ogg/MP3`、`mbedTLS`、`GDScript` 等模块，顶部实时估算 `.wasm.br` 体积。
2. **防裁坏体检（`trim-scan`）**：点击 **`运行防裁坏体检`**，静态扫描全项目 `.tscn` / `.tres` / `.ts` / `.gd` / 音频资产引用；若已关闭模块仍在场景或脚本中被引用，将精确报错定位文件。
3. **生成与构建**：点击 **`生成 custom.py`** 或执行：
   ```bash
   node tools/godot-web-minigame-template/build-web-minigame-engine-template.cjs --mode=static --trim-config=/path/to/jsbradge.trim.json
   ```

---

## 五、TypeScript 编写 `@tool` 脚本与编辑器插件

### 1. `@gdtool` 编辑器实时脚本

在类上添加 `@gdtool`（或在新建 `JsBradgeTS` 脚本时直接选择 `Tool (@gdtool)` 模板）后，`JsBradgeScript::_is_tool()` 返回 `true`；在 Godot 编辑器内通过隔离节点 `/root/JsBradgeEditorRuntime` 运行，可通过 `OnPropertyChanged(name, value)` 实时响应 Inspector 属性调节而不污染游戏运行实例。

> **编辑器后台构建提示**：底部面板 **`JsBradge Studio -> TS 构建与监听`** 支持“保存 `.ts` 时后台自动增量打包”，通过 `WorkerThreadPool` 异步运行且仅在 `.ts` 源码时间戳发生变化时触发，不阻塞编辑器主线程。

```ts
import { GodotBehaviour, gdclass, gdexport, gdtool } from "jsbradge/godot";

@gdtool
@gdclass({ name: "GridSnapTool", base: "Node2D" })
export class GridSnapTool extends GodotBehaviour {
  @gdexport({ type: "int", min: 8, max: 128 })
  gridSize = 32;

  OnPropertyChanged(name: string, value: unknown): void {
    console.log("[GridSnapTool]", name, value);
  }
}
```

### 2. 使用 TS 编写编辑器插件（`GodotTsEditorPlugin`）

直接继承 `GodotTsEditorPlugin` 或 `GodotTsInspectorPlugin` 并注册（内置编辑器宿主的轻量 GDScript 壳会自动代理菜单/底部面板/选中节点事件）：

```ts
import { GodotTsEditorPlugin, registerEditorPlugin, type GodotTsEditorHostBridge } from "jsbradge/godot";

class MyDesignToolsPlugin extends GodotTsEditorPlugin {
  onEnterTree(host: GodotTsEditorHostBridge): void {
    super.onEnterTree(host);
    host.addToolMenuItem?.("MyTools: Check Scene", () => {
      const selected = host.getSelectedNodes?.() ?? [];
      console.log("Selected nodes:", selected.length);
    });
  }
}

registerEditorPlugin("MyDesignToolsPlugin", MyDesignToolsPlugin);
```

---

## 六、Windows 商业终极纵深防反编译加固导出（`v2`：AST 平坦化 + 原生机器码 AOT + 反调试毒化，无需重编 Godot 引擎）

在保持 100% 使用官方 Godot `4.6.2` 导出模板的前提下，Windows 正式导出内置六层纵深保护（兼顾对抗 `GDRE Tools`、IDA Pro / Ghidra、Frida 动态 Hook 与大语言模型字节码翻译）：
1. **破坏性 AST 控制流平坦化 + 多态加密常量池（全量业务 TS 自动生效）**：打包期将全部业务模块合并为单一整数索引匿名包 `_0.js`（彻底抹除 `scripts/**/*.js` 文件名），将业务函数切碎为带数论恒假诱饵分支的 `while-switch` 状态机，并将全部业务字符串与魔数抽离至多态加密池，同时混淆局部变量与类 `private` 成员（自动保留 `@gdclass`、`@gdexport`、`@gdsignal` 与生命周期公开签名）。
2. **核心模块真编译为 MSVC `-O2` x64 原生机器码（`*.aot.ts` -> `jsbradge_aot.dll`）**：对于核心战斗公式、掉落结算、协议签名等高机密代码，只需将文件命名为 `*.aot.ts`（或在文件首行添加 `// @jsbradge-aot`）。开发期与小游戏端直接作为标准 TypeScript 执行并支持 `0.8s` 保状态热更；Windows 正式导出时自动经 `TypeChecker` 静态编译为纯 C++20 并调用本机 MSVC `/O2 /Ob2 /GL /LTCG /DEBUG:NONE` 生成无符号导出名、随机整数槽位调度的原生机器码库 `jsbradge_aot.dll`（包内零 V8 字节码、零函数名、字符串编译期异或加密，且由主运行时在 `FILE_SHARE_READ` 锁下执行全文件 `HMAC-SHA256` 双向防替换验签）。
3. **V8 无源码字节码（`V8 13.6.233.17` `CachedData`）**：构建期预编译为 Ignition 字节码（开启 `--no-lazy --no-flush-bytecode` 防冷函数 GC 回收），加载完成后立即销毁模块工厂表，包体与运行期内存均不含可读 JS/TS 源码文本。
4. **无魔数高熵 `ChaCha20-Poly1305` + `HKDF-SHA256` 认证加密容器（`res://bundle/jsbradge.bundle.jse`）**：废除固定文件头魔数，整包从首字节至末尾呈现 `>7.95 bits/byte` 均匀随机熵，自动剥离全部 `.js`、`.js.map`、`*.aot.ts` 与明文 `jsbradge.bundle.json`。
5. **`.ts` 零源码元数据桩（`JSBPSTUB1`）**：包内所有场景引用的 `res://**/*.ts` 自动替换为 10 字节零源码标识桩，脚本元数据从加密 `.jse` 内还原，**绝不改动本地开发目录源码与开发期 SourceMap**。
6. **“一项目一密钥”二进制烙印 + 编译期路标隐匿 + 静默反调试/反 Hook 毒化 `shipping` DLL**：首次导出自动生成独立 256 位随机密钥存于 `.jsbradge/windows-release.key` 烙印进 `shipping` 版 `jsbradge_runtime.dll`（物理移除 CDP 调试服务与调试 API，编译期异或隐匿全部协议字符串）；运行期检测 `PEB`、`ProcessDebugPort`、硬件断点 `Dr0..Dr3` 及关键 V8/加载入口 `INT3`/Frida 跳板，检出异常时静默毒化密钥流使 AEAD 自然拒绝解密。

### 核心机密模块 `*.aot.ts` 编写示例
```ts
// scripts/core/combat_formula.aot.ts
// 开发期直接作为普通 TS 热更调试；Windows 正式导出自动编译为纯 MSVC /O2 x64 机器码
export function computeMitigatedDamage(rawAtk: number, armor: number, pen: number): number {
  const effectiveArmor = Math.max(0, armor - pen * 0.65);
  let dmg = rawAtk * (100 / (100 + effectiveArmor));
  if (dmg > 500) {
    dmg = 500 + (dmg - 500) * 0.75;
  }
  return Math.round(dmg * 100) / 100;
}
```

### 支持两种等价触发方式
- **Godot 原生导出**：直接在菜单点击 **`项目 -> 导出 -> Windows Desktop`**（取消勾选 `导出调试版 / Export With Debug`），内置 `EditorExportPlugin` 自动完成 AST 混淆、原生 AOT 编译、无魔数 `.jse` 加密与 `shipping` DLL 替换；也可在底部 **`JsBradge Studio -> 引擎裁剪与导出`** 直接点击 **`一键导出加固版 Windows 包`**。
- **命令行 / CI 无头导出**：
  ```bash
  npm run jsbradge -- export-windows --project E:/path/to/your_game --profile compact --out build/windows-protected --name MyGame
  ```
