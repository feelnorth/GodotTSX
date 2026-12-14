# Installation & Project Initialization

**English** | [简体中文](../zhcn/01_install.md)

This guide explains how to integrate GodotTSX into a brand-new or existing Godot 4.6 project.

---

## 1. Prerequisites

Ensure the following tools are installed on your development machine:

- **Godot Engine**: Official stock **Godot 4.6.2** Standard Edition (no `.NET` edition and no custom C++ engine build required)
- **Node.js**: `v20.0.0` or newer (runs TypeScript type-checking and the `godottsx-cli` build toolchain)
- **Code Editor**: **Visual Studio Code** is recommended (full IntelliSense and one-key `F5` breakpoint debugging)

When running the repository's internal Windows product verification suite, place the two official Godot 4.6.2 release archives under `.tools/godot-standard-4.6.2/` ([Official Godot 4.6.2 Archive](https://godotengine.org/download/archive/4.6.2-stable/)):

| Official Archive | Placement |
| :--- | :--- |
| `Godot_v4.6.2-stable_win64.exe.zip` | Extract `Godot_v4.6.2-stable_win64.exe` into `.tools/godot-standard-4.6.2/`. |
| `Godot_v4.6.2-stable_export_templates.tpz` | Install via the Godot Editor Export Template Manager so `%APPDATA%/Godot/export_templates/4.6.2.stable/windows_release_x86_64.exe` is present. |

To generate local verification receipts against official SHA-512 / SHA-256 digests:

```powershell
node tools/windows-v8-public-gdextension/official-godot-receipts.cjs
```

---

## 2. Initializing a Godot Project

After cloning the repository and installing dependencies, run `godottsx init` from the GodotTSX root to deploy the runtime addon, Studio editor workbench, TypeScript declarations, and VS Code debug configuration in a single step:

```bash
git clone https://github.com/feelnorth/GodotTSX.git
cd GodotTSX
npm install

# Fetch prebuilt Windows / Android / Web native binaries from GitHub Releases
# (Optional: set GODOTTSX_BINARY_MIRROR_URL or pass --base-url=<mirror> for regional acceleration)
npm run download:runtime-binaries

# Replace E:/my_godot_game with your Godot project directory (containing project.godot)
npm run godottsx -- init --project E:/my_godot_game
```

`init` populates or updates the following structure inside your Godot project without overwriting existing scenes or gameplay scripts:

```text
my_godot_game/
├── addons/
│   ├── godottsx_runtime/        # GDExtension native runtime binaries (Windows / Android / Web)
│   └── godottsx_editor/         # GodotTSX Studio bottom dock & Build/Export Center plugin
├── libs/
│   └── godottsx/                # TypeScript runtime SDK & full Godot API .d.ts declarations
├── scripts/                     # Your TypeScript gameplay source directory
├── bundle/                      # Compiled JavaScript & SourceMap output (auto-generated)
├── .vscode/
│   └── launch.json              # VS Code F5 launch & attach breakpoint configurations
├── export_presets.cfg           # Web export preset with clean exclusions (libs/godottsx/**, *.d.ts) & mobile ETC2/ASTC
├── godottsx.minigame.json       # Starter configuration for 13 mini-game & quick-game targets
├── godottsx.trim.json           # Default Web Wasm engine module trim configuration
├── tsconfig.json                # Pre-configured TypeScript compiler settings (godottsx/godot paths)
└── project.godot
```

It also appends `.gitignore` rules protecting `.godottsx/release.key*`, `.godottsx/ed25519*`, and `.godottsx/quickgame-sign/release/private.pem` so offline release signing keys are never accidentally committed.

---

## 3. Enabling the Plugin in Godot Editor

1. Open the official **Godot 4.6.2** Editor and load your project.
2. Godot automatically detects `addons/godottsx_runtime/godottsx_runtime.gdextension` and registers `GodotTSX` as a first-class scripting language (no manual bootstrap node or Autoload is required).
3. To enable the visual build watcher, in-editor CDP debugger, and multi-platform Build & Export Center, open **Project -> Project Settings -> Plugins** and check **`GodotTSX Studio`**.

---

## 4. Installing Third-Party `npm` Packages (Optional)

To use pure ECMAScript / TypeScript libraries from `npm` (state machines, data parsers, math utilities, binary protocol codecs, etc.), initialize `package.json` directly inside your Godot project root and install packages as usual:

```bash
cd E:/my_godot_game
npm init -y
npm install <package-name>
```

---

## 5. Upgrading an Existing GodotTSX Project

Native runtime binaries and the TypeScript SDK must always be upgraded together. Preview any legacy lifecycle hook migrations with `--dry-run` first, then apply the upgrade:

```bash
npm run godottsx -- upgrade --project E:/my_godot_game --dry-run
npm run godottsx -- upgrade --project E:/my_godot_game
```

Previously shipped builds and hot-update patches should be re-exported or rebuilt with the upgraded toolchain.

---

Next: [Quickstart — Hello World](./02_quickstart.md)
