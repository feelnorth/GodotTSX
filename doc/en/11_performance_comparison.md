# Performance Comparison: GodotTSX, GodotJS, GDScript and C#

**English** | [简体中文](../zhcn/11_performance_comparison.md)

This chapter records measured results for GodotTSX and three other Godot scripting options on the same Windows machine: GodotJS, statically typed GDScript, and Godot C# (.NET). The host B data (GodotTSX default and recommended writing, C# and GDScript) comes from 2 formal runs on 2026-12-29 using the `v0.1.2` runtime; the host A data (GodotJS, GodotTSX and GDScript) comes from 4 formal runs on 2026-12-14 and 2026-12-15 prior to the `v0.1.2` Windows V8 optimization series. Every number in the tables is computed from the raw per-round timings of each process. Results where GodotTSX is slower are listed in full alongside the others.

Comparisons are made only within one host and one run. Numbers from different hosts or different runs are not compared directly; section 2.2 explains why.

---

## 1. Summary

All ratios below are "GodotTSX time ÷ other time". Below 1 means GodotTSX is faster.

- **GDScript (host B, 2026-12-29 `v0.1.2`)**:
  - **Default writing** (untyped JavaScript without `TypedArray`): geometric mean `1.311` across all 25 scenarios (`0.888` across the 15 non-packed scenarios). GodotTSX was faster in 6 scenarios (`builtin_vector_method` `0.259`, `property_get_set` `0.264`, `frame_mixed` `0.495`, `method_call` `0.555`, `object_identity_cache_hit` `0.755`, `signal_callback` `0.972`) and slower in 19 scenarios (9 non-packed scenarios from `1.059` to `2.062`, and 10 engine `Packed*Array` per-element scenarios from `1.427` to `2.938`).
  - **Recommended writing** (typed TypeScript with local vector scalarization; JS `TypedArray`, `string[]` and `defineStruct` cursors for the packed portions — see section 5 for work differences): geometric mean `0.360` across all 25 scenarios (`0.742` across the 15 non-packed scenarios). GodotTSX took less time in 18 scenarios (8 non-packed scenarios from `0.048` to `0.949`, including `frame_mixed` `0.440` and `data_pipeline` `0.902`; plus 10 standalone packed scenarios from `0.048` to `0.336`) and was slower in 7 scenarios (`object_return_first_materialization` `1.054`, `array_create_push_get_mutate` `1.172`, `dictionary_create_set_get_mutate` `1.191`, `scene_churn` `1.234`, `object_create_free` `1.415`, `node_parent_destroy` `1.564`, `object_explicit_free` `2.146`).
- **C# (host B, 2026-12-29 `v0.1.2`)**:
  - Across the 13 scenarios where both sides call the exact same engine APIs (excluding the 10 packed scenarios plus `frame_mixed` and `data_pipeline`; see section 5), default writing was faster in 6 (`array_create_push_get_mutate` `0.179`, `dictionary_create_set_get_mutate` `0.228`, `object_explicit_free` `0.723`, `node_parent_destroy` `0.838`, `object_return_first_materialization` `0.879`, `scene_churn` `0.967`) and slower in 6 (`vector3_write` `3.544`, `property_get_set` `1.949`, `method_call` `1.857`, `signal_callback` `1.310`, `object_identity_cache_hit` `1.286`, `object_create_free` `1.086`); `builtin_vector_method` had geometric mean `0.891` with 5-group range `0.682–2.511` across 1 (affected by .NET default tiered compilation). Recommended writing reduced `vector3_write` to `1.802` and `builtin_vector_method` to `0.165` (subject to loop-invariant hoisting; see section 5).
  - Across `frame_mixed`, `data_pipeline` and the 10 packed scenarios where both recommended writing and C# use native language arrays/collections instead of engine `Packed*Array`, recommended writing took less time than C# in 11 scenarios (`frame_mixed` `0.616`, `data_pipeline` `0.249`, and 9 packed scenarios from `0.106` to `0.517`) and more time in `packed_byte_array_create_index_read_write` (`2.759`); the 25-scenario geometric mean of recommended writing ÷ C# was `0.541`.
- **Per-frame callbacks (host B, 2026-12-29 `v0.1.2`)**: across the 6 cells (1000 / 4000 nodes × 3 variants), GodotTSX frame time was `0.889` to `1.272` times GDScript (geometric mean `1.090`; faster than GDScript in `signal_2arg` at `0.941` and `0.889` across all 5 groups, and slower in `empty` at `1.135` / `1.124` and `method_call` at `1.238` / `1.272`), and `1.299` to `2.602` times C# (geometric mean `1.755`).
- **GodotJS and host A (2026-12-14 to 2026-12-15 pre-optimization baseline)**: in the release run, GodotTSX took less time than GodotJS in all 25 scenarios, with ratios from `0.012` to `0.986` (`object_return_first_materialization` `0.986`, `node_parent_destroy` `0.918` and `scene_churn` `0.977` had single groups above 1). In the shipping package run, GodotTSX also took less time in all 25 scenarios, from `0.014` to `0.936` (`signal_callback` `0.936` had 1 group at `1.055`). On host A in that pre-optimization batch, per-frame callback time was `1.020` to `1.292` times GodotJS.

---

## 2. Test environment

### 2.1 Machine

| Item | Value |
| :--- | :--- |
| CPU | Intel Core i5-10400F (6 cores / 12 threads) |
| RAM | 32 GB |
| OS | Windows 10 Pro 10.0.19045 |
| Process settings | Measured processes run at High priority and may use all 12 logical processors (affinity mask `0xfff`) |

Other work was running on this machine during the measurements. Each run recorded whole-machine CPU usage per group (see the table in section 3.3). That value is recorded only and is not used as a pass/fail condition. Whether a run is valid is judged by interleaved timing plus an A/A control (section 3).

### 2.2 Hosts

GodotJS is a Godot engine module and has to be compiled into the engine. C# needs the official .NET export template. So the measurements use two host executables:

| Host | Contents | Runs | SHA256 |
| :--- | :--- | :--- | :--- |
| Host A | Windows x86_64 `template_release` compiled from Godot 4.6.2-stable source (commit `001aa128b1cd80dc4e47e823c360bccf45ed6bad`) with the GodotJS module enabled | GodotJS, GodotTSX, GDScript | `32ab03388cc6ac3d5855bb9754affbd7565b5549cd462b49b0f8bcbb40871d0d` |
| Host B | Official Godot 4.6.2 .NET Windows release export template `windows_release_x86_64.exe` (from `Godot_v4.6.2-stable_mono_export_templates.tpz`); projects exported with the official editor `Godot_v4.6.2-stable_mono_win64` | GodotTSX, C#, GDScript | `fe1c9fc57e1f97b3b1143a7120cb16e4afaf35655bceaf0e5d7d374c8cfe09fa` |

- Host A is not an official release binary. It enables the GodotJS module and its source carries local patches. The patch to `core/extension/gdextension.cpp` keeps GDExtension method argument type information in release templates, which GodotJS needs. On host A, every process except the shipping package runs the project directory directly with `--path`.
- On host B, the processes run packages exported by the official editor. Before and after every run, the exported executable was checked against the SHA256 above.
- The two hosts are different builds, and the same pair of languages does not give exactly the same ratio on both. For example, GodotTSX ÷ GDScript for `property_get_set` is 0.882 on host A and 1.029 on host B. This chapter therefore does not compare across hosts.

### 2.3 Runtimes and build settings

| Option | Version and settings |
| :--- | :--- |
| GodotTSX (host B, `v0.1.2`) | Windows runtime DLL used in the 2026-12-29 host B re-measurements (`speed` binding profile, the default for new V8 projects on Windows and Android), SHA256 `45e283c60fe13071213c9887ca8d26e1195bb68ebec2fe4cf48d250fb2d5be38`, V8 13.6.233.17, exported into a package by the official editor with host B as the export template |
| GodotTSX (host A pre-optimization release) | Windows runtime DLL (`speed` profile) used in the 2026-12-14/15 host A runs, SHA256 `8afd9526b420b63617e211079ac8061ee560d6613e288bbdbf8d9edd96865804`, V8 13.6.233.17 |
| GodotTSX (host A pre-optimization shipping) | Shipping runtime DLL (`speed` profile) used in the 2026-12-15 host A shipping run, SHA256 before export `128dd89969d338c56aa6fdf8fed14284dc8d22004b2bceeb78d0cb9a7587fa66`. Exported into a package by the official Godot 4.6.2 editor with host A as the export template: the script is stored as V8 bytecode in the PCK, the runtime DLL in the package is produced from the DLL above by the export step (SHA256 `33077ed3cf1351daa74c2306e1119c3c7181d0eac81ee6ca827b630c08c28abe`), and the package executable is host A. The package does not report its V8 version at run time; 13.6.233.17 comes from the build record |
| GodotJS | Source commit `b1d8b3f4d4688d216657364ddc53db0813444411` ([GodotJS](https://github.com/godotjs/GodotJS)), linked against the same V8 13.6.233.17 static library as GodotTSX. That commit uses V8 12.4.254.21 by default; it was changed to 13.6.233.17 here so both sides use the same V8 version |
| GDScript | Test scripts use static typing |
| C# | `Godot.NET.Sdk/4.6.2`, target framework `net8.0`, compiled with the `ExportRelease` configuration (Release optimizations); runtime .NET 8.0.29 (the `dotnetRuntimeVersion` recorded by each C# process). The measurement tools set no `DOTNET_*` runtime options, so tiered compilation keeps its defaults |

All GodotTSX tests run plain JavaScript executed by V8: no `ts2cpp` AOT and no `@gdclass` AOT (`--gdclass-aot`) were used.

---

## 3. Method

### 3.1 Interleaved timing

- Each formal run has 5 groups. Each group starts all processes of the run together, for example GodotJS a, GodotJS b and GodotTSX, and every group uses fresh processes.
- A coordinator process controls all processes over local TCP. It lets one process run one step (one round of one scenario) at a time and releases the next process only after that step finishes. The tools recorded and checked that at most one process was running at any moment.
- Within a round, all processes run the same scenario one after another before moving to the next scenario. The process order rotates every round, the starting scenario rotates every round, and each group starts from a different order.
- Each scenario has 20 warm-up rounds followed by 20 timed rounds. The timer covers only the scenario loop; cleanup happens outside it. Timing uses Godot's `Time.get_ticks_usec()`, and each round's time divided by the iteration count gives "ns per iteration".
- The business results (checksums) of all processes are compared and must match, to confirm that every side does the same work.
- Each formal run uses the first execution that satisfies the A/A validity rule in section 3.3, and scenarios are never cherry-picked across runs. There were two reruns: first, in the host A shipping comparison, the initial attempt aborted in group 4 because a repository file changed mid-run and the worktree consistency check terminated a GodotJS process with no output, after which the same package was rerun cleanly; second, in the 2026-12-29 host B reference re-measurement, the first attempt produced an overall A/A of `0.9850` (below the `0.99` lower bound), was marked invalid in full with its raw report preserved, and was immediately rerun once (`A/A = 1.0001`), which is the run reported here.

### 3.2 Statistics

- For each process and scenario: the arithmetic mean of the 20 timed rounds (180 frames for the per-frame groups).
- Ratio: within each group, the other process's mean is divided by the mean of baseline process a, giving 5 group ratios. The table shows the geometric mean of these 5 ratios, with the smallest and largest in parentheses.
- The times in the tables are the geometric mean of each process's 5 group means, so dividing two time columns gives exactly the ratio column.
- Ratios are always written as "GodotTSX ÷ other". In runs where the baseline is GodotTSX a, this is the reciprocal of "other ÷ GodotTSX a", and the geometric mean gives the same result.

### 3.3 A/A control

Every group contains two baseline processes, a and b, that run identical code. b ÷ a is computed as above for each scenario (each cell for the per-frame groups), and the geometric mean over all scenarios gives the overall A/A value. A run is valid when the overall A/A value is between 0.99 and 1.01 (0.98 and 1.02 for the per-frame groups). Single scenarios whose A/A falls outside 0.95 to 1.05 are flagged.

| Run | Date (UTC) | Host | Processes per group | Baseline a, b | Overall A/A | Valid range | Single-scenario A/A | Whole-machine CPU per group |
| :--- | :--- | :---: | :--- | :--- | ---: | :---: | :---: | :---: |
| GodotJS comparison (release) | 2026-12-14 | A | GodotJS a, GodotJS b, GodotTSX | GodotJS | 0.9943 | 0.99–1.01 | 0.976–1.008 | 23%–45% |
| GodotJS comparison (shipping) | 2026-12-15 | A | GodotJS a, GodotJS b, GodotTSX package | GodotJS | 0.9998 | 0.99–1.01 | 0.973–1.013 | 16%–25% |
| Reference group (host A, pre-optimization) | 2026-12-15 | A | GodotTSX a, GodotTSX b, GDScript | GodotTSX | 1.0004 | 0.99–1.01 | 0.965–1.018 | 16%–47% |
| Per-frame group (host A, pre-optimization) | 2026-12-15 | A | GodotJS a, GodotJS b, GodotTSX, GDScript | GodotJS | 0.9996 | 0.98–1.02 | 0.991–1.006 | 28%–41% |
| Reference & recommended group (host B, `v0.1.2`) | 2026-12-29 | B | GodotTSX a, GodotTSX b, GodotTSX recommended, C#, GDScript | GodotTSX | 1.0001 | 0.99–1.01 | 0.969–1.041 | 18%–51% |
| Per-frame group (host B, `v0.1.2`) | 2026-12-29 | B | GodotTSX a, GodotTSX b, C#, GDScript | GodotTSX | 0.9990 | 0.98–1.02 | 0.976–1.026 | 26%–78% |

- The overall A/A of all 6 formal runs is inside its valid range, and no single scenario or cell fell outside `0.95–1.05`.
- Whole-machine CPU usage is the average busy share of all logical processors measured by the coordinator over each group, including the measured processes themselves. For the per-frame groups it is the average over the group's 6 cells.
- The 2026-12-29 host B reference run measured default writing (GodotTSX a/b), recommended writing, C# (including the 10 packed scenarios executed with managed arrays) and GDScript together in the same run; both section 4.3 and section 4.4 come from this run.

### 3.4 Scenarios

The 25 scenarios are the same in all runs. An "iteration" is one pass of the loop; for `frame_mixed`, `scene_churn` and `data_pipeline` it is one logical frame, one cycle and one round respectively.

| Scenario | Iterations per round | Work per iteration |
| :--- | ---: | :--- |
| `object_create_free` | 10,000 | Create a `Node3D`, `add_child` it to the root, then `remove_child` and `free` it |
| `object_return_first_materialization` | 10,000 | Call `duplicate()` on a node, check the result is not null, then `free` it (the returned node is an object the script sees for the first time) |
| `object_identity_cache_hit` | 100,000 | Fetch the same child with `get_child(0)` and compare it with a reference the script already holds |
| `object_explicit_free` | 10,000 | Create a `Node3D` and `free` it immediately |
| `node_parent_destroy` | 10,000 | Create a parent and a child `Node3D`, `add_child`, then `free` the parent |
| `method_call` | 100,000 | Call `get_child_count()` and accumulate the result |
| `property_get_set` | 100,000 | Write `process_mode` alternately (INHERIT / ALWAYS), read it back and accumulate |
| `vector3_write` | 100,000 | Assign a newly created `Vector3` to `position` |
| `builtin_vector_method` | 100,000 | Call `normalized()` on the same `Vector3`, then `dot()` it with the result and accumulate |
| `signal_callback` | 10,000 | Emit `tree_exited` on the root node; the engine calls a connected script callback (the connection is checked at the start of each round and made only if missing) |
| `array_create_push_get_mutate` | 10,000 | Create an engine `Array`, append a string, read it, write back a concatenated string, read it again |
| `dictionary_create_set_get_mutate` | 10,000 | Create an engine `Dictionary`, set a key, read it, write back the value plus 1, read it again, then erase the key |
| `packed_*_array_create_index_read_write` (10 scenarios) | 10,000 | Create the engine `Packed*Array` of that type (Byte, Int32, Int64, Float32, Float64, String, Vector2, Vector3, Vector4, Color), append a value, overwrite index 0, read it back |
| `frame_mixed` | 600 | One logical frame on 512 persistent nodes: 1024 method calls, 512 property reads/writes, 256 Vector3 operations, 64 signal emits, 256 Array / Dictionary / PackedByteArray changes, 32 `get_parent` identity checks |
| `scene_churn` | 40 | One cycle: create 512 `Node3D`, add them to the scene tree and call `get_parent`, connect `tree_exited` on 64 of them, then remove and `free` them (with 256 persistent nodes alongside) |
| `data_pipeline` | 600 | One round: 256 Array changes, 256 Dictionary changes, 128 writes and reads of `GraphEdit.connections` (a TypedArray property), 128 Packed*Array changes (32 each of Byte, String, Vector3, Color) |

How each side writes the code:

- All four call the same engine APIs with different naming styles: GDScript and GodotJS use snake_case (`add_child`), C# uses PascalCase (`AddChild`), and GodotTSX uses camelCase (`addChild`).
- The GDScript test scripts use static types, for example `var n := Node3D.new()`.
- The default GodotTSX writing is JavaScript without type annotations, with the same structure as the GodotJS test code, so the release build's vector scalarization does not apply to it. The recommended writing in section 4.4 uses typed TypeScript instead.
- `signal_callback`: GodotTSX checks and connects with the generated typed methods `isTreeExitedConnected()` / `connectTreeExited()`, then calls `emitSignal("tree_exited")`. GodotJS and GDScript use `is_connected` / `connect` / `emit_signal`. C# uses `IsConnected` / `Connect` / `EmitSignal(Node.SignalName.TreeExited)`.
- Array / Dictionary: GodotTSX uses `GodotArray` / `GodotDictionary`, GodotJS uses `GArray` / `GDictionary`, C# uses `Godot.Collections.Array` / `Godot.Collections.Dictionary`, and GDScript uses `Array` / `Dictionary`. Containers are cleaned up outside the timer; GodotTSX calls `dispose()` and C# calls `Dispose()`.
- In GDScript, `object_return_first_materialization` and `object_identity_cache_hit` have no script wrapper object step: the first measures the engine's `duplicate()` plus `free()`, and the second compares object references directly. In the first, C# creates a managed wrapper and GCHandle for the returned node; in the second, it hits the GodotSharp managed wrapper cache.
- `builtin_vector_method` does the same computation on the same vector in every iteration.

### 3.5 Per-frame callbacks

The per-frame groups measure the cost of the engine calling scripts every frame. Each cell puts 1000 or 4000 scripted `Node3D` nodes (`process_priority = 7`) in the scene and runs with `--headless --max-fps 0` and `low_processor_mode_sleep_usec = 0`.

| Cell | What each node's script does |
| :--- | :--- |
| `empty` | `_process` is an empty function |
| `method_call` | `_process` calls `get_process_priority()` once and adds the result to a member variable |
| `signal_2arg` | No `_process`. A driver node emits a signal with two integer arguments, `frame_tick(1, 6)`, once per frame; every node is connected to it, and the callback adds the two arguments to a member variable |

- Each frame is timed from the start of the driver node's `_process` (`process_priority = -10`) to the end of a finishing node's `_process` (`process_priority = 10`), which covers all node script calls in that frame.
- Frames run in chunks of 13, and the first frame of each chunk is discarded. Host A (2026-12-15) used 60 valid warm-up frames (5 chunks) and host B (2026-12-29) used 360 valid warm-up frames (30 chunks), followed in both cases by 180 timed valid frames (15 chunks). Processes take turns chunk by chunk, and the cell order rotates per group. At the end, every node's accumulated value is checked.
- How each side writes the code:

| Option | Script form | `_process` in `method_call` | Connection in `signal_2arg` |
| :--- | :--- | :--- | :--- |
| GDScript | `extends Node3D` | `sum += get_process_priority()` | `connect("frame_tick", on_frame_tick)` |
| C# | `partial class` deriving from `Node3D` | `_sum += GetProcessPriority();` | `Connect("frame_tick", Callable.From<long, long>(OnFrameTick))` |
| GodotJS | class extending `Node3D` | `this.sum += Number(this.process_priority);` | `connect("frame_tick", Callable.create((a, b) => this.onFrameTick(a, b)))` |
| GodotTSX | `@gdclass` class extending `GodotBehaviour<Node3D>` | `this.sum += Number(this.getNativeNode<Node3D>().getProcessPriority2());` | `this.listenSignal(main, "frame_tick", (a, b) => this.onFrameTick(a, b))` |

In GodotTSX, `getProcessPriority2()` maps to the engine method `get_process_priority()`. GodotJS reads the `process_priority` property, while the other three call the method. The GodotTSX scripts are bundled as a release build with the `speed` profile and no AOT.

---

## 4. Results

Times are in ns per iteration (µs per frame for the per-frame groups). The values in parentheses after each ratio are the smallest and largest of the 5 group ratios.

### 4.1 GodotTSX vs GodotJS (host A)

**Release run** (GodotTSX uses the speed release runtime DLL)

| Scenario | GodotJS (ns) | GodotTSX (ns) | GodotTSX time ÷ GodotJS time (below 1: GodotTSX faster) |
| :--- | ---: | ---: | :--- |
| `object_create_free` | 2,634 | 2,462 | 0.935 (0.920–0.960) |
| `object_return_first_materialization` | 21,867 | 21,567 | 0.986 (0.956–1.009) |
| `object_identity_cache_hit` | 164.5 | 123.6 | 0.751 (0.721–0.772) |
| `object_explicit_free` | 1,209 | 963.4 | 0.797 (0.764–0.829) |
| `node_parent_destroy` | 3,364 | 3,087 | 0.918 (0.850–1.113) |
| `method_call` | 97.82 | 69.26 | 0.708 (0.693–0.732) |
| `property_get_set` | 196.4 | 146.8 | 0.748 (0.721–0.761) |
| `vector3_write` | 895.8 | 148.2 | 0.165 (0.157–0.171) |
| `builtin_vector_method` | 804.3 | 9.74 | 0.012 (0.012–0.013) |
| `signal_callback` | 404.3 | 354.7 | 0.877 (0.852–0.917) |
| `array_create_push_get_mutate` | 3,037 | 1,775 | 0.585 (0.576–0.600) |
| `dictionary_create_set_get_mutate` | 3,973 | 2,217 | 0.558 (0.550–0.576) |
| `packed_byte_array_create_index_read_write` | 1,307 | 818.1 | 0.626 (0.594–0.663) |
| `packed_int32_array_create_index_read_write` | 1,368 | 818.3 | 0.598 (0.584–0.609) |
| `packed_int64_array_create_index_read_write` | 1,541 | 969.3 | 0.629 (0.591–0.658) |
| `packed_float32_array_create_index_read_write` | 1,364 | 782.9 | 0.574 (0.563–0.585) |
| `packed_float64_array_create_index_read_write` | 1,367 | 800.8 | 0.586 (0.569–0.595) |
| `packed_string_array_create_index_read_write` | 2,776 | 2,274 | 0.819 (0.794–0.833) |
| `packed_vector2_array_create_index_read_write` | 4,314 | 1,745 | 0.404 (0.389–0.417) |
| `packed_vector3_array_create_index_read_write` | 4,425 | 1,936 | 0.438 (0.433–0.446) |
| `packed_vector4_array_create_index_read_write` | 4,379 | 2,069 | 0.473 (0.463–0.482) |
| `packed_color_array_create_index_read_write` | 4,755 | 2,084 | 0.438 (0.436–0.442) |
| `frame_mixed` | 717,477 | 453,386 | 0.632 (0.622–0.647) |
| `scene_churn` | 1,632,984 | 1,595,073 | 0.977 (0.947–1.020) |
| `data_pipeline` | 935,534 | 810,075 | 0.866 (0.856–0.874) |

- The geometric mean is below 1 in all 25 scenarios.
- `object_return_first_materialization` (2 groups above 1), `node_parent_destroy` (1 group at 1.113) and `scene_churn` (1 group at 1.020) do not agree across groups. The distance from 1 of `object_return_first_materialization` and `scene_churn` (1.4% and 2.3%) is about the same size as this run's single-scenario A/A deviation (at most 2.4%).

**Shipping package run** (GodotTSX uses the exported shipping package)

| Scenario | GodotJS (ns) | GodotTSX (ns) | GodotTSX time ÷ GodotJS time (below 1: GodotTSX faster) |
| :--- | ---: | ---: | :--- |
| `object_create_free` | 2,477 | 2,136 | 0.862 (0.837–0.882) |
| `object_return_first_materialization` | 22,110 | 20,302 | 0.918 (0.908–0.931) |
| `object_identity_cache_hit` | 158.4 | 118.3 | 0.747 (0.721–0.773) |
| `object_explicit_free` | 1,124 | 902.7 | 0.803 (0.761–0.857) |
| `node_parent_destroy` | 3,197 | 2,703 | 0.846 (0.803–0.875) |
| `method_call` | 94.42 | 66.43 | 0.704 (0.678–0.732) |
| `property_get_set` | 189.0 | 139.5 | 0.738 (0.726–0.768) |
| `vector3_write` | 775.3 | 141.1 | 0.182 (0.177–0.186) |
| `builtin_vector_method` | 725.0 | 10.16 | 0.014 (0.014–0.014) |
| `signal_callback` | 379.9 | 355.7 | 0.936 (0.869–1.055) |
| `array_create_push_get_mutate` | 2,879 | 1,757 | 0.610 (0.590–0.623) |
| `dictionary_create_set_get_mutate` | 3,885 | 3,032 | 0.780 (0.773–0.802) |
| `packed_byte_array_create_index_read_write` | 1,138 | 710.3 | 0.624 (0.610–0.649) |
| `packed_int32_array_create_index_read_write` | 1,184 | 709.9 | 0.600 (0.576–0.614) |
| `packed_int64_array_create_index_read_write` | 1,373 | 827.4 | 0.603 (0.595–0.616) |
| `packed_float32_array_create_index_read_write` | 1,202 | 809.0 | 0.673 (0.668–0.685) |
| `packed_float64_array_create_index_read_write` | 1,220 | 723.3 | 0.593 (0.578–0.609) |
| `packed_string_array_create_index_read_write` | 2,589 | 2,110 | 0.815 (0.806–0.827) |
| `packed_vector2_array_create_index_read_write` | 3,719 | 1,639 | 0.441 (0.434–0.447) |
| `packed_vector3_array_create_index_read_write` | 3,825 | 1,802 | 0.471 (0.467–0.476) |
| `packed_vector4_array_create_index_read_write` | 3,881 | 1,921 | 0.495 (0.488–0.507) |
| `packed_color_array_create_index_read_write` | 4,147 | 1,937 | 0.467 (0.453–0.480) |
| `frame_mixed` | 650,347 | 420,289 | 0.646 (0.625–0.670) |
| `scene_churn` | 1,519,151 | 1,375,331 | 0.905 (0.886–0.913) |
| `data_pipeline` | 859,411 | 740,982 | 0.862 (0.836–0.883) |

- The geometric mean is below 1 in all 25 scenarios. `signal_callback` had 1 group at 1.055.
- This run and the release run are separate runs with different GodotJS baseline processes, so the times in the two tables are not compared with each other.

### 4.2 GodotTSX vs GDScript (host A, 2026-12-15 pre-optimization baseline)

| Scenario | GDScript (ns) | GodotTSX (ns) | GodotTSX time ÷ GDScript time (below 1: GodotTSX faster) |
| :--- | ---: | ---: | :--- |
| `object_create_free` | 1,345 | 2,342 | 1.742 (1.713–1.785) |
| `object_return_first_materialization` | 19,007 | 20,821 | 1.095 (1.069–1.127) |
| `object_identity_cache_hit` | 83.38 | 119.8 | 1.437 (1.392–1.451) |
| `object_explicit_free` | 411.3 | 959.5 | 2.333 (2.253–2.388) |
| `node_parent_destroy` | 1,542 | 3,065 | 1.987 (1.884–2.340) |
| `method_call` | 38.77 | 64.82 | 1.672 (1.648–1.703) |
| `property_get_set` | 158.8 | 140.0 | 0.882 (0.822–0.957) |
| `vector3_write` | 121.6 | 137.7 | 1.132 (1.063–1.162) |
| `builtin_vector_method` | 40.98 | 9.43 | 0.230 (0.228–0.232) |
| `signal_callback` | 204.0 | 348.8 | 1.710 (1.664–1.753) |
| `array_create_push_get_mutate` | 984.8 | 1,610 | 1.635 (1.573–1.719) |
| `dictionary_create_set_get_mutate` | 1,001 | 2,091 | 2.089 (2.049–2.131) |
| `packed_byte_array_create_index_read_write` | 276.2 | 752.7 | 2.726 (2.661–2.834) |
| `packed_int32_array_create_index_read_write` | 252.0 | 799.3 | 3.172 (3.118–3.267) |
| `packed_int64_array_create_index_read_write` | 255.3 | 898.4 | 3.519 (3.363–3.610) |
| `packed_float32_array_create_index_read_write` | 258.5 | 730.8 | 2.827 (2.780–2.867) |
| `packed_float64_array_create_index_read_write` | 258.8 | 743.5 | 2.873 (2.735–3.002) |
| `packed_string_array_create_index_read_write` | 739.3 | 2,066 | 2.794 (2.759–2.866) |
| `packed_vector2_array_create_index_read_write` | 353.8 | 1,575 | 4.452 (4.359–4.560) |
| `packed_vector3_array_create_index_read_write` | 389.0 | 1,753 | 4.507 (4.422–4.558) |
| `packed_vector4_array_create_index_read_write` | 434.5 | 1,874 | 4.313 (4.190–4.476) |
| `packed_color_array_create_index_read_write` | 456.6 | 1,874 | 4.104 (4.017–4.141) |
| `frame_mixed` | 359,008 | 421,574 | 1.174 (1.158–1.188) |
| `scene_churn` | 974,373 | 1,493,947 | 1.533 (1.492–1.578) |
| `data_pipeline` | 372,564 | 772,186 | 2.073 (2.045–2.098) |

- GodotTSX is slower in 23 scenarios, with all 5 groups above 1. It is faster in `property_get_set` and `builtin_vector_method`, with all 5 groups below 1.
- The 10 packed scenarios have ratios from 2.726 to 4.507.

### 4.3 GodotTSX default writing vs C# and GDScript (host B, `v0.1.2`)

| Scenario | C# (ns) | GDScript (ns) | GodotTSX default (ns) | GodotTSX default ÷ C# (below 1: GodotTSX faster) | GodotTSX default ÷ GDScript (below 1: GodotTSX faster) |
| :--- | ---: | ---: | ---: | :--- | :--- |
| `object_create_free` | 1,565 | 1,194 | 1,698 | 1.086 (1.033–1.130) | 1.422 (1.400–1.454) |
| `object_return_first_materialization` | 20,124 | 16,694 | 17,682 | 0.879 (0.856–0.897) | 1.059 (1.032–1.108) |
| `object_identity_cache_hit` | 39.40 | 67.09 | 50.66 | 1.286 (1.196–1.490) | 0.755 (0.703–0.865) |
| `object_explicit_free` | 1,016 | 356.1 | 734.5 | 0.723 (0.675–0.802) | 2.062 (1.986–2.102) |
| `node_parent_destroy` | 2,553 | 1,387 | 2,141 | 0.838 (0.770–0.877) | 1.544 (1.480–1.607) |
| `method_call` | 9.67 | 32.33 | 17.95 | 1.857 (1.790–2.014) | 0.555 (0.519–0.583) |
| `property_get_set` | 19.08 | 140.6 | 37.19 | 1.949 (1.413–2.682) | 0.264 (0.239–0.275) |
| `vector3_write` | 44.71 | 125.7 | 158.5 | 3.544 (3.352–3.756) | 1.261 (1.131–1.412) |
| `builtin_vector_method` | 10.55 | 36.29 | 9.40 | 0.891 (0.682–2.511) | 0.259 (0.255–0.264) |
| `signal_callback` | 142.2 | 191.7 | 186.3 | 1.310 (1.263–1.368) | 0.972 (0.942–0.998) |
| `array_create_push_get_mutate` | 5,506 | 826.5 | 985.5 | 0.179 (0.169–0.186) | 1.192 (1.169–1.213) |
| `dictionary_create_set_get_mutate` | 4,530 | 850.4 | 1,033 | 0.228 (0.223–0.234) | 1.214 (1.162–1.242) |
| `packed_byte_array_create_index_read_write` (C# uses managed array) | 11.76 | 238.0 | 483.3 | 41.087 (36.951–44.284) | 2.030 (2.004–2.072) |
| `packed_int32_array_create_index_read_write` (C# uses managed array) | 63.60 | 214.5 | 481.9 | 7.576 (7.201–7.977) | 2.246 (2.174–2.332) |
| `packed_int64_array_create_index_read_write` (C# uses managed array) | 158.6 | 226.9 | 630.9 | 3.979 (3.281–4.386) | 2.780 (2.718–2.848) |
| `packed_float32_array_create_index_read_write` (C# uses managed array) | 227.3 | 226.2 | 544.6 | 2.396 (2.317–2.514) | 2.407 (2.309–2.457) |
| `packed_float64_array_create_index_read_write` (C# uses managed array) | 93.96 | 230.2 | 548.6 | 5.839 (5.541–6.119) | 2.383 (2.320–2.459) |
| `packed_string_array_create_index_read_write` (C# uses managed array) | 312.8 | 697.3 | 995.2 | 3.182 (2.623–3.491) | 1.427 (1.370–1.457) |
| `packed_vector2_array_create_index_read_write` (C# uses managed array) | 86.94 | 311.0 | 913.9 | 10.511 (8.207–25.104) | 2.938 (2.900–2.981) |
| `packed_vector3_array_create_index_read_write` (C# uses managed array) | 115.1 | 325.1 | 901.4 | 7.830 (5.191–8.963) | 2.773 (2.674–2.858) |
| `packed_vector4_array_create_index_read_write` (C# uses managed array) | 105.9 | 371.3 | 937.8 | 8.853 (8.672–8.962) | 2.526 (2.485–2.605) |
| `packed_color_array_create_index_read_write` (C# uses managed array) | 156.7 | 396.5 | 962.6 | 6.142 (5.226–8.825) | 2.428 (2.308–2.624) |
| `frame_mixed` (C# does different work) | 213,648 | 299,263 | 148,138 | 0.693 (0.653–0.726) | 0.495 (0.481–0.524) |
| `scene_churn` | 1,105,113 | 871,515 | 1,068,904 | 0.967 (0.926–0.985) | 1.226 (1.175–1.262) |
| `data_pipeline` (C# does different work) | 1,104,633 | 304,396 | 347,771 | 0.315 (0.300–0.322) | 1.142 (1.113–1.179) |

- C#: across the 13 directly comparable scenarios, GodotTSX default writing is faster in 6 (all 5 groups below 1) and slower in 6 (all 5 groups above 1); `builtin_vector_method` has geometric mean `0.891` with a 5-group range of `0.682–2.511` (several fresh C# processes remained in the initial tier of .NET's default tiered compilation). In the 10 packed scenarios, `frame_mixed` and `data_pipeline`, C# uses managed arrays/collections instead of engine `Packed*Array` (see section 5), which is not the same work as default writing's cross-boundary engine container calls.
- GDScript: GodotTSX default writing is faster in 6 scenarios (all 5 groups below 1) and slower in 19 scenarios (all 5 groups above 1).

### 4.4 Recommended writing (host B, `v0.1.2`)

The recommended writing changes only the 14 scenarios below; the other 11 scenarios run identical code to default writing. Because these numbers come from the same formal host B run (2026-12-29) as section 4.3, they can be compared directly within that run against default writing, C# and GDScript.

- `vector3_write`: `rootNode.position = new Vector3(...)` written in a typed TypeScript module. The release build rewrites it into scalar writes and does not allocate a `Vector3` object.
- `builtin_vector_method`: `normalized()` and `dot()` on a local `Vector3`, rewritten by the release build into local floating-point operations.
- The 10 packed scenarios: JS arrays instead of engine `Packed*Array`. Numeric types use `Uint8Array(1)`, `Int32Array(1)`, `BigInt64Array(1)`, `Float32Array(1)` and `Float64Array(1)`; String uses `string[]`; Vector2, Vector3, Vector4 and Color use a `Float32Array` of length 2 to 4.
- `frame_mixed`: the Vector3 part as above, the PackedByteArray part replaced by `Uint8Array(1)`, and all other engine calls unchanged.
- `data_pipeline`: the Packed*Array part replaced by `Uint8Array(1)`, `string[]` and `defineStruct` cursors (inlined at build time); the Array, Dictionary and TypedArray engine round trips unchanged.

| Scenario | Default (ns) | Recommended (ns) | Recommended ÷ Default | Recommended ÷ C# | Recommended ÷ GDScript |
| :--- | ---: | ---: | :--- | :--- | :--- |
| `object_create_free` | 1,698 | 1,690 | 0.995 (0.970–1.024) | 1.080 (1.013–1.150) | 1.415 (1.360–1.479) |
| `object_return_first_materialization` | 17,682 | 17,598 | 0.995 (0.967–1.007) | 0.874 (0.862–0.883) | 1.054 (1.040–1.072) |
| `object_identity_cache_hit` | 50.66 | 52.05 | 1.027 (0.859–1.226) | 1.321 (1.225–1.474) | 0.776 (0.708–0.862) |
| `object_explicit_free` | 734.5 | 764.2 | 1.040 (0.931–1.137) | 0.752 (0.699–0.782) | 2.146 (1.956–2.258) |
| `node_parent_destroy` | 2,141 | 2,169 | 1.013 (0.984–1.037) | 0.849 (0.776–0.902) | 1.564 (1.491–1.606) |
| `method_call` | 17.95 | 18.42 | 1.026 (0.998–1.064) | 1.906 (1.823–2.047) | 0.570 (0.527–0.603) |
| `property_get_set` | 37.19 | 36.20 | 0.973 (0.929–1.025) | 1.897 (1.449–2.627) | 0.257 (0.245–0.264) |
| `vector3_write` | 158.5 | 80.58 | 0.509 (0.472–0.545) | 1.802 (1.720–1.928) | 0.641 (0.580–0.667) |
| `builtin_vector_method` | 9.40 | 1.75 | 0.186 (0.180–0.192) | 0.165 (0.123–0.468) | 0.048 (0.047–0.050) |
| `signal_callback` | 186.3 | 181.9 | 0.976 (0.937–1.027) | 1.279 (1.229–1.324) | 0.949 (0.907–0.967) |
| `array_create_push_get_mutate` | 985.5 | 968.7 | 0.983 (0.958–1.000) | 0.176 (0.168–0.184) | 1.172 (1.147–1.195) |
| `dictionary_create_set_get_mutate` | 1,033 | 1,013 | 0.981 (0.955–1.010) | 0.224 (0.218–0.229) | 1.191 (1.160–1.209) |
| `packed_byte_array_create_index_read_write` | 483.3 | 32.45 | 0.067 (0.066–0.068) | 2.759 (2.481–2.920) | 0.136 (0.133–0.139) |
| `packed_int32_array_create_index_read_write` | 481.9 | 32.85 | 0.068 (0.066–0.071) | 0.517 (0.492–0.537) | 0.153 (0.152–0.154) |
| `packed_int64_array_create_index_read_write` | 630.9 | 76.21 | 0.121 (0.115–0.131) | 0.481 (0.430–0.517) | 0.336 (0.327–0.359) |
| `packed_float32_array_create_index_read_write` | 544.6 | 31.46 | 0.058 (0.056–0.061) | 0.138 (0.135–0.141) | 0.139 (0.136–0.143) |
| `packed_float64_array_create_index_read_write` | 548.6 | 30.46 | 0.056 (0.054–0.057) | 0.324 (0.311–0.349) | 0.132 (0.128–0.140) |
| `packed_string_array_create_index_read_write` | 995.2 | 33.19 | 0.033 (0.033–0.034) | 0.106 (0.086–0.116) | 0.048 (0.046–0.050) |
| `packed_vector2_array_create_index_read_write` | 913.9 | 35.05 | 0.038 (0.037–0.039) | 0.403 (0.307–0.975) | 0.113 (0.110–0.115) |
| `packed_vector3_array_create_index_read_write` | 901.4 | 34.96 | 0.039 (0.038–0.041) | 0.304 (0.201–0.352) | 0.108 (0.103–0.116) |
| `packed_vector4_array_create_index_read_write` | 937.8 | 36.03 | 0.038 (0.037–0.040) | 0.340 (0.327–0.355) | 0.097 (0.095–0.100) |
| `packed_color_array_create_index_read_write` | 962.6 | 38.94 | 0.040 (0.039–0.041) | 0.248 (0.215–0.358) | 0.098 (0.095–0.102) |
| `frame_mixed` | 148,138 | 131,565 | 0.888 (0.850–0.912) | 0.616 (0.591–0.639) | 0.440 (0.415–0.452) |
| `scene_churn` | 1,068,904 | 1,075,859 | 1.007 (0.981–1.031) | 0.974 (0.942–0.991) | 1.234 (1.195–1.259) |
| `data_pipeline` | 347,771 | 274,596 | 0.790 (0.760–0.808) | 0.249 (0.239–0.258) | 0.902 (0.896–0.910) |

- In the 11 scenarios where both writings run identical code, the geometric mean of "Recommended ÷ Default" ranges from `0.973` to `1.040`, within normal run-to-run measurement variance.
- In the 10 packed scenarios, recommended writing creates no engine containers and does different work from GDScript's engine `Packed*Array` (both recommended writing and C# measure native VM array operations here); see section 5.
- The `builtin_vector_method` result for recommended writing may be affected by loop-invariant hoisting; see section 5.

### 4.5 Per-frame callbacks

**Host A: GodotTSX, GodotJS, GDScript (2026-12-15 pre-optimization baseline)**

| Cell | Nodes | GodotJS (µs/frame) | GodotTSX (µs/frame) | GDScript (µs/frame) | GodotTSX time ÷ GodotJS time (below 1: GodotTSX faster) | GodotTSX time ÷ GDScript time (below 1: GodotTSX faster) |
| :--- | ---: | ---: | ---: | ---: | :--- | :--- |
| `empty` | 1000 | 538.4 | 549.1 | 189.1 | 1.020 (0.987–1.065) | 2.903 (2.809–2.967) |
| `empty` | 4000 | 2,293.6 | 2,686.9 | 861.2 | 1.171 (1.148–1.229) | 3.120 (2.967–3.221) |
| `method_call` | 1000 | 802.2 | 867.1 | 247.3 | 1.081 (1.052–1.130) | 3.506 (3.306–3.909) |
| `method_call` | 4000 | 3,218.3 | 3,702.1 | 1,083.3 | 1.150 (1.114–1.215) | 3.417 (3.244–3.622) |
| `signal_2arg` | 1000 | 325.6 | 420.6 | 204.0 | 1.292 (1.188–1.356) | 2.061 (2.013–2.125) |
| `signal_2arg` | 4000 | 1,414.3 | 1,809.8 | 967.6 | 1.280 (1.251–1.333) | 1.870 (1.808–1.960) |

- GodotTSX is slower than GodotJS in all 6 cells. `empty` with 1000 nodes is 1.020, with groups from 0.987 to 1.065; 1 group is below 1.
- GodotTSX is slower than GDScript in all 6 cells.

**Host B: GodotTSX, C#, GDScript (2026-12-29 `v0.1.2`)**

| Cell | Nodes | C# (µs/frame) | GDScript (µs/frame) | GodotTSX (µs/frame) | GodotTSX time ÷ C# time (below 1: GodotTSX faster) | GodotTSX time ÷ GDScript time (below 1: GodotTSX faster) |
| :--- | ---: | ---: | ---: | ---: | :--- | :--- |
| `empty` | 1000 | 152.6 | 177.9 | 201.8 | 1.323 (1.077–1.801) | 1.135 (1.094–1.280) |
| `empty` | 4000 | 707.2 | 817.7 | 918.7 | 1.299 (1.206–1.366) | 1.124 (0.980–1.175) |
| `method_call` | 1000 | 173.7 | 227.4 | 281.5 | 1.621 (1.516–1.788) | 1.238 (1.163–1.396) |
| `method_call` | 4000 | 787.4 | 977.0 | 1,242.5 | 1.578 (1.392–1.698) | 1.272 (1.163–1.427) |
| `signal_2arg` | 1000 | 65.6 | 177.9 | 167.4 | 2.551 (2.425–2.892) | 0.941 (0.912–0.998) |
| `signal_2arg` | 4000 | 291.2 | 852.4 | 757.9 | 2.602 (2.355–2.968) | 0.889 (0.839–0.946) |

- 6-cell geometric mean: GodotTSX ÷ C# is `1.755`, and GodotTSX ÷ GDScript is `1.090`.
- Compared with C#, GodotTSX is slower in all 6 cells. Compared with GDScript, GodotTSX is slower in the four `empty` and `method_call` cells (`empty` at 4000 nodes has 1 group at `0.980`) and faster in both `signal_2arg` cells (all 5 groups below 1).

---

## 5. Items that are not directly comparable

- **C# `frame_mixed` and `data_pipeline`**: the C# code uses managed collections for the Packed*Array part (`List<byte>` in `frame_mixed`; `List<byte>`, `List<string>`, `List<Vector3>` and `List<Color>` in `data_pipeline`) and does not call the engine's Packed*Array. It does different work from default writing and GDScript; when compared with recommended writing (which likewise replaces those portions with native JS arrays/cursors), that part of the workload compares V8 and .NET native memory operations alongside the remaining engine calls.
- **The 10 packed scenarios in C# and recommended writing**: GodotSharp's usual pattern is a managed array `T[]`, while recommended writing uses JS `TypedArray` (`Uint8Array` and so on), `string[]` and `Float32Array`. Neither creates engine-side `Packed*Array` containers or crosses the engine boundary, so both do different work from default writing and GDScript's engine `Packed*Array`; comparing recommended writing against C# on these 10 items reflects V8 vs .NET native array allocation and indexed read/write (wider C# group ranges in items like `packed_vector2_array` reflect .NET default tiered compilation).
- **`builtin_vector_method` in the recommended writing**: the vector in the loop does not change, so every iteration computes the same result. Once rewritten into local floating-point operations, V8 may move the computation out of the loop, and 1.75 ns per iteration may be below the real per-iteration cost.
- **GDScript `object_return_first_materialization` and `object_identity_cache_hit`**: GDScript has no script wrapper object step, so it measures less work than the JS options and C#.
- **Across hosts and runs**: host A is a self-built binary from 2026-12-14/15 (running the pre-optimization DLL) and host B is the official template (running the `v0.1.2` DLL on 2026-12-29); each run also has its own baseline processes and machine load. Times from different tables are not compared directly.

---

## 6. Reproduction

All commands run on Windows from the repository root. Do not modify repository files during a formal run: the GodotJS comparison and shipping comparison tools check the worktree, and a change makes the run fail.

**Prerequisite builds**

```powershell
# V8 13.6.233.17 prebuilt library
npm run bootstrap:v8-backend
# Host A: needs Godot 4.6.2-stable source in .tools/godot-4.6.2-src; the script fetches GodotJS source at a pinned commit
npm run build:windows-v8-canonical-common-host
# GodotTSX speed runtime and the test-probes build of the same source (the GodotJS comparison checks both)
node tools/native-runtime-build-toolchain/build-windows-v8.cjs --binding-profile=speed
node tools/native-runtime-build-toolchain/build-windows-v8.cjs --binding-profile=speed --test-probes
# Shipping runtimes (compact and speed profiles)
npm run build:native-runtime-windows-shipping-v8
```

**GodotJS comparison (release)**

```powershell
# The tool defaults to the compact profile, so speed has to be given explicitly; --run-id <dir-name> is optional
npm run benchmark:windows-v8-canonical-mechanisms -- --binding-profile=speed
```

**GodotJS comparison (shipping)**

```powershell
# 1. Export the package and run the untimed admission check (needs the official Godot 4.6.2 editor, set up as in chapter 01); prints the path of admission.json
node tools/windows-v8-canonical-commercial/shipping-comparison.cjs --admission
# 2. Formal run: pass the admission receipt and a completed release run directory
node tools/windows-v8-canonical-commercial/shipping-comparison.cjs --formal <admission.json> <release-run-dir> [--run-id=<dir-name>]
```

**Reference groups and per-frame groups**

```powershell
node tools/windows-v8-section17/run-reference-group.cjs --formal --host=host-a --run-id=<run-name>
node tools/windows-v8-section17/run-reference-group.cjs --formal --host=host-b --run-id=<run-name>
node tools/windows-v8-section17/run-per-frame-group.cjs --formal --host=host-a --run-id=<run-name>
node tools/windows-v8-section17/run-per-frame-group.cjs --formal --host=host-b --run-id=<run-name>
```

- Both tools also support `--admission` (untimed business checks only) and `--pilot` (one a/b control group only).
- Both tools prepare the projects for both hosts in their setup step, so the host B files and the .NET SDK described below are needed even for host A runs.
- After the host A and host B reference runs in this chapter, the reference group tool gained the recommended-writing process and runs the 10 packed scenarios in C# with managed arrays. Running `--formal` now gives the same set of processes as the "Recommended writing (host B)" run: 4 processes on host A and 5 on host B.

**Setting up host B**

Host B uses the official Godot 4.6.2 .NET files kept outside the repository. By default the tools look for a sibling directory of the repository named `godot-4.6.2-dotnet`; the environment variable `GODOTTSX_HOST_B_ROOT` can point to another directory. The directory must contain:

- `SHA512-SUMS.txt`, `Godot_v4.6.2-stable_mono_win64.zip` and `Godot_v4.6.2-stable_mono_export_templates.tpz` from the [official Godot 4.6.2 builds release](https://github.com/godotengine/godot-builds/releases/tag/4.6.2-stable);
- the extracted editor `editor/Godot_v4.6.2-stable_mono_win64/Godot_v4.6.2-stable_mono_win64.exe`, with `GodotSharp/Tools/nupkgs` next to it;
- the extracted export templates `export_templates/windows_release_x86_64.exe` and `export_templates/icudt_godot.dat`.

The tools check the two archive checksums recorded in `SHA512-SUMS.txt` and the SHA256 of the editor and export template executables. The .NET SDK must also be installed, with `dotnet` available on the command line.

---

Previous: [`TS2CPP v2` Class & Cross-Module C++20 Guide](./10_ts2cpp_v2_gdclass_guide.md) ｜ Related: [Performance, `defineStruct` & `ts2cpp` AOT](./06_performance_and_aot.md) ｜ Home: [Documentation Index](./README.md)
