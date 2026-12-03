# 新生 Node 的安全点登记

## a027 的测量与来源复核

**实测。** 2026-11-17 11:42:31，E 盘 NTFS USN 日志记录到 `.memorax-code/adapters/codex/memory-skill-reminders.json` 的旧文件被删除，同目录刚写完的临时文件以同一文件 ID 重命名为该路径。删除、重命名到目标路径的 USN 分别为 `2985197120`、`2985197408`。按父目录 ID 核对，无其他被哈希的未跟踪路径在该窗口发生数据写入或替换。MemoraX 的提示 hook 使用相同锁文件、临时文件和原子替换流程。事件在第 2 对 JsBradge 封存与第 2 对 GodotJS 启动之间。工作树未跟踪内容哈希从 `92920482` 变为 `6d48dcdf`，路径集合和跟踪内容哈希未变。原汇总以当时的工作树复核此前封存的三份记录，因而拒绝该批。原样本与失败记录保留。

**实测。** 同一 b6c6 Host、V8 13.6.233.17、公开 GDExtension 和 weak 下，e47f/a027 的完整非计时场景每个 40 周期窗口均构造、销毁和注销日志 20,480 个 Node，做 40,960 次 Node 参数投影准入，20,736 次 identity 命中，日志压力扫描和即时状态投影为零。a027 的地址证明复用命中是 230,657 次，e47f 为 271,617 次。复用命中读到本次 callback 已设置的 proof 位即返回。两版首次地址范围查找均为 20,480 次，Godot、Host 绑定和 V8 wrapper 的工作量与旧版相同。

**由实测推导。** a027 的五个 JsBradge 进程均值与 e47f 的对应序号差为 +104.510、+265.623、−97.345、−40.874、−177.564 µs/周期。中位数也呈前两慢、后三快。固定的 GodotJS 在第 2 对增加 179.416 µs，其五进程几何均值增加 26.039 µs。a027 的启动前可用物理内存跨度为 0.94–15.97 GiB，e47f 为 7.58–11.11 GiB。样本只能说明批次波动超过两版总均值差 4.780 µs。重复准入独立省时、具体调度或缺页贡献均未验证。

## 原完整场景链路

| 步骤 | e47f / a027 | GodotJS |
| --- | --- | --- |
| 构造 | 生成的普通 V8 回调 → arena 保留 record 和 generation → 公开 ClassDB 构造、实例绑定及 ObjectID → 新生 Node 进入已有日志并登记到全量 Node 状态扫描链 → 发布 pointer map、locator、Global | ClassDB 构造 → Environment ObjectDB 登记与 V8 internal fields / Global → 实例绑定。非 Ref 对象持强 Global |
| 挂接、脱离 | receiver 与参数同次准入 → 生成类型化公开 ptrcall → 回调后验证 Node 参数和接收者日志条件。a027 省去将已准入参数重新验证一遍。已有条目在返回成功前核对同 epoch/generation | Environment 解码并从 ObjectDB 验证 Object → Variant 参数 → MethodBind::call → 同一 Godot Node 挂摘实现 |
| 父节点返回 | 公开 ptrcall 返回 Object* → Runtime pointer map → 已有相同 wrapper | Variant 对象返回 → gd_obj_to_js → ObjectDB → 已有相同 wrapper |
| 连接、回调 | 复用已建立的 Callable，经普通 Object.connect 的 StringName/Callable/int 签名 → Godot signal slot。脱离发 tree_exited，普通 connect 不增加 Runtime 专用信号缓存项 | 同一个 Godot signal slot 和离树通知，经普通反射方法 Variant 参数处理及 Callable 转发 |
| 销毁 | free 的 receiver 准入 → wrapper tombstone 与全量扫描链撤销 → 公开 object_destroy → 实例绑定回调同步撤销 identity → Global reset、待观察日志注销、原回收门 | ObjectDB 验证 → Object::callp(free) → 实例绑定通知 → ObjectDB 撤销、Global reset |

## 拟删除的工作

**由源码推导。** `js_owned_node_head` 唯一的生产遍历在 `refresh_js_owned_node_states_at_safepoint`。它一定先 flush 日志，再扫登记链。公开 speed 的 weak 构造已经以带 epoch/generation 的日志条目接管新生 Node 的状态观察。记录在首次观察前结束生命时，多做了一次全量扫描链的登记和撤销。让真正完成日志交接的存活 Node 才进入扫描链，省去短命 Node 的整次登记事务。适用于所有满足现有延迟观察条件的新生 JS-owned Node。既有的已登记节点在后续加入日志时保持原登记位置。

- 构造只在现有延迟观察提交成功时暂缓登记。日志满、回退或未进日志的对象走原即时登记。退出日志时，正常 flush 先验证原地址、record 和 Host 的 epoch/generation、存活及绑定，再完成 Host 观察，随后让存活对象进入扫描链。缺少可验证观察时保留未登记存活对象的原日志条目并返回失败。原 flush serial 防止同一安全点重复查询。
- 容量回收仅对经原 Host 查询及二次验证的已挂接活记录发生。取消仍存活的日志条目时，在原恢复 root 前登记，覆盖压力退让、附加失败和销毁失败回滚。主动销毁的 tombstone 与原生死亡回调仍先撤销有效性。终结的记录只清理原日志，不登记新条目。
- owner thread 保持扫描链与日志的唯一写入权。原生死亡在已有通知边界发布。占用日志或日志 pin 的记录仍无法回收到空闲链，generation 和身份指针映射不变。热重载先按原规则 flush，之后用原整页遍历收尾。GC 的根恢复与实际自动销毁前的权威状态检查仍走原路径。
- 同一个探针以链表和未登记的有界日志条目计数保留 `jsOwnedNodeCount` 的含义。仅探针构建统计实际的扫描链登记和撤销。完整非计时验证需确认 40 个场景周转窗口的实际扫描链登记和撤销增量均为零，同时保留每窗口 20,480 次原生销毁、20,480 次日志入队和取消、20,736 次 identity 命中、相同业务 checksum 及零残留。另验通过安全点存活的 Node、压力回收、失败恢复、跨代 proof 和父子级联。

## 五维成本

- **性能。** 删除每个先入日志且先于交接死亡的新生 Node 的一次扫描链登记和一次反向摘除。存活节点各登记一次，将时间移至已有交接。当前工作负载是每周期最多 512 对操作。由 e47f 的基准和 1.05 目标计算，若仅靠这一段闭合，每对平均须省约 290 ns。Amdahl 上限为 `1/(1-f+h)`，其中 `f` 是本场景里被去掉的登记工作占比，`h` 是新增交接检查成本占比。现有证据不能给出两个分量的时间。
- **包体。** 无新增缓存、record 字段、ABI 或库。登记统计仅 probes。重建后核对实际 DLL 字节变化。
- **平台矩阵。** 只实施 Windows V8 speed 的公开 GDExtension 路径。compact 保持原分支。Android V8 需要独立验证 owner/GC 与公开绑定合同。微信、抖音的运行时没有实测证据支持继承此 V8 arena 结论。三个平台均保持冻结。
- **维护成本。** 沿用一份 intrusive 扫描链和原有有界日志，新增一个登记时机及两个交接点。失败回滚与容量边界纳入原回归。无需额外运行时索引。
- **正确性。** 安全点前、日志转移中、显式/级联死亡后，记录始终由原日志或扫描链覆盖。身份撤销、thread barrier、Ref 账本及 ABA 回收门保留。生产发布仍只使用公开 GDExtension。

GodotJS 若补齐同等的 detached Node GC 语义，也能用相同的延迟登记原则。JsBradge 可交付的区别仍在公开 GDExtension 安装、类型绑定、可选 speed 包体、热重载事务和生命周期诊断。

## 实现和验证

**实测。** Runtime 源码变化集中在 `v8_typed_object_arena.cpp/.h`。最终 release `cfc1454051fbbef917a313d30903418e1f003a1ec4b1d22549db20ab18fd1c4e` 为 70,024,704 字节，与 a027 等大。probes `7b853eef1e9b016aed52e6ad4d5a7b84da892954f15e63c5bff787bcfa49f950` 为 70,538,240 字节，增加 512。两份产物 source fingerprint 均为 `37436782673e1f0ca06f4a99399f8cebb00b2f5215e742e2b413a0194e44ccce`。探针首次编译暴露头文件中的宏作用域问题，改用原 build config 的 V8 变体宏后通过。release 重链接的四个差异字节全部落在 COFF 与 Debug Directory 的链接时间戳字段，屏蔽这两个字段后整文件 SHA256 同为 `8636dcd554cff142c805e10bfd67d1d3651d0cd2236b7526011e118f256175ff`。原版 Godot 正确性跑的是最终 release。

**实测。** 公共 b6c6 Host 的显式 weak release 与 probes 各完成原 25×40 完整非计时，两库的 1,000 项可观察结果和两个总 checksum 与 e47f/a027 一致。全部 40 个场景周转窗口，每个窗口实际扫描链登记、撤销均为 0，保留 20,480 次日志入队、20,480 次日志注销、20,480 次销毁、20,736 次 identity 命中。查询、即时投影和压力扫描仍为 0。整份 probes 负载中仍有 29,840 次必要的扫描链登记与 29,840 次撤销，其中压力回收处理 29,760 个存活节点。退出时活跃记录、identity、日志、GC/Ref、native-destroy 和 Host 回调/绑定计数均归零。 [release 报告](../../.generated-checks/windows-v8-public-gdextension-full-nontiming/1794890451443-41212/release-full-nontiming-v2/report.json) [probes 报告](../../.generated-checks/windows-v8-public-gdextension-full-nontiming/1794890762769-36316/test-probes-full-nontiming-v2/report.json)

**实测。** 两种构建的调用安全、会话、日志与原版 Godot 对象绑定、返回值、容器测试均通过。日志的编译夹具两种模式各通过 3,801 个检查。原销毁边界夹具按旧 eager 策略要求周期内待排空为 0。a027 和新 DLL 使用同原版 Godot、同业务脚本复查，六个快照逐字段相同，首周期积累 8 条，累计排空 1,024 条，失效引用拒绝 1,024 次，保留旧 wrapper 后再拒绝 1,152 次。检测改为验证已有的单页有界排空、计数守恒、即时旧引用拒绝与安全点归零，两种 DLL 入口均通过。仍有三条原正确性命令被历史全文件哈希门拒绝，两条 binding-plan 的实际业务进程均为退出 0 和 `report.ok=true`。 [原正确性记录](../../.generated-checks/v8-node-registration-correctness-AB0u1p/report.json) [旧 DLL 对照](../../.generated-checks/v8-node-registration-older-correctness-lkXPC3/comparison.json) [销毁边界 release](../../.generated-checks/v8-invocation-lease-native-free/1794891499728-boundary-release/evidence.json) [销毁边界 probes](../../.generated-checks/v8-invocation-lease-native-free/1794891499747-boundary-probes/evidence.json)

**未验证。** 新版的独立省时与场景周转达标情况。正式测量需单次授权。
