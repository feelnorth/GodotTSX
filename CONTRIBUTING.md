# Contributing to GodotTSX

Thank you for your interest in contributing to **GodotTSX**! Whether you are fixing a bug, improving TypeScript bindings, optimizing C++20 `GDExtension` runtime performance, adding platform packager support, or refining documentation, your contributions are welcome.

---

## Quick Start for Contributors

### Prerequisites
- **Node.js** `v20+` (for TypeScript checks, `godottsx-cli`, compilers, and static test suites)
- **Godot Engine** `4.6.2+` Standard Edition (for local headless/editor integration tests)
- Optional (for C++20 native runtime builds):
  - **Windows**: Visual Studio 2022 (MSVC C++20) + Python 3 / SCons
  - **Android**: Android NDK r26+
  - **Web**: Emscripten `4.0.23`

### Local Setup
```bash
git clone https://github.com/feelnorth/GodotTSX.git
cd GodotTSX
npm install
npm run check
npm run build
```

To fetch prebuilt native runtime libraries (`.dll` / `.so` / `.wasm`) without compiling V8 from source:
```bash
npm run download:runtime-binaries
```

---

## Repository Overview

| Path | Responsibility |
| :--- | :--- |
| `js-core/` | TypeScript SDK (`@gdclass`, `defineStruct`, `WorkerPool`, `HotUpdate`, generated typed Godot API) |
| `native/godottsx_runtime/` | C++20 `GDExtension` native runtime (`core/`, `backends/v8`, `backends/javascriptcore`, `web/`) |
| `ohos-host/` | HarmonyOS NEXT `libjsvm.so` (`jitless`) native host & ArkTS stage template |
| `tools/godottsx-cli/` | Unified engineering CLI (`init`, `upgrade`, `bundle`, `export-*`, `audit-minigame`, `hotupdate-build`) |
| `tools/godottsx-aot/` | `ts2cpp` numeric kernels & `TS2CPP v2` `@gdclass` C++20 static compiler |
| `tools/godottsx-vector-scalarizer/` | Compile-time `Vector2`/`Vector3` escape scalarizer & `defineStruct` cursor inliner |
| `tools/package-web-h5/` | Zero-business-coupling Overseas WebGL2 H5 streaming packager |
| `tools/package-domestic-minigame/` | Domestic mini-game / hardware quick-game (`.rpk`) packagers & package auditor |
| `doc/en/` & `doc/zhcn/` | Bilingual developer documentation |
| `tests/` | Regression suites covering compiler, runtime, editor workbench, WebGL2, and packaging |

---

## Design Principles

1. **Zero Stock Engine Modification**: All features must run on the official stock Godot 4.6+ Standard Editor and official export templates via public `GDExtension` APIs.
2. **Pure Framework Layer**: Never couple game-business SDKs (ads, payments, login/social business APIs) into core framework templates or packagers.
3. **No Large Binary Blobs in Git**: Never commit `.dll`, `.so`, `.lib`, `.a`, `.pdb`, or large `.zip` archives into Git history. Native runtime binaries are built and published via GitHub Actions Releases (`.github/workflows/release-binaries.yml`).
4. **Bilingual Docs & Tests**: User-facing CLI flags, decorators, and platform features should update both `doc/en/` and `doc/zhcn/` and include an automated regression test under `tests/`.

---

## Running Verification Gates

Before opening a pull request, run the cross-platform CI suite locally:

```bash
npm run check
npm run build
npm run test:source-chinese-readability
npm run test:release-resource-purity
npm run test:zero-constraint-optimizations
node tests/high-performance-path-gates-regression.cjs
node tests/godottsx-script-metadata-regression.cjs
node tests/godottsx-commercial-bundle-manifest-regression.cjs
node tests/godot-web-minigame-template-regression.cjs
```

If you have downloaded native runtime binaries and Godot 4.6.2 locally, you can also run:
```bash
npm run test:web-h5
npm run test:minigame-profiles-and-auditor
node tests/gdclass-lifecycle-migration-regression.cjs
node tests/godottsx-editor-workbench-and-trim-regression.cjs
```

---

## Submitting a Pull Request

1. Fork the repository and create a focused branch from `main` (e.g., `fix/web-h5-dpr` or `feat/aot-map-iter`).
2. Keep commits scoped and use clear conventional commit messages (`feat(...)`, `fix(...)`, `docs(...)`, `perf(...)`, `test(...)`).
3. Ensure GitHub Actions `CI` passes cleanly on your PR and include a concise summary of what changed and how it was verified.
