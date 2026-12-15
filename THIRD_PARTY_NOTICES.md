# Third-Party Notices

GodotTSX itself is released under the MIT License ([LICENSE](./LICENSE)). This file lists the third-party components that this repository contains in source or binary form, and the components that are linked into the GodotTSX runtime binaries. Each entry gives the version, license, copyright holder and source. Full license texts are in the files named below or at the listed sources.

---

## Linked into the runtime binaries

### V8

- **Version**: 13.6.233.17 (`Inc/v8-version.h` in the prebuilt package)
- **License**: BSD-3-Clause
- **Copyright**: Copyright 2014, the V8 project authors
- **Source**: <https://chromium.googlesource.com/v8/v8>; license text for this version: <https://chromium.googlesource.com/v8/v8/+/refs/tags/13.6.233.17/LICENSE>
- **Prebuilt package**: <https://github.com/puerts/backend-v8/releases/download/V8_13.6.233.17__260113/v8_bin_13.6.233.17.tar.gz>, downloaded by `npm run bootstrap:v8-backend`. The package is not stored in this repository.
- **Where used**: the `wee8` static library from the package is linked into the Windows x86_64 and Android V8 runtime builds.
- **Notes**:
  - The V8 LICENSE file states that some externally maintained parts of V8 have their own licenses. Among them, the Wasm C/C++ API headers (`third_party/wasm-api`) are under the Apache License, and their upstream prototype implementation formed the basis of V8's `src/wasm/c-api.cc`.
  - The prebuilt static library also contains code from V8's own third-party dependencies, for example Abseil, zlib, simdutf and Highway. The prebuilt package includes no license files for V8 or for these dependencies, and they are not listed separately here.

### godot-cpp

- **Version**: commit `6c9ee5d7ea2d94051968c4c048309eb6b3b04b5d`, with the two patches in [`third_party/godot-cpp-patches/`](./third_party/godot-cpp-patches/) applied (pinned in `third_party/godot-cpp-patches/godot-cpp-lock.json`)
- **License**: MIT
- **Copyright**: Copyright (c) 2017-present Godot Engine contributors
- **Source**: <https://github.com/godotengine/godot-cpp>
- **Where used**: compiled and statically linked into the GDExtension runtime builds. The checkout is not stored in this repository; the build verifies it against the lock file.

### QuickJS-ng

- **Version**: 0.15.0 (`QJS_VERSION_*` in `quickjs.h`)
- **License**: MIT, full text in [`native/godottsx_runtime/third_party/quickjs-ng/LICENSE`](./native/godottsx_runtime/third_party/quickjs-ng/LICENSE)
- **Copyright**: Copyright (c) 2017-2026 Fabrice Bellard; Copyright (c) 2017-2024 Charlie Gordon; Copyright (c) 2023-2026 Ben Noordhuis; Copyright (c) 2023-2026 Saúl Ibarra Corretgé
- **Source**: <https://github.com/quickjs-ng/quickjs>
- **Where used**: included as source in `native/godottsx_runtime/third_party/quickjs-ng/`. It is compiled into the native runtime's QuickJS-ng backend and into the mini-game hot-update VM. The prebuilt files in `tools/godottsx-hotupdate/bin/` (`godottsx_hotupdate_vm.wasm`, `godottsx_hotupdate_vm.wasm.br`, `qjs_compiler.wasm`) are built from it.

---

## Included in binary form

### Godot Engine (Web export templates)

- **Files**: `godot-js-bridge-demo/export_templates/web_dlink_nothreads_release.zip`, `web_nothreads_release.zip`, `web_nothreads_release_2d_lite.zip`, `web_nothreads_release_3d_lite.zip`
- **Version**: Godot 4.6.2, custom builds (the engine binaries report `4.6.2.stable.custom_build`)
- **License**: MIT
- **Copyright**: Copyright (c) 2014-present Godot Engine contributors (see AUTHORS.md); Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur
- **Source**: <https://github.com/godotengine/godot> (tag `4.6.2-stable`); license text: <https://github.com/godotengine/godot/blob/4.6.2-stable/LICENSE.txt>
- **Notes**: Godot's `COPYRIGHT.txt` (<https://github.com/godotengine/godot/blob/4.6.2-stable/COPYRIGHT.txt>) lists the third-party libraries bundled in the engine source and their licenses. These templates contain the part of that code compiled into each build; the exact set was not checked library by library.

---

## Sample project assets

The files below are in [`sample-game/squash-the-creeps-3d/`](./sample-game/squash-the-creeps-3d/).

### Squash the Creeps (Godot demo projects)

- **Files**: the 3D models `art/player.glb` and `art/mob.glb`, the scenes `Main.tscn`, `Player.tscn`, `Mob.tscn` and `MusicPlayer.tscn`, and the materials in `art/`. The TypeScript scripts in `scripts/` are ports of the demo's GDScript code.
- **Version**: the upstream commit is not recorded in this repository
- **License**: MIT, full text in [`THIRD_PARTY_GODOT_DEMO_LICENSE.md`](./sample-game/squash-the-creeps-3d/THIRD_PARTY_GODOT_DEMO_LICENSE.md)
- **Copyright**: Copyright (c) 2014-present Godot Engine contributors; Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur
- **Source**: <https://github.com/godotengine/godot-demo-projects/tree/master/3d/squash_the_creeps>

### "House In a Forest Loop" (music)

- **File**: `art/House In a Forest Loop.ogg`
- **Version**: none given by the author
- **License**: CC BY 3.0 (<https://creativecommons.org/licenses/by/3.0/>). This file is not covered by the MIT license of the demo projects.
- **Copyright**: Copyright © 2012 HorrorPen
- **Source**: <https://opengameart.org/content/loop-house-in-a-forest>, credited in the upstream demo README: <https://github.com/godotengine/godot-demo-projects/blob/master/3d/squash_the_creeps/README.md>

### Montserrat Medium (font)

- **File**: `fonts/Montserrat-Medium.ttf`
- **Version**: 7.200 (from the font's name table)
- **License**: SIL Open Font License 1.1, full text in [`fonts/LICENSE.txt`](./sample-game/squash-the-creeps-3d/fonts/LICENSE.txt)
- **Copyright**: Copyright 2011 The Montserrat Project Authors
- **Source**: <https://github.com/JulietaUla/Montserrat>

---

## Not listed here

- npm dependencies (for example TypeScript) are installed with `npm install` and are not stored in this repository.
- Runtime and system libraries that the platform toolchains link into builds, such as the MSVC runtime, the Android NDK C++ runtime, and the Emscripten runtime and system libraries in the WebAssembly files, are not listed here.
