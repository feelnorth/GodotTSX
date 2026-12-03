# JsBradge 有界 native-destroy drain 正式 Windows V8 对照结果

日期：2026-11-12  
Run：`windows-v8-canonical-mechanisms-20261112T072631Z-287316`  
合同：公开 GDExtension，`public-gdextension-v1`  
Host：`b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9`  
V8：`13.6.233.17`  
Runtime：`3d42c31feddba5cf1e9c71510a70f0f33248fea67e9ce14f460f71825dd03148`  

本次为五对独立进程、原 25 项场景、20 轮预热和 20 轮采样。所有进程 provenance、Host、Runtime 和 V8 版本均通过校验。表中 ratio 是 JsBradge/GodotJS 的几何均值，`<1` 表示 JsBradge 更快，upper 是 bootstrap upper bound。

## 25 项结果

| 项目 | ratio | upper | 预算/状态 |
| --- | ---: | ---: | --- |
| object_create_free | 0.9860 | 1.0248 | 通过 |
| object_return_first_materialization | 1.0383 | 1.0784 | 通过 |
| object_identity_cache_hit | 1.0397 | 1.0711 | 通过 |
| object_explicit_free | 0.9323 | 0.9741 | 通过 |
| node_parent_destroy | 1.0490 | 1.0860 | 通过 |
| method_call | 0.8576 | 0.9130 | 通过 |
| property_get_set | 0.9120 | 0.9506 | 通过 |
| vector3_write | 0.8742 | 0.9168 | 通过 |
| builtin_vector_method | 0.0148 | 0.0153 | 通过 |
| signal_callback | 0.9544 | 0.9875 | 通过 |
| array_create_push_get_mutate | 0.6163 | 0.6492 | 通过 |
| dictionary_create_set_get_mutate | 0.5429 | 0.5763 | 通过 |
| packed_byte_array_create_index_read_write | 0.5595 | 0.5927 | 通过 |
| packed_int32_array_create_index_read_write | 0.5749 | 0.6188 | 通过 |
| packed_int64_array_create_index_read_write | 0.6096 | 0.6470 | 通过 |
| packed_float32_array_create_index_read_write | 0.5544 | 0.5946 | 通过 |
| packed_float64_array_create_index_read_write | 0.6164 | 0.6630 | 通过 |
| packed_string_array_create_index_read_write | 0.8734 | 0.9357 | 通过 |
| packed_vector2_array_create_index_read_write | 0.6168 | 0.6487 | 通过 |
| packed_vector3_array_create_index_read_write | 0.7159 | 0.7606 | 通过 |
| packed_vector4_array_create_index_read_write | 0.7620 | 0.7991 | 通过 |
| packed_color_array_create_index_read_write | 0.7513 | 0.7859 | 通过 |
| frame_mixed | 0.7219 | 0.7521 | 通过 |
| scene_churn | 1.1840 | 1.2343 | 未通过相对预算 |
| data_pipeline | 0.9801 | 1.0407 | 通过 |

## 机制族与商业 workload

| 族/负载 | 几何均值 | upper | 状态 |
| --- | ---: | ---: | --- |
| object_lifecycle | 1.0081 | 1.0412 | 通过 |
| receiver_method_signature | 0.8576 | 0.9130 | 通过 |
| property_basic_value | 0.8929 | 0.9309 | 通过 |
| builtin_utility | 0.0148 | 0.0153 | 通过 |
| signal_callable | 0.9544 | 0.9875 | 通过 |
| variant_container | 0.5785 | 0.6120 | 通过 |
| packed_array | 0.7118 | 0.7560 | 通过 |
| frame_mixed | 0.7219 | 0.7521 | 通过 |
| scene_churn | 1.1840 | 1.2343 | 未通过 |
| data_pipeline | 0.9801 | 1.0407 | 通过 |

`frame_mixed` 的 JsBradge 最大 p50 为 `534,786.67 ns`，最大 p95 为 `609,773.33 ns`，均低于绝对预算。`scene_churn` 的五进程绝对几何均值为 JsBradge `1,868,780.08 ns`、GodotJS `1,578,366.94 ns`，差值约 `290.41 µs`。该负载的绝对检查通过，但相对 GodotJS 超过预算。`data_pipeline` 的绝对几何均值为 JsBradge `868,597.78 ns`、GodotJS `886,196.00 ns`。长期 session 没有证据，因此商业闭合仍为 false。

与上一批 51a3 的差异只能作为批次间观察，不能归因于本次 drain 改动。上一批 scene_churn ratio 为 `1.1240`，本批为 `1.1840`。本批次没有做旧 DLL 与新 DLL 同批 A/B。

原始完整报告：`.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261112T072631Z-287316/canonical-mechanism-report.json`

