# Performance Comparison: GodotTSX, GodotJS, GDScript and C#

**English** | [简体中文](../zhcn/11_performance_comparison.md)

This chapter records measured results for GodotTSX and three other Godot scripting options on the same Windows machine: GodotJS, statically typed GDScript, and Godot C# (.NET). The data comes from 7 formal runs on 2026-12-14 and 2026-12-15. Every number in the tables is computed from the raw per-round timings of each process. Results where GodotTSX is slower are listed the same way as the others. This chapter will be re-measured and updated after later optimization work.

Comparisons are made only within one host and one run. Numbers from different hosts or different runs are not compared directly; section 2.2 explains why.

---

## 1. Summary

All ratios below are "GodotTSX time ÷ other time". Below 1 means GodotTSX is faster.

- **GodotJS (host A)**: in the release run, GodotTSX took less time than GodotJS in all 25 scenarios, with ratios from 0.012 to 0.986. Three scenarios had groups with a ratio above 1: `object_return_first_materialization` (0.986, 2 groups above 1), `node_parent_destroy` (0.918, 1 group at 1.113) and `scene_churn` (0.977, 1 group at 1.020). In the shipping package run, GodotTSX also took less time in all 25 scenarios, with ratios from 0.014 to 0.936; `signal_callback` (0.936) had 1 group at 1.055.
- **GDScript**: on host A, GodotTSX was slower in 23 scenarios (1.095 to 4.507) and faster in `property_get_set` (0.882) and `builtin_vector_method` (0.230). On host B, GodotTSX was slower in 24 scenarios (1.029 to 5.635) and faster only in `builtin_vector_method` (0.260).
- **C# (host B)**: of the 15 scenarios both sides ran, GodotTSX was slower in 8: `property_get_set` 10.362, `method_call` 7.905, `vector3_write` 4.045, `object_identity_cache_hit` 3.043, `builtin_vector_method` 2.510, `signal_callback` 2.289, `scene_churn` 1.223, `object_create_free` 1.075. It was faster in 5: `array_create_push_get_mutate` 0.272, `dictionary_create_set_get_mutate` 0.389, `object_explicit_free` 0.898, `object_return_first_materialization` 0.905, `node_parent_destroy` 0.932. In `frame_mixed` (1.796) and `data_pipeline` (0.612) the C# code uses managed arrays instead of engine `Packed*Array`, so no faster/slower conclusion is drawn for these two. C# did not run the 10 packed scenarios.
- **Per-frame callbacks**: on host A, GodotTSX frame time was 1.020 to 1.292 times GodotJS and 1.870 to 3.506 times GDScript. On host B, it was 3.604 to 5.884 times C# and 1.956 to 3.825 times GDScript.
- **Recommended writing (host B)**: compared with the default writing, the time ratio was 0.746 for `vector3_write`, 0.185 for `builtin_vector_method`, 0.930 for `frame_mixed` and 0.782 for `data_pipeline`. The packed scenarios came out at 0.014 to 0.084, but the recommended writing no longer creates engine containers, so it does different work (see section 5).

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
| GodotTSX (release) | Windows runtime DLL with the `speed` binding profile (the default for new V8 projects on Windows and Android), SHA256 `8afd9526b420b63617e211079ac8061ee560d6613e288bbdbf8d9edd96865804`, V8 13.6.233.17 |
| GodotTSX (shipping) | Shipping runtime DLL (`speed` profile), SHA256 before export `128dd89969d338c56aa6fdf8fed14284dc8d22004b2bceeb78d0cb9a7587fa66`. Exported into a package by the official Godot 4.6.2 editor with host A as the export template: the script is stored as V8 bytecode in the PCK, the runtime DLL in the package is produced from the DLL above by the export step (SHA256 `33077ed3cf1351daa74c2306e1119c3c7181d0eac81ee6ca827b630c08c28abe`), and the package executable is host A. The package does not report its V8 version at run time; 13.6.233.17 comes from the build record |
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
- Each formal run was executed once and no results were picked. The one exception is the shipping comparison: its first formal run stopped in group 4 because a file in the repository changed during the run, and the tool's worktree consistency check made a GodotJS process exit with a non-zero status. That run produced no results. A complete rerun with the same package followed, and this chapter uses the rerun.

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
| Reference group (host A) | 2026-12-15 | A | GodotTSX a, GodotTSX b, GDScript | GodotTSX | 1.0004 | 0.99–1.01 | 0.965–1.018 | 16%–47% |
| Reference group (host B) | 2026-12-15 | B | GodotTSX a, GodotTSX b, C#, GDScript | GodotTSX | 0.9974 | 0.99–1.01 | 0.965–1.028 | 17%–40% |
| Recommended writing (host B) | 2026-12-15 | B | GodotTSX a, GodotTSX b, GodotTSX recommended, C#, GDScript | GodotTSX | 0.9964 | 0.99–1.01 | 0.968–1.014 | 15%–22% |
| Per-frame group (host A) | 2026-12-15 | A | GodotJS a, GodotJS b, GodotTSX, GDScript | GodotJS | 0.9996 | 0.98–1.02 | 0.991–1.006 | 28%–41% |
| Per-frame group (host B) | 2026-12-15 | B | GodotTSX a, GodotTSX b, C#, GDScript | GodotTSX | 0.9885 | 0.98–1.02 | 0.947–1.021 | 30%–41% |

- The overall A/A of all 7 runs is inside its valid range. Only the `empty_1000` cell of the per-frame group (host B) has an A/A of 0.947, below 0.95, so that cell has a larger error.
- Whole-machine CPU usage is the average busy share of all logical processors measured by the coordinator over each group, including the measured processes themselves. For the per-frame groups it is the average over the group's 6 cells.
- In the "Recommended writing (host B)" run, 4 of the 5 C# processes had not finished JIT optimization in several scenarios. This chapter therefore does not use the C# or GDScript numbers from that run, only its "recommended ÷ default" ratios.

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
- Frames run in chunks of 13, and the first frame of each chunk is discarded. 60 frames (5 chunks) are used for warm-up and 180 frames (15 chunks) are timed. Processes take turns chunk by chunk, and the cell order rotates per group. At the end, every node's accumulated value is checked.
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

### 4.2 GodotTSX vs GDScript (host A)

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

### 4.3 GodotTSX vs C# and GDScript (host B)

| Scenario | C# (ns) | GDScript (ns) | GodotTSX (ns) | GodotTSX time ÷ C# time (below 1: GodotTSX faster) | GodotTSX time ÷ GDScript time (below 1: GodotTSX faster) |
| :--- | ---: | ---: | ---: | :--- | :--- |
| `object_create_free` | 2,071 | 1,232 | 2,226 | 1.075 (1.025–1.104) | 1.806 (1.783–1.839) |
| `object_return_first_materialization` | 20,737 | 17,505 | 18,775 | 0.905 (0.881–0.926) | 1.073 (1.051–1.096) |
| `object_identity_cache_hit` | 40.04 | 72.33 | 121.8 | 3.043 (2.901–3.194) | 1.685 (1.578–1.819) |
| `object_explicit_free` | 1,002 | 368.6 | 899.9 | 0.898 (0.858–0.919) | 2.441 (2.242–2.709) |
| `node_parent_destroy` | 2,876 | 1,368 | 2,682 | 0.932 (0.866–0.963) | 1.960 (1.879–2.053) |
| `method_call` | 9.17 | 34.46 | 72.46 | 7.905 (7.317–8.221) | 2.103 (1.808–2.294) |
| `property_get_set` | 14.40 | 145.0 | 149.2 | 10.362 (9.683–11.256) | 1.029 (0.921–1.139) |
| `vector3_write` | 46.22 | 131.0 | 187.0 | 4.045 (3.882–4.176) | 1.428 (1.339–1.503) |
| `builtin_vector_method` | 3.85 | 37.14 | 9.67 | 2.510 (2.411–2.642) | 0.260 (0.244–0.282) |
| `signal_callback` | 144.7 | 195.3 | 331.2 | 2.289 (2.191–2.411) | 1.696 (1.632–1.789) |
| `array_create_push_get_mutate` | 6,088 | 886.5 | 1,654 | 0.272 (0.258–0.293) | 1.866 (1.790–2.073) |
| `dictionary_create_set_get_mutate` | 4,784 | 905.3 | 1,861 | 0.389 (0.380–0.401) | 2.056 (2.021–2.120) |
| `packed_byte_array_create_index_read_write` | not run | 257.0 | 784.8 | not run | 3.053 (3.019–3.094) |
| `packed_int32_array_create_index_read_write` | not run | 224.5 | 793.4 | not run | 3.534 (3.411–3.774) |
| `packed_int64_array_create_index_read_write` | not run | 231.6 | 917.2 | not run | 3.960 (3.782–4.375) |
| `packed_float32_array_create_index_read_write` | not run | 234.8 | 814.1 | not run | 3.467 (3.340–3.667) |
| `packed_float64_array_create_index_read_write` | not run | 236.5 | 808.2 | not run | 3.418 (3.318–3.530) |
| `packed_string_array_create_index_read_write` | not run | 714.4 | 2,118 | not run | 2.965 (2.895–3.108) |
| `packed_vector2_array_create_index_read_write` | not run | 322.7 | 1,695 | not run | 5.251 (5.088–5.346) |
| `packed_vector3_array_create_index_read_write` | not run | 334.7 | 1,886 | not run | 5.635 (5.403–5.906) |
| `packed_vector4_array_create_index_read_write` | not run | 378.8 | 2,043 | not run | 5.391 (5.201–5.873) |
| `packed_color_array_create_index_read_write` | not run | 405.3 | 2,023 | not run | 4.991 (4.793–5.256) |
| `frame_mixed` (C# does different work) | 240,764 | 308,617 | 432,423 | 1.796 (1.741–1.833) | 1.401 (1.339–1.444) |
| `scene_churn` | 1,163,851 | 886,822 | 1,422,934 | 1.223 (1.180–1.250) | 1.605 (1.534–1.653) |
| `data_pipeline` (C# does different work) | 1,182,139 | 316,585 | 723,249 | 0.612 (0.602–0.633) | 2.285 (2.219–2.397) |

- C#: of the 13 comparable scenarios, GodotTSX is slower in 8 and faster in 5, and all 5 groups point the same way in each of them.
- GDScript: GodotTSX is slower in 24 scenarios and faster only in `builtin_vector_method`. `property_get_set` is 1.029 with groups from 0.921 to 1.139, so some groups are above 1 and some below.
- "not run": C# skipped the 10 packed scenarios in this run; section 5 gives the reason. In `frame_mixed` and `data_pipeline` the C# code does different work, so those ratios are for reference only.

### 4.4 Recommended writing (host B)

The recommended writing changes only the scenarios below; the other 11 scenarios run identical code on both sides. The data comes from the "Recommended writing (host B)" run and is compared with GodotTSX a (default writing) from the same run.

- `vector3_write`: `rootNode.position = new Vector3(...)` written in a typed TypeScript module. The release build rewrites it into scalar writes and does not allocate a `Vector3` object.
- `builtin_vector_method`: `normalized()` and `dot()` on a local `Vector3`, rewritten by the release build into local floating-point operations.
- The 10 packed scenarios: JS arrays instead of engine `Packed*Array`. Numeric types use `Uint8Array(1)`, `Int32Array(1)`, `BigInt64Array(1)`, `Float32Array(1)` and `Float64Array(1)`; String uses `string[]`; Vector2, Vector3, Vector4 and Color use a `Float32Array` of length 2 to 4.
- `frame_mixed`: the Vector3 part as above, the PackedByteArray part replaced by `Uint8Array(1)`, and all other engine calls unchanged.
- `data_pipeline`: the Packed*Array part replaced by `Uint8Array(1)`, `string[]` and `defineStruct` cursors (inlined at build time); the Array, Dictionary and TypedArray engine round trips unchanged.

| Scenario | Default writing (ns) | Recommended writing (ns) | Recommended time ÷ default time (below 1: recommended faster) |
| :--- | ---: | ---: | :--- |
| `vector3_write` | 171.2 | 127.6 | 0.746 (0.705–0.797) |
| `builtin_vector_method` | 9.31 | 1.72 | 0.185 (0.183–0.189) |
| `packed_byte_array_create_index_read_write` | 732.9 | 33.38 | 0.046 (0.043–0.047) |
| `packed_int32_array_create_index_read_write` | 728.3 | 34.26 | 0.047 (0.045–0.049) |
| `packed_int64_array_create_index_read_write` | 888.3 | 74.49 | 0.084 (0.079–0.086) |
| `packed_float32_array_create_index_read_write` | 770.9 | 34.84 | 0.045 (0.044–0.046) |
| `packed_float64_array_create_index_read_write` | 764.2 | 30.66 | 0.040 (0.039–0.043) |
| `packed_string_array_create_index_read_write` | 2,043 | 27.79 | 0.014 (0.013–0.014) |
| `packed_vector2_array_create_index_read_write` | 1,635 | 36.01 | 0.022 (0.021–0.023) |
| `packed_vector3_array_create_index_read_write` | 1,842 | 35.46 | 0.019 (0.019–0.020) |
| `packed_vector4_array_create_index_read_write` | 1,908 | 36.43 | 0.019 (0.018–0.020) |
| `packed_color_array_create_index_read_write` | 1,889 | 38.62 | 0.020 (0.020–0.021) |
| `frame_mixed` | 401,432 | 373,187 | 0.930 (0.916–0.949) |
| `data_pipeline` | 685,092 | 535,401 | 0.782 (0.767–0.800) |

- In the 11 scenarios where both sides run identical code, this ratio ranged from 0.941 to 1.026. Differences within about 6% between the two sides can therefore not be attributed to the change in writing.
- In the packed scenarios the recommended writing creates no engine containers and does different work from the default writing; see section 5.
- The `builtin_vector_method` result for the recommended writing may be affected by loop-invariant hoisting; see section 5.

### 4.5 Per-frame callbacks

**Host A: GodotTSX, GodotJS, GDScript**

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

**Host B: GodotTSX, C#, GDScript**

| Cell | Nodes | C# (µs/frame) | GDScript (µs/frame) | GodotTSX (µs/frame) | GodotTSX time ÷ C# time (below 1: GodotTSX faster) | GodotTSX time ÷ GDScript time (below 1: GodotTSX faster) |
| :--- | ---: | ---: | ---: | ---: | :--- | :--- |
| `empty` | 1000 | 185.9 | 192.5 | 669.9 | 3.604 (2.824–4.789) | 3.480 (2.904–4.229) |
| `empty` | 4000 | 709.0 | 830.5 | 2,784.7 | 3.928 (3.690–4.087) | 3.353 (3.123–3.653) |
| `method_call` | 1000 | 164.3 | 210.9 | 806.9 | 4.912 (4.648–5.299) | 3.825 (3.728–4.071) |
| `method_call` | 4000 | 779.6 | 1,039.2 | 3,763.0 | 4.827 (4.463–5.088) | 3.621 (3.394–3.885) |
| `signal_2arg` | 1000 | 80.2 | 178.2 | 404.7 | 5.048 (4.910–5.188) | 2.271 (2.130–2.378) |
| `signal_2arg` | 4000 | 360.3 | 1,083.7 | 2,120.1 | 5.884 (5.664–6.284) | 1.956 (1.640–2.181) |

- GodotTSX is slower than both C# and GDScript in all 6 cells.
- The `empty` cell with 1000 nodes has an A/A of 0.947 and a wide group range (2.824 to 4.789), so its error is larger than in the other cells.

---

## 5. Items that are not directly comparable

- **C# `frame_mixed` and `data_pipeline`**: the C# code uses managed collections for the Packed*Array part (`List<byte>` in `frame_mixed`; `List<byte>`, `List<string>`, `List<Vector3>` and `List<Color>` in `data_pipeline`) and does not call the engine's Packed*Array, so it does different work from the other sides. The ratios are for reference only, and no faster/slower conclusion is drawn.
- **C# packed scenarios**: GodotSharp has no engine-side Packed*Array container type; the usual C# writing is a managed array `T[]`, which does not call the engine's Packed*Array API. C# skipped these 10 scenarios in the formal host B run.
- **Packed scenarios in the recommended writing**: they use JS typed arrays (`Uint8Array` and so on), `string[]` and `Float32Array`, create no engine containers and do not cross the engine boundary, so they do different work from the default writing and from GDScript's Packed*Array. Comparing them with the C# managed-array writing would compare how V8 and .NET each handle arrays, with no engine interaction involved; in the run that measured the recommended writing, C# showed GC spikes in some rounds. This chapter does not give that comparison.
- **`builtin_vector_method` in the recommended writing**: the vector in the loop does not change, so every iteration computes the same result. Once rewritten into local floating-point operations, V8 may move the computation out of the loop, and 1.72 ns per iteration may be below the real per-iteration cost.
- **GDScript `object_return_first_materialization` and `object_identity_cache_hit`**: GDScript has no script wrapper object step, so it measures less work than the JS options and C#.
- **Across hosts and runs**: host A is a self-built binary and host B is the official template; each run also has its own baseline processes and machine load. Times from different tables are not compared directly.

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
