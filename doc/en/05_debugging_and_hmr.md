# Breakpoint Debugging & Hot Module Replacement

**English** | [简体中文](../zhcn/05_debugging_and_hmr.md)

GodotTSX's V8 runtime embeds a native Chrome DevTools Protocol (CDP) server (default port `9229`) alongside stateful Hot Module Replacement (HMR). Both are enabled exclusively during development and physically stripped from shipping release binaries for zero runtime overhead and security.

---

## 1. Source-Level Breakpoints in VS Code (Recommended)

`godottsx init` automatically generates `.vscode/launch.json` in your project root.

### Option A: One-Key Launch & Debug (`F5`)
1. Open your Godot project folder in VS Code (or double-click any `.ts` script in the Godot FileSystem dock).
2. Ensure `bundle --sourcemap` has run at least once (or keep `--watch` running).
3. Click in the editor gutter next to any `.ts` line number to set a red breakpoint.
4. Select **`Launch Godot & Debug TS (F5)`** in the VS Code Run & Debug panel and press **`F5`**. VS Code launches Godot, attaches before the first script frame, and pauses cleanly on your `.ts` source line.

### Option B: Attach to a Running Game (`Attach`)
If the game is already running from the Godot Editor:
1. Select **`Attach GodotTSX V8 (9229)`** in VS Code's Run & Debug dropdown.
2. Press **`F5`** to attach on the fly, inspect call stacks, hover variables, and evaluate expressions in the Debug Console.

---

## 2. In-Editor Visual Debugger (`GodotTSX Studio`)

After enabling **`GodotTSX Studio`** under **Project -> Project Settings -> Plugins**, the bottom dock provides a self-contained visual debugger without leaving the Godot Editor:

```text
GodotTSX Studio (Editor Bottom Dock)
├── TS Build & Watch
│   ├── Rebuild Bundle Now (bundle --sourcemap)
│   ├── Auto Incremental Build on Save (--watch)
│   └── Live Stateful Hot Reload (HMR)
├── Source & CDP Debugger
│   ├── TypeScript file selector & gutter red-dot breakpoints
│   ├── ▶ Launch with Breakpoints / Connect to Live Port (9229)
│   ├── Execution controls (Resume / Step Over / Step Into / Step Out)
│   └── Live call stack, scope variables & expression evaluator
└── Build & Multi-Platform Export
    ├── Standalone Master-Detail Build & Export Center (14+ targets)
    └── Visual Web Wasm engine module trimmer & conflict scanner
```

---

## 3. Remote USB Breakpoint Debugging on Android Devices

When running a development APK on a USB-connected Android device, forward the CDP port via `adb`:

```bash
adb forward tcp:9229 tcp:9229
```

Then run **`Attach GodotTSX V8 (9229)`** in VS Code on your workstation to hit breakpoints directly on the physical phone.

---

## 4. Stateful Module-Level Hot Module Replacement (HMR)

With `bundle --watch` active (or **Auto Incremental Build on Save** + **HMR** enabled in `GodotTSX Studio`):

- Modify any `.ts` method while the game is running and press `Ctrl + S`;
- The bundler recompiles only the changed file in milliseconds, reloads that module inside the active VM, and **patches the method prototypes of live node instances in place**;
- **Live State Is Preserved**: The scene does not restart, `_ready()` is not re-run, and existing instance fields (player coordinates, HP, wave progress) as well as active VS Code debugger sessions remain intact. If a save contains a syntax error, the reload transaction is safely aborted while the previous working code keeps running.

> [!TIP]
> **Unbound Breakpoint Troubleshooting**: If a breakpoint appears as a hollow gray circle in VS Code, verify that `--sourcemap` was passed to `bundle` and that no stale background Godot process is already occupying local port `9229`.

---

Previous: [Godot API Interop & Ecosystem](./04_godot_interop.md) ｜ Next: [Performance, `defineStruct` & `ts2cpp` AOT](./06_performance_and_aot.md)
