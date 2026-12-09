# C 批阶段记录 · 2026-12-09

B 批验收提交为 `cd2fefbd`。C15 的回收顺序和显式 `free()` 分别在 `4cbc30cf` 和 `777f38f6` 修复。E5 已提交 13 个回归入口的迁移。另查到 JS 延迟销毁入口在对象区耗尽后仍能取得有效票据，已依 E5 暂停。E3 和 P3 已有代码提交及单项回归，端到端验证待完成。E4 测量已完成。

## C15 · 两条记录回收路径

`recycle_record_on_owner_thread` 在完成可选 detach 后、调用 `advance_generation` 前无条件清除两个 Host ID、释放确认位和 Host key。两个 ID 使用 release 写入。正常分支仍调用 `reset_record_for_free_list`。普通 detach 和调用者已 detach 的路径共用这段逻辑。

`python tests/v8-arena-recycle-regression.py` 从当前源码提取回收函数、generation 上限及推进函数，编译独立 MSVC 用例。该用例已接入 `test:v8-speed-correctness`。下表的两条回收路径分别执行并得到相同结果。

| 初始 generation | 修改前的 Host ID / Host generation / key / 确认位 | 修改后 | 最终 generation | 耗尽 | 空闲列表条数 |
| ---: | --- | --- | ---: | --- | ---: |
| 11 | 0 / 0 / 0 / false | 0 / 0 / 0 / false | 12 | 否 | 1 |
| 4294967295 | 7 / 4294967295 / 42 / true | 0 / 0 / 0 / false | 0 | 是 | 0 |

修改前退出 1，两条耗尽路径都失败。修改后退出 0，四组通过。`tests/v8-typed-object-arena-regression.cjs` 直接读取当前源码后，原有的清零顺序断言也已通过。

## C15 · 显式 free 的准入

`777f38f6` 在 `dispose_validated_receiver` 的所有权及销毁检查前识别对象区耗尽；JS 绑定直接走普通 receiver 失效的报错路径。生产调用方只有 JS `free()`，另一处调用来自 RefCounted 测试探针。

`python tests/v8-arena-recycle-regression.py` 还编译了当前 JS free 回调与 receiver 准入函数。修复前退出 1，两个 profile 在耗尽状态下均进入销毁替身。修复后退出 0，原四组回收用例和十组 free 用例全部通过。耗尽时普通对象和 RefCounted 均返回 `JSB_OBJECT_DISPOSED`，销毁调用与旧信号错误读取均为 0。未耗尽时普通对象可释放，RefCounted 返回 `JSB_TYPE_MISMATCH`，事务自身返回失败时仍传递原有错误。`node tests/v8-typed-object-arena-regression.cjs` 退出 0。

## E5 · 延迟销毁仍可取得票据

生成的 Node 绑定将 JS `queueFree()` 映射到 Godot `queue_free`，方法编号为 3005，处理模式为 `DEFERRED_QUEUE_FREE`。`dispatch_v8_generated_destructive_method` 在没有普通 receiver 准入检查的情况下，通过 `binding_registry` 和 `prepare_disposal_ticket` 取得记录。后者核对对象自身的 generation、原生指针和所有权所需信息，却没有检查对象区的 `generation_exhausted`。接下来的 `commit_validated_deferred_disposal` 检查票据；没有信号连接时，准备信号事务后可进入延迟销毁操作。这三个函数与基线 `e29590f1` 的定义相同。

MSVC 用例从当前源码提取普通 receiver 上下文校验、registry 获取、票据结构和带 epoch、generation 参数的票据准入函数。输入为同一对象区中另一条仍有效、已有原生指针的成员记录，epoch 为 7，generation 为 11，固定在 owner 线程。仅执行准入检查。

| profile | 耗尽 | 普通 receiver 准入 | 延迟销毁票据 | 票据含对象 |
| --- | --- | --- | --- | --- |
| compact、speed | 否 | 通过 | 通过 | 是 |
| compact、speed | 是 | 拒绝 | 通过 | 是 |

按“耗尽后脚本方法应拒绝”判定，两个可执行文件都退出 1。本机复现命令为 `python .generated-checks/batch-c-20261209/queue-free-admission/run.py`，同目录的 `result.log` 保存原始输出。此用例没有启动 Godot 或实际对节点排队。共享的 `prepare_disposal_ticket` 还由对象区内部的 `dispose` 调用。建议将此次新增修复限定在 JS 延迟销毁派发入口，耗尽时直接返回 `JSB_OBJECT_DISPOSED`。E5 中对应销毁事务断言已保留。

## E3 和 P3 · 已提交的单项改动

- E3 提交 `44bcf2c9`。单体链接从 SCons 的具体 shipping 产物记录读取配置和目标文件，核对基础产物 provenance、目标文件集合和内容签名；最终打戳的 DLL 或 SO 按 SHA256 保存链接记录。`node tests/aot-link-inputs-regression.cjs` 退出 0。只读核对本机 B 批缓存时，Android compact arm64 的 65 个目标文件及 SO 全部匹配；Windows compact 的 SCons 记录对应更早的 DLL，有 13 个目标文件的内容不匹配。正式导出验证留到 C 批统一重编后。
- P3 提交 `518a0a90`。对可证明的引擎签名生成 godot-cpp 类型方法调用，复用其缓存的 MethodBind 与 ptrcall。循环方法和每帧钩子在入口解码数值常量。生成代码回归在修改前缺少 `get_position` 调用，修改后 `node tests/gdclass-aot-hot-path-regression.cjs` 退出 0。1000 个节点的帧时间和一百万次数值循环的 C++20/V8 实测仍待完成。

## C 批剩余验证

在提交 `e0882dba` 上逐一运行 13 个已迁移入口以及 C15 独立用例，退出码全部为 0。已迁移的 E5 回归覆盖 arena 回收、生成标量入口、Fast API、原生计划准入、参数分类、调用后状态刷新、异常定位和 lease。其余反向补丁链和全批门禁仍待处理。E5 全部迁移后还需在临时工作区给四个指定源文件加注释，再运行所有改过的静态测试。C 批原生运行库尚未重编，provenance、H1 安装和状态文档里程碑留待最终一次构建。R3 商业安全门禁为**待审核者运行**。

## E4 · Windows V8 speed 的帧间隔

同一场景在根节点下创建 100 或 1000 个挂载 `Moving.ts` 的节点，每个节点在 `_process` 中对导出字段 `ticks` 加一。预热 5 帧后按 `Time.get_ticks_usec()` 采集根节点相邻两次回调的间隔，持续至少 60 秒。逐一读取节点的计数，四组的最小值和最大值相等。分位数取排序后第 `ceil(p × 帧数)` 个样本。

| 运行方式 | 节点 | 采样秒数 | 帧间隔数 | 每节点回调计数 | p50 (ms) | p95 (ms) | p99 (ms) | 最大 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| release | 100 | 60.008 | 6903 | 6908 | 7.376 | 15.728 | 26.021 | 197.162 |
| shipping | 100 | 60.003 | 8693 | 8698 | 6.900 | 6.943 | 7.862 | 25.291 |
| release | 1000 | 60.067 | 314 | 319 | 180.189 | 248.571 | 344.109 | 412.302 |
| shipping | 1000 | 60.001 | 8695 | 8700 | 6.898 | 6.933 | 7.000 | 17.096 |

**周期性。** 定义尖峰为严格大于本组 p99 的帧。shipping 两组各有 86 个尖峰；按 64 帧取模，最密集的相位各只有 6 个。相隔恰好 64 帧的尖峰对分别为 1 对和 0 对。release 两组各有 69 个和 3 个尖峰，相邻尖峰间隔分别为 1–729 帧和 1–5 帧。此次未观察到固定的 64 帧周期。帧采样没有记录内部函数调用次数，不能据此验证工单提到的“每 64 次调用”的机制。

**测量条件。** release 使用 Godot 4.6.2 官方控制台编辑器 headless 运行开发包，临时工程的 debug 库副本与 speed release DLL 的 SHA256 同为 `e724ccc57087a34aaeacc2638ca7afe3b07e18cd877512c7489e22cb2f653293`。shipping 由同一工程执行 `export-windows` 并禁用类 AOT，运行官方发版模板与 PCK，项目专用 DLL 的 SHA256 为 `e1f844d7be87d6c609770f7cdbead0c94597d9f87ff92ec9356954644bfecffc`。两种运行方式的宿主和脚本交付形式有差异。机器上同时有其他工程导出任务。结果描述两条实际运行路径；无法从帧间隔单独归因于 DLL、某个检查或机器负载。

本机复现命令为 `node .generated-checks/batch-c-20261209/measure-e4.cjs`。同目录的 `e4-{release,shipping}-{100,1000}.json` 保存每一帧的原始微秒值和节点计数。运行次序为 release/100、shipping/100、shipping/1000、release/1000。E4 只新增测量记录。
