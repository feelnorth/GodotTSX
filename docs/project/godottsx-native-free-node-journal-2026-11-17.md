# 原生销毁通知提前释放 Node 日志槽

## 回退归因

**实测。** 五个 `d9f2` 正式进程均收到 `GODOTTSX_V8_STRONG_NON_REF_WRAPPERS=1`，五个 `cfdca` 正式进程均未收到该开关。后者走默认 weak。两轮使用同一 b6c6 Host、V8 13.6.233.17、公开 GDExtension，GodotTSX workload 入口 SHA256 一致。实际耗时为五个逐进程均值的几何均值。

| 场景 | GodotTSX d9f2 strong → cfdca weak | GodotJS 同期两批 | GodotTSX / GodotJS | bootstrap upper |
| --- | ---: | ---: | ---: | ---: |
| `node_parent_destroy` | 3.400 → 4.150 µs/次 | 3.417 → 3.112 µs/次 | 0.9950 → 1.3339 | 1.0284 → 1.3650 |
| `scene_churn` | 1.819 → 1.721 ms/周期 | 1.686 → 1.518 ms/周期 | 1.0792 → 1.1340 | 1.1322 → 1.1520 |

正式记录为 `windows-v8-canonical-mechanisms-20261116T055154Z-39708` 和 `windows-v8-canonical-mechanisms-20261117T000209Z-7388`。**由实测推导。** 两个 GodotTSX 正式批次混合了 DLL、wrapper 策略及批次差异。`scene_churn` 的相对差距扩大时，两边的绝对耗时都下降。正式 `Object.connect(StringName, Callable, int)` 走普通生成方法，上一轮的 frame thunk 作用于 `connectTreeExited` 等类型化入口。

## 完整调用链与计数

- GodotJS 由 `ClassDB::instantiate` 创造 Node，按原生指针发布 `ObjectDB` 记录和 wrapper。非 Ref 对象持有强 `Global`。`add_child` 和 `remove_child` 经普通 V8 回调、接收者验证、Variant 参数、`MethodBind::call` 进入同一个 Godot Node 实现。`get_parent` 复用已发布的 wrapper，`connect` 经普通 MethodBind。`free` 经 `Object::callp`。父析构递归删除子 Node，instance-binding 回调注销 `ObjectDB` 记录与 wrapper。
- GodotTSX 通过公开 `classdb_construct_object`、实例绑定和 Runtime identity map 发布 record 与 wrapper。挂接和脱离走普通 V8 回调、receiver 与 Object 实参验证、公开 raw `ptrcall`、调用后 proof。`getParent` 从原 map 查找，`connect` 走普通 `native_signature_14`。显式 `free` 先撤销接收者再调用 `object_destroy`。Native free callback 同步撤销 identity，级联子节点走原批量队列，所属线程随后清除 token、V8 引用和 record。
- weak 的新生 Node 挂接状态可延迟到安全点。`node_parent_destroy` 的父节点也是尚未观察状态的新生 Node，因此给 child 执行即时挂接投影。child 的实例绑定已报告死亡后，其 Node 日志槽仍等到批量回收。批量阈值 256 大于日志上限 64，满载时一次成功投影可以令压力扫描重试，扫描会越过已死亡记录，再查询其它合格条目。

**实测。** 同一 `29d4b705` probes DLL、同 Host，用原负载各执行一轮非计时，只将一个计数边界挪到 `node_parent_destroy`。

| `node_parent_destroy` 的 10,000 次父子创建挂接及删除 | weak | strong |
| --- | ---: | ---: |
| 显式父销毁 / 子原生销毁入队 | 10,000 / 10,000 | 10,000 / 10,000 |
| identity 撤销 / 原生释放通知 | 20,000 / 20,000 | 20,000 / 20,000 |
| 新生 Node 日志入队 | 20,000 | 0 |
| 即时公开 Node 状态投影 | 10,000 | 0 |
| 压力扫描 / 扫描访问 | 7,644 / 489,216 | 0 / 0 |
| `nodeStateQueryCount` 的 Host 查询 | 30,579 | 0 |

`scene_churn` 的两种模式均通过原 25 场景×40 轮。其每轮 20,480 次原生销毁、20,736 次 identity 命中一致。weak 有 40,960 次状态投影准入和 20,480 次入队/取消。两种模式均为零即时投影、零状态查询、零压力扫描。场景逐个显式 `free` 的路径不会积压子节点死亡日志。

## Runtime 变更与安全性

对 Windows speed 公开 GDExtension，在**首次实际 native-free 且不是直接释放事务**的现有通知分支中，所属线程若发现该 record 仍有 Node 日志，立即用现有取消方法释放这一个死槽。保持同一个原生死亡队列和批量阈值。该日志只负责仍能改变挂接状态的对象的保活与后续观察。越过原生死亡点后，继续占槽没有状态收敛职责。适用于所有满足该生命周期条件的 Node，和类名、方法名、场景名无关。

- 现有对象 key、arena、绑定 epoch/generation、首次 `native_destroyed` CAS、同步 identity 撤销和 `queued_for_native_destroy` CAS 都先完成。直接释放走已有确认/取消分支，重复或旧世代通知仍由原 guard 拦截。
- 仅所属线程读取及改动日志链。所属线程的实际死亡通知已设 `native_destroyed=true`，原取消方法的 `still_live` 为 false，因此这个分支只改日志链和计数。持有公开绑定锁的 callback 内无需执行 V8、JS、Godot 调用、析构或第二个锁。非所属线程保持原原子发布，撤槽仍由所属线程收口。
- 队列 pin 与 `finalization_complete` 继续阻止提前复用。队列 drain 仍负责 root reset、token 清理、Ref/lease/信号事务和推进 generation。原回收路径上的取消检查继续覆盖剩余路径。存活 Node 的 weak/strong 根切换及孤儿 GC 保留。

## 性能、包体、矩阵及验收

- 性能目标是阻止已死亡记录把日志占满，删除由这类占槽触发的**整轮压力遍历和无关状态查询**。记录原出生、原生死亡、identity 撤销及队列发布保持等量。真正存活且排队的 Node 仍需原压力处理，`scene_churn` 实测没有这段扫描成本。
- 代码只进入 Windows V8 speed/probes 的现有 Runtime 编译单元。无新导出、字段、堆分配或 SDK 数据。包体以新旧 DLL 字节数验收。Windows compact 不编译该分支。Android、微信、抖音各保持冻结，本改动的 Windows 分支不作为这三个平台的收益依据。
- 维护成本为在死亡通知入口复用一个现有撤销操作，加一组验证撤槽时机及非所属线程边界的检查。没有新增缓存、协议或收集器。
- Amdahl 上限依赖被删压力处理占比 `f`，理想加速为 `1 / (1 - f)`。计数能界定删除多少调用，当前没有同模式分段计时估计 `f`。不从跨批的时间差反推扫描成本。
- 参照实现已经以非 Ref 强引用规避挂接日志。即使其后来补齐弱引用和同样的死槽释放，GodotTSX 的公开 GDExtension 部署、自动孤儿 GC 语义、Windows speed/compact、TS 绑定及构建诊断仍各自成立。
- 验证先用同一原父子负载重查调用计数、销毁通知与 identity 撤销，再跑原调用安全、会话及 25×40 完整非计时负载。性能需在相同 wrapper 策略下验收。

## 验证结果

**实测。** Windows speed release `e47f878d8bfe5b796f548f330a4829556bd90067749d534d0cb1f7c8324ca1a4` 为 70,024,704 字节，比 `cfdca` 小 512 字节。probes `b0386f50326d44e17fa926e44d75629db52a983796f8404adc0c1df2fc2249a7` 为 70,537,728 字节。两份 DLL 的 source fingerprint 均为 `2204ca3eb75d7eaabc57c8868f09405f0e8280057c90ce460628fc18429bedb9`。对比旧版 provenance，唯一不同的 Runtime 源文件为 `v8_typed_object_arena.cpp`。

**实测。** 在 `1794881780976-33596-test-probes-weak` 的 10,000 次父子销毁中，7,644 次压力扫描、489,216 次访问与 30,579 次 Host 查询均为零。10,000 次即时状态投影、10,000 次显式父销毁、10,000 次子销毁入队、20,000 次 identity 撤销与原数据相同。批量回收仍先完成 9,984 个子 record，其余 16 个在后续边界清理。`1794881771229-29020-test-probes-strong` 的两项场景计数与旧 strong 一致。

**实测。** 默认 weak 的两份 DLL 各完成 25 场景×40 轮，1,000 个可观测结果、checksum 与同策略旧版一致。销毁和 GC 队列、Node 日志、活跃记录及引擎绑定退出归零。release 记录 `1794881921893-46312/release-full-nontiming-v2`，probes 记录 `1794882140742-31016/test-probes-full-nontiming-v2`，均在 `.generated-checks/windows-v8-public-gdextension-full-nontiming/`。每个 probes 场景周转计数窗口仍有 20,480 次销毁和 20,736 次 identity 命中，压力查询为零。

调用安全与会话回归在 release 和 probes 都通过。官方 Godot 导出模板上的 Object Host arena 和两份产物的 typed return carrier 通过，含脱树 GC、父子级联、重入、旧 wrapper 拒绝及退出清理。`binding-plan` 两个运行进程均退出 0 并生成 `report.ok=true`，外层校验仍因已有的 `v8_typed_bindings.cpp` 历史哈希不匹配退出 1。该校验失败作为验收缺项保留。

原 `cfdca` 的 strong 非计时首轮 release 和 probes 各达到 300 秒 watchdog，后续原预算下均完成。误改的 Fast API 入口已精确撤回，最终补丁在运行中的公开 GDExtension 生命周期路径。

**未验证。** 新版正式耗时。离线准入已核对 `e47f`、b6c6、V8 `13.6.233.17` 与 `public-gdextension`。下一次正式执行需单次授权，固定 `GODOTTSX_V8_STRONG_NON_REF_WRAPPERS=0`，与 `cfdca` 的 weak 策略一致，原五对进程、25 场景和预算。
