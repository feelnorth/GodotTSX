# Windows V8 public GDExtension 正式 speed 结果

日期：2026-11-13  
正式 run：`windows-v8-canonical-mechanisms-20261113T012625Z-286592`  
报告：`.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261113T012625Z-286592/canonical-mechanism-report.json`

这次使用公开 GDExtension 合同执行了一次原合同正式测量。两边共用同一个 b6c6 Host 和 V8，五对独立进程，原 25 个场景，20 轮预热和 20 轮采样。没有重试或补样。

输入身份如下。

- Host：`b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9`
- GodotTSX release DLL：`1eb067c3bb3fab5b6a651fa4a78c1185d8a8f300638e18f253d93d409d3c6d82`
- Runtime：public GDExtension v1，speed profile，V8 `13.6.233.17`
- GodotJS source commit：`b1d8b3f4d4688d216657364ddc53db0813444411`
- 五对进程和原始样本：`.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261113T012625Z-286592/`

表中的平均值是五个正式进程的平均 `avgNs`。`几何比` 是正式统计使用的五进程几何均值比值。`bootstrap 上界` 是 95% 单侧比值上界。比值小于 1 表示 GodotTSX 更快。

| 场景 | GodotTSX 平均 ns | GodotJS 平均 ns | 平均比 | 几何比 | bootstrap 上界 | 结果 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| object_create_free | 2802.552 | 2645.304 | 1.059444 | 1.056781 | 1.093676 | 通过 |
| object_return_first_materialization | 23012.624 | 21853.859 | 1.053023 | 1.052314 | 1.071021 | 通过 |
| object_identity_cache_hit | 164.706 | 167.046 | 0.985990 | 0.986154 | 0.997787 | 通过 |
| object_explicit_free | 1126.941 | 1171.765 | 0.961747 | 0.960524 | 0.990128 | 通过 |
| node_parent_destroy | 3472.560 | 3295.793 | 1.053634 | 1.052815 | 1.076678 | 通过 |
| method_call | 84.677 | 103.066 | 0.821582 | 0.820799 | 0.839810 | 通过 |
| property_get_set | 173.942 | 205.088 | 0.848133 | 0.848321 | 0.878671 | 通过 |
| vector3_write | 800.654 | 843.095 | 0.949660 | 0.949922 | 0.964471 | 通过 |
| builtin_vector_method | 11.454 | 805.144 | 0.014226 | 0.014236 | 0.014521 | 通过 |
| signal_callback | 402.749 | 422.048 | 0.954273 | 0.955436 | 0.982854 | 通过 |
| array_create_push_get_mutate | 1887.064 | 2979.118 | 0.633430 | 0.632293 | 0.649493 | 通过 |
| dictionary_create_set_get_mutate | 2146.270 | 3847.450 | 0.557842 | 0.557321 | 0.571405 | 通过 |
| packed_byte_array_create_index_read_write | 750.132 | 1218.879 | 0.615428 | 0.614180 | 0.635605 | 通过 |
| packed_int32_array_create_index_read_write | 792.328 | 1316.816 | 0.601700 | 0.601427 | 0.618639 | 通过 |
| packed_int64_array_create_index_read_write | 956.967 | 1489.632 | 0.642418 | 0.642078 | 0.658941 | 通过 |
| packed_float32_array_create_index_read_write | 766.561 | 1317.815 | 0.581691 | 0.581143 | 0.596274 | 通过 |
| packed_float64_array_create_index_read_write | 884.797 | 1363.371 | 0.648977 | 0.647504 | 0.676678 | 通过 |
| packed_string_array_create_index_read_write | 2335.769 | 2676.696 | 0.872631 | 0.871569 | 0.889996 | 通过 |
| packed_vector2_array_create_index_read_write | 2655.974 | 4215.395 | 0.630065 | 0.629741 | 0.648308 | 通过 |
| packed_vector3_array_create_index_read_write | 3194.463 | 4378.464 | 0.729585 | 0.728287 | 0.748698 | 通过 |
| packed_vector4_array_create_index_read_write | 3581.799 | 4407.172 | 0.812720 | 0.810950 | 0.834664 | 通过 |
| packed_color_array_create_index_read_write | 3712.816 | 4734.206 | 0.784253 | 0.782215 | 0.810717 | 通过 |
| frame_mixed | 518298.967 | 719461.933 | 0.720398 | 0.719437 | 0.734407 | 通过 |
| scene_churn | 1950476.000 | 1610682.500 | 1.210962 | 1.209827 | 1.238863 | 未通过 |
| data_pipeline | 919492.933 | 909363.100 | 1.011139 | 1.009642 | 1.039943 | 通过 |

机制族统计如下。

| 机制族 | 几何比 | bootstrap 上界 | 通过 |
| --- | ---: | ---: | --- |
| object_lifecycle | 1.020909 | 1.042089 | 是 |
| receiver_method_signature | 0.820799 | 0.839810 | 是 |
| property_basic_value | 0.897685 | 0.915036 | 是 |
| builtin_utility | 0.014236 | 0.014521 | 是 |
| signal_callable | 0.955436 | 0.982854 | 是 |
| variant_container | 0.593624 | 0.609232 | 是 |
| packed_array | 0.733593 | 0.745989 | 是 |

三个商业工作负载的几何比为 `frame_mixed=0.719437`、`scene_churn=1.209827`、`data_pipeline=1.009642`。因此正式报告的 `canonicalMechanismMatrixClosed` 为 true，scene_churn 相对预算和 long-session 证据仍是 blocker。报告中的 `windowsCanonicalCommercialClosed`、`finalCommercialClaimAllowed` 和 `crossPlatformSynchronizationAllowed` 仍为 false。

这次结果证明当前公开 GDExtension 路线已经在方法、属性、builtin、signal、容器、packed array 和 frame_mixed 上达到合同门槛。对象生命周期族整体通过预算，但其五个场景的绝对成本仍普遍高于 GodotJS。scene_churn 是当前唯一的性能 blocker，不能用其它 24 项的收益抵消。
