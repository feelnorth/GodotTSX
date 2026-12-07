# 构造事务复用对象地址证明

2026-11-19。实施范围为 Windows V8 speed 的公开 GDExtension 路径。

## 调用链和成本

**实测（源码和产物核对）。** 现用 `c4d26924` 的直接构造从 arena 取一个 record，调用公开 Host 构造并关联原生对象，然后登记新生 Node 的状态日志、发布 pointer map、绑定 JS receiver。日志入口在 `mark_js_owned_node_state_dirty_after_validated_call` 查 record 页目录。随后 `publish_engine_identity_record` 和 `bind_v8_typed_object_receiver` 各查一次同一地址。token 编码和后续 wrapper 持有已复用 JS 绑定阶段建立的资格。GodotJS 在同一条链上用 ObjectDB 和原生实例绑定发布强 Global。

**实测（已有诊断）。** 当前 DLL 的原交错诊断包含 20 个测量窗口，每窗口 40 周期和 20,480 次逐节点构造。已经链接的绑定入口之下看到了两次独占 `owns_record` 采样。另有 `owns_record_address` 和 token 编码采样，各自覆盖的工作范围更大。慢轮的增量分散在构造、Godot 场景树操作及其它路径。本改造删除明确重复的目录工作，绝对耗时和上界仍需独立验证。[原栈和逐轮结果](../../.generated-checks/current-scene-slow-windows-20261119-capture/s1/detailed-attribution.json)

## 同一次构造的地址资格

直接构造的 V8 caller 持有一份现有的 `V8TypedCallbackAddressProof`。初始为空，只用于本次返回的 record。

- 成功的 native 构造与 attach 之后，轻量日志分支在本次登记时取得地址证明。只在当前日志容量足够、无需压力回收时传入证明。满容量沿原路径处理，identity 发布重新取得物理地址资格。
- 日志失败后，先丢弃已取得的资格，再执行原 native 状态读取和失败回滚。日志成功且无需压力回收时，identity 发布用同一页证明。其它直接构造由 identity 发布取得证明。
- JS receiver 绑定核对当前 arena 与构造时的 arena 一致，再使用证明。对象 epoch、generation、active、native death、Host 关联和类判定仍在原线性化点检查。locator 编码、Global、清理和诊断语义保留。没有证明时走原目录检查，包含不经过这条 native 构造的其它入口。

**线程和回收推导。** 目录项指向独立页，页增长只移动目录和页指针容器。证明复制的是页内地址范围及页存储指针。证明从 native 返回后的无压力登记开始，至当前直接 receiver 绑定结束。V8 isolate 进入期间的关闭拒绝、owner thread 唯一回收权，以及同步 native death 和 identity 撤销保持原样。Host 查询、日志压力回收和任何失败都不把旧证明带入后续发布。证明没有 native 持有语义，空闲链、代次推进和 GC 仍用原条件。

## 五维与验证

- **性能**。成功轻量新生 Node 的目录查找由三次变为一次，非日志的公开直接构造由两次变为一次。压力和失败仅复用仍在同次发布内有效的证明。保留第一次实际地址资格。若可移除独占份额为 `f`，额外接线占比为 `h`，Amdahl 模型为 `1/(1-f+h)`。现有 1 ms 采样不足以估算两项，也没有数据支撑用这个改动覆盖 117.513 µs 的正式差距。
- **包体**。复用原 32 字节栈上证明，不增加 record、缓存、绑定描述符、闭包或模板实例。实际 DLL 字节与栈增量在构建后核验。
- **平台矩阵**。Windows speed 使用这条路径。compact 不接入地址证明，保留原查页逻辑。Android V8、微信和抖音冻结。
- **维护**。改动限同一个构造事务。旧入口保持从目录取得证明。无需 API 名称名单、独立的 indexed slot、长期 token 或第二张 identity 表。
- **正确性**。隔离差分覆盖正常日志、已满日志、Host 回退、发布拒绝、不同 arena、代次和失败复用。接入后执行原正确性和完整非计时，检查节点数、identity、销毁、journal、会话关闭、旧失效行为及两库来源。新产物的正式测试单次授权独立。

参照实现补齐 weak 回收后也能按同一原则复用地址资格。GodotTSX 的产品价值继续来自官方 Godot 上的扩展部署、类型绑定、TS 构建诊断和热重载。

## 本轮验证

**实测。** 基于封存的 c4d 源码生成 release `4c01a361` 和 test-probes `21d052a1`。二者仅包含本次三份 Runtime 源码的改动。release 比 c4d 大 1,024 字节，`.text` 增加 512 字节。两份真实 DLL 的链接指令均可追到同一份地址证明。首次构建发现头文件缺少公开 GDExtension 宏的直接引用。补齐后两库编译通过。

**实测。** 原 14 条检查中 11 条命令完整通过，3 条保留原源码快照断言的退出码。封存 c4d 的精确源码快照触发同样的断言。两份 binding-plan 原始运行报告另通过原业务和计数检查。官方 Godot 4.6.2 上原 journal 用例清理 65 个附着节点和 65 个孤儿节点。探针记录孤儿满队列扫描一次、访问 64 项、回退一次，退场活记录归零。

**实测。** b6c6 Host 的 weak 完整回放两库各 25 场景 × 40 轮，分别与留存的 weak 基线有 1,000 项业务结果完全一致。场景周转每轮 20,480 次构造、入队、取消和销毁，identity 命中与基线相等。每轮首次受计数的地址查询仍为 20,480 次，复用增量恰好是 40,960 次。结合实际指令中的证明位分支，可确认两次重复查页已删除。关闭后对象、identity、日志、待回收和 Host 绑定归零。[验证原始指针及复核记录](../../.generated-checks/constructor-publication-proof-20261119/candidate-E0seAM/acceptance-audit.json)

## 正式对照

**实测。** `4c01a361` 批次 `20261119T030011Z-5884` 固定 weak、公开 GDExtension 和 b6c6 Host／V8 13.6.233.17。五对进程均完成，24／25 项通过原预算。`scene_churn` 的 GodotTSX 耗时由 c4d 的 1,895.526 µs 降至 1,850.150 µs，GodotJS 由 1,778.013 µs 降至 1,527.463 µs。比值 1.21126、上界 1.21492 均超原门槛。生命周期族比值 1.07753 超过 1.05，上界 1.09237 符合 1.10 门槛，整族未过线。[正式报告](../../.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261119T030011Z-5884/canonical-mechanism-report.json)

**由实测推导。** GodotTSX 的场景周转比 c4d 少用 45.376 µs，GodotJS 同期少用 250.550 µs。本批两者的绝对差距由 117.513 µs 扩大到 322.687 µs。两次批次的耗时差额包含运行条件的变化，本次正式对照无法独立量化构造减法的净收益。[全部 25 项与基线复核](../../.generated-checks/constructor-publication-proof-20261119/formal-4c01a361-GN3XhR/verified-25-scenario-comparison.json)
