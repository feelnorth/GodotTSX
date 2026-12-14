# 安装与项目初始化

[English](../en/01_install.md) | **简体中文**

本文介绍如何将 GodotTSX 接入到一个全新的或已有的 Godot 4.6 项目中。

---

## 1. 环境准备

在开始之前，请确保开发机已安装以下软件：

- **Godot Engine**：官方标准版 **Godot 4.6.2**（无需 `.NET` 版，也无需自行编译引擎源码）
- **Node.js**：`v20.0.0` 或更高版本（用于运行 TypeScript 编译器与 `godottsx-cli` 构建工具）
- **代码编辑器**：推荐使用 **Visual Studio Code**（支持智能补全与一键 `F5` 断点调试）

在 Windows 上运行仓库的产品测试时，还需要验证编辑器和发版模板。下载以下两个官方文件，放到仓库的 `.tools/godot-standard-4.6.2/` 目录。[Godot 4.6.2 官方下载](https://godotengine.org/download/archive/4.6.2-stable/)

| 发行包 | 安装位置 |
| --- | --- |
| `Godot_v4.6.2-stable_win64.exe.zip` | 将 `Godot_v4.6.2-stable_win64.exe` 解压到 ZIP 所在目录。 |
| `Godot_v4.6.2-stable_export_templates.tpz` | 在 Godot 编辑器的导出模板管理器中安装此文件，确认 `%APPDATA%/Godot/export_templates/4.6.2.stable/windows_release_x86_64.exe` 存在。 |

在仓库根目录运行以下命令生成准入回执。生成器校验本地完整发行包的 SHA512，并核对包内条目与已安装文件的 SHA256。已经安装并移除归档时，生成器可从官方发行包按范围读取相应条目。重复运行会更新 `.generated-checks/official-godot-4.6.2/` 中的回执。

```powershell
node tools/windows-v8-public-gdextension/official-godot-receipts.cjs
```

---

## 2. 接入 Godot 项目

克隆仓库并安装依赖后，在 GodotTSX 仓库根目录下通过命令行工具 `godottsx-cli` 即可一键完成运行时插件、TypeScript 类型声明文件与调试配置的部署：

```bash
git clone https://github.com/feelnorth/GodotTSX.git
cd GodotTSX
npm install

# 从 GitHub Releases 拉取并校验 Windows / Android / Web 预编译原生运行时
# （可选：设置环境变量 GODOTTSX_BINARY_MIRROR_URL 或传 --base-url=<镜像地址> 加速下载）
npm run download:runtime-binaries

# 将 E:/my_godot_game 替换为你自己的 Godot 项目根目录（即包含 project.godot 的目录）
npm run godottsx -- init --project E:/my_godot_game
```

执行完成后，工具会自动在目标 Godot 项目中生成或更新以下目录结构（不会覆盖项目原有的场景和脚本）：

```text
my_godot_game/
├── addons/
│   ├── godottsx_runtime/        # GDExtension 原生运行时动态库（Windows / Android / Web）
│   └── godottsx_editor/         # Godot 编辑器集成插件（GodotTSX Studio 底部面板与导出插件）
├── libs/
│   └── godottsx/                # TypeScript 运行时 SDK 与 Godot 全量 API .d.ts 类型声明
├── scripts/                     # 你的 TypeScript 业务脚本源码目录
├── bundle/                      # 编译输出的 JavaScript 与 SourceMap 目录（自动生成）
├── .vscode/
│   └── launch.json              # VS Code F5 一键启动与 Attach 断点调试配置
├── export_presets.cfg           # 自动配置防虚胖排除规则（排除 libs/godottsx/** 与 *.d.ts）及移动端 ETC2/ASTC 的 Web 预设
├── godottsx.minigame.json       # 国内 13 大小游戏与快游戏基础工程配置模板
├── godottsx.trim.json           # Web Wasm 引擎模块裁剪默认配置
├── tsconfig.json                # 已配置好路径映射（godottsx/godot）的 TypeScript 配置
└── project.godot
```

---

## 3. 在 Godot 编辑器中启用插件

1. 打开官方 **Godot 4.6.2** 编辑器并载入你的项目。
2. 编辑器会自动识别 `addons/godottsx_runtime/godottsx_runtime.gdextension` 并完成 `GodotTSX` 脚本语言注册（无需在场景中手动创建管理节点或配置 Autoload）。
3. 如需使用编辑器底部的构建监听、内置断点面板与裁剪工具，可在菜单栏打开 **项目 (Project) -> 项目设置 (Project Settings) -> 插件 (Plugins)**，勾选启用 **`GodotTSX Studio`**。

---

## 4. 引入第三方 npm 模块（可选）

如果项目中需要使用第三方纯 JavaScript / TypeScript 库（如状态机、配置解析、数学库、协议编解码等），直接在你的 Godot 项目根目录下初始化 `package.json` 并安装即可：

```bash
cd E:/my_godot_game
npm init -y
npm install <package-name>
```

---

## 5. 升级已有项目的 GodotTSX 版本

原生库和 SDK 必须一起升级。先预览旧生命周期方法的迁移，再执行升级。命令会列出需要手动处理的位置。

```bash
npm run godottsx -- upgrade --project E:/my_godot_game --dry-run
npm run godottsx -- upgrade --project E:/my_godot_game
```

已发行的包需要用新版本重新打包或重新导出。热更新补丁也要用新版本重新构建。

---

下一篇：[快速开始（Hello World）](./02_quickstart.md)
