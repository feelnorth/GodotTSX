# JsBradge 产品路线 Go/No-Go 裁决

阅读范围：本文件是历史论证与裁决记录，不是当前执行指令。其中以不同 API 汇总耗时建立物理下限、以操作数权重外推帧收益，以及旧 Fast API 限制的表述不能继续作为证明。当前目标设计以 [2026-09-07 独立审查稿](jsbradge-final-architecture-and-handoff-2026-09-04.md) 为准；“通用稳定领先 GodotJS 20%”作为已确定的范围 No-Go 保持，不重新论证。

**文档日期：** 2026-09-03
**文档性质：** 中文裁决文档、正式报告核对结果、Amdahl 上限算术推导、成本模型
**本轮原则：** 只读审计与算术推导。没有修改 Runtime，没有运行 benchmark 或补样，没有同步其他平台，没有触碰 `main@c17d2846`，没有执行 `git reset --hard`/`git clean`/`git checkout --` 或任何整树覆盖，没有使用 Superpowers。

## 零、一句话裁决

**目标 A「通用、稳定超过 GodotJS 20%」：No-Go。** 这是算术上的不可行，不是实现质量问题。在不 fork Godot、不改对象布局或生命周期契约的前提下，即使把 identity 查表成本压到零，现行 `object_lifecycle` family 门禁（95% bootstrap 速度比下界 ≥ 1.20）仍达不到：上限约 1.12（点估计），而门禁按下界判定，更严。任何新缓存、PIC、无锁 map 或 stable record 变体都不改变这个上限。

**目标 B「工程化增强 GodotJS」：有条件 Go。** 条件是同时接受两件事：一是对象域改用成熟 pointer-map/lifecycle 基线，接受结果是"持平"而不是"领先"；二是把 20% 结构性优势的验收对象从对象域移到已证实的 direct 族（builtin / PackedArray / Variant 容器）。**若只接受第一条而不改验收契约，Go 路线同样必然以"验收失败"结束**，因为采用 GodotJS 的结构按定义得到持平，永远过不了 1.20 的领先门禁。

在用户对上述两项作出裁决前，不改 Runtime。

## 一、证据核对结果

### 1.1 最新正式报告逐项复核

对 `windows-v8-canonical-mechanisms-20260903T091857Z-17784` 的 `canonical-mechanism-report.json` 做了只读复核，交接文档引用的数字全部一致（个别第 4 位小数差异来自"先按进程取比值再取几何均值"与"先取均值再取比值"的顺序不同，不影响任何结论）。

八个闭包标志全部为 `false`，与用户给出的边界一致：

```text
canonicalMechanismMatrixClosed        = false
commercialWorkloadsClosed             = false
windowsCanonicalPerformanceClosed     = false
longSessionAbsoluteMemoryClosed       = false
windowsCanonicalCommercialClosed      = false
runtimeModificationAllowed            = false
finalCommercialClaimAllowed           = false
crossPlatformSynchronizationAllowed   = false
```

其他核对到的事实：`processPairCount = 5 / requiredProcessPairCount = 5`（固定五对独立进程完整完成）、`longSession = null`（未采集）、22 个场景全部有样本、9 项 blocker 与交接文档一致。

本轮**没有**重跑或补样，也**不**建议重跑：这份 run 的证据是可信的，问题不在证据质量。

### 1.2 三份状态文档的事实已过期（需补记）

`windows-v8-runtime-status.md`、`windows-v8-object-lifecycle-architecture.md`、`windows-v8-performance-acceptance.md` 三份文档都把 `...20260903T081206Z-39948`（调度证据采集 `ETIMEDOUT`、零进程、零样本）记录为"最新正式 run"，并据此写着"正式性能仍为零样本、无结论"。

实际最新正式 run 是 `...20260903T091857Z-17784`：它成功启动了 5/5 对独立进程，产出了完整 22 个场景的正式样本，是**目前唯一有性能结论的 run**。这三份文档没有记录它。

处置：这属于允许范围内的"补充中文事实文档"。本轮先在本文件中固定该事实；如需回填三份文档，只补记 run 身份与结果，不改动它们的架构结论。

## 二、目标 A 的 No-Go：算术证明

### 2.1 门禁的聚合方式

`object_lifecycle` family 的聚合规则是：每个进程内对 5 个核心场景取**等权几何均值**，再跨 5 个进程做 bootstrap。已用报告中进程 1 的原始数据复核：`exp(mean(ln[1.1129, 1.1625, 8.8210, 0.8362, 1.0416])) = 1.5830`，与报告记录的 `1.582987` 一致，聚合方式确认无误。

等权几何均值这一点很关键：**它意味着 5 个场景里任何一个停在"持平"，都会把 family 的领先幅度按 1/5 次方稀释。** 要让 family 达到领先 20%，实际要求接近"5 个场景各自平均领先 20%"。

### 2.2 四种情形下的 family 上限

以下 rawRatio 为 `JsBradge 耗时 / GodotJS 耗时`（大于 1 表示更慢），speedup 为其倒数：

| 情形 | family rawRatio | speedup | 门禁 ≥ 1.20 |
| --- | ---: | ---: | --- |
| 当前实测 | 1.7168 | 0.583 | 失败 |
| identity 修到与 GodotJS 持平，其余保持现状 | 1.0921 | 0.916 | 失败 |
| 4 项全部持平，只保留 explicit free 现有优势（耗时少 10.8%） | 0.9775 | 1.023 | 失败 |
| identity 查表成本降到 0（物理下限）且其余 4 项持平 | 0.8931 | **1.120** | 失败 |

最后一行是**整条路线的上限**：1.120 是点估计，而门禁判的是 95% bootstrap 下界（当前 run 中下界/点估计约为 0.967 倍），折算后约 1.08。距离 1.20 不是"再优化一轮"的差距。

### 2.3 为什么"identity 查表成本为 0"就是物理下限

`object_identity_cache_hit` 测的是"Engine 返回一个已存在对象"的完整 JS 可见往返：一次 JS→native 调用 + 引擎方法执行 + pointer→wrapper 查表 + handle 解引用。它在结构上等于 `method_call` **再加**一次查表。

两个 Runtime 的绝对值都支持这个模型：

```text
GodotJS   method_call 100.4 ns   identity_cache_hit 166.5 ns   差 66.1 ns（查表+handle）
JsBradge  method_call 106.0 ns   identity_cache_hit 1598.1 ns  差 1492.1 ns
```

所以 JsBradge 的 identity hit 不可能低于它自己的 method_call 地板 106.0 ns。对应的最好比值是 `106.0 / 166.5 = 0.637`，即最多比 GodotJS 快 1.57 倍——**不是任意小的数**。

反解门禁需要多快：

| 前提 | identity 需要的 rawRatio | 相当于比 GodotJS 快 | 绝对时间 |
| --- | ---: | ---: | ---: |
| 其余 4 项保持现状 | 0.2586 | 3.87 倍 | 43.1 ns |
| 其余 4 项全部持平 | 0.4504 | 2.22 倍 | 75.0 ns |

43–75 ns **低于 JsBradge 自己最便宜的普通方法调用（106 ns）**。要让门禁成立，就必须让"方法调用 + 一次查表"比"方法调用"本身更快。这是自相矛盾的，与选择哪一种缓存结构无关：任何缓存只能压缩那 1492 ns 的查表部分，压不到调用地板以下。

### 2.4 剩下三项也压不下去

`object_create_free` 3.35 µs、`object_return_first_materialization` 28.36 µs、`node_parent_destroy` 3.64 µs（GodotJS 对应 2.70 / 21.99 / 3.35 µs）。这三项的绝对成本主体是 Godot 引擎自身的 `ClassDB::instantiate`、`memnew/memdelete`、SceneTree 挂摘和 instance-binding 登记——两个 Runtime 共享，谁都删不掉。JsBradge 可删的只有自己这一侧的登记事务，最好结果是持平。

### 2.5 目标 A 的结论

**在 GDExtension 边界内，"通用、稳定领先 GodotJS 20%"是不可行目标，应停止为它投入实现与 benchmark 资源。** 唯一具备结构性删除性质的方向是修改 Godot 本体（例如专用 O(1) runtime binding slot，或强制 native free 与 Runtime owner thread 同步），代价是 Godot fork、ABI 绑定、版本升级和跨平台维护，明确超出当前边界。除非用户显式接受 fork 与对象布局/生命周期契约变化，不应继续独立 Object Runtime 投入。

## 三、目标 B 的有条件 Go

### 3.1 最像真实商业帧的负载已经赢了

`frame_mixed`（600 逻辑帧，每帧 1024 次方法调用 + 512 次属性读写 + 256 次 builtin/基本值调用 + 64 次 signal emit + 256 次容器变更 + 32 次 identity 查询，共 2,144 次操作）：

```text
JsBradge 671,190 ns/帧    GodotJS 755,764 ns/帧
speedup 几何均值 1.1249（快约 12.5%），95% 下界 1.0707 → 相对预算通过
绝对预算 p50 ≤ 1.0 ms、p95 ≤ 1.5 ms；实测最大 p50 0.690 ms、p95 0.879 ms → 通过
```

**这是在对象域灾难性退化（identity 慢 9.6 倍、signal 慢 2 倍）的情况下取得的。** 它是 Go 路线成立的核心正面证据。

### 3.2 对象域修到持平能拿回多少：Amdahl 上限

按实测单价做成本模型推算（**这是模型推算，不是测量结果**）：

```text
每帧 identity 超额 = 32 × (1598.1 − 166.5) = 45,811 ns  占 JsBradge 一帧 6.83%
每帧 signal   超额 = 64 × ( 841.9 − 426.1) = 26,611 ns  占 3.96%
两项都修到持平：671,190 → 598,768 ns/帧
相对 GodotJS：从快约 12.5% 变为快约 26%
```

这就是 Go 路线的真实 Amdahl 上限，也是本文最重要的投资结论：**把对象域从"灾难"修到"持平"，帧级收益约 11 个百分点；把对象域从"持平"再修到"领先"，最多只能再动那 10.8% 中的一小部分。** 继续在对象域寻找 20% 是错误的投资方向——不是因为难，而是因为即使成功，帧级回报也已经被 Amdahl 上限锁死。

### 3.3 但这个优势很脆弱，所以对象域是前置条件

frame_mixed 的胜利依赖一个配比假设：identity 查询只占 32/2,144 = **1.5%** 的操作。按实测单价：

```text
每帧再增加 59 次 identity 查询，全部优势归零
（671,190 + 1431.6n = 755,764 + 166.5n → n ≈ 59.1）
归零时 identity 占比仅约 4.1%
```

真实项目里 `getParent` / `getNode` / `getChild` 在循环中出现的频率轻易超过 4%。因此对象域持平不是"锦上添花"，而是 Go 路线的**前置条件**：不修，产品会随对象访问密度上升由赢转输，而这恰恰是大型商业项目的特征。

### 3.4 另外两个失败负载

**`scene_churn`（慢 2.05 倍）——已解释，无需新理论。** 每周期超额 1,704,107 ns。按实测单价：512 个对象 ×（create_free 超额 651.2 ns + identity 超额 1431.6 ns）= 1,066,394 ns，已解释 62.6%；再计入首次物化超额（6,368 ns/次）即完全覆盖。它是 identity、首次物化、create/free 三项已知缺陷的叠加，不需要第四种原因。对象域持平后目标是回到 ≤1.05 预算带内，不是领先。

**`data_pipeline`（慢 39%）——当前唯一无法用已测微观数据解释的失败项。** 每轮超额 387,938 ns，而这个负载的成分在微观 family 上 JsBradge **全部领先**（容器族速度比 1.13x、packed 族 1.32x）：每轮 256 次 Array 变更 + 256 次 Dictionary 变更 + 128 次 typed-array 属性往返 + 128 次 packed 变更。两种摊法：

```text
摊到 128 次 typed-array 属性往返 = 3,031 ns/次（与"属性 get 返回容器 + 回写"量级吻合）
摊到 512 次容器变更             =   758 ns/次（与微观容器族领先的结论直接矛盾）
```

倾向结论：存在一个**未被 canonical 微观矩阵覆盖的机制**，最可能是"对象属性返回容器的往返路径"。这是 canonical 矩阵的覆盖缺口，而不是又一个对象 identity 症状。处置纪律：先做只读源码成本模型定位，**不允许用重跑 benchmark 去猜方向**。

### 3.5 Go 路线必须同时更新验收契约

这是最容易被忽略、但会直接决定 Go 路线成败的一条：**如果对象域换成成熟 pointer-map，结果按定义是"持平"，那么现行 `lifecycleSpeedup.bootstrapLowerMinimum = 1.20` 这条门禁永远不可能通过，Go 路线会以"验收失败"收场。** 裁决 Go 的同时必须裁决新契约：

| family | 现行门禁 | 建议门禁 | 当前实测 | 判断 |
| --- | --- | --- | ---: | --- |
| `object_lifecycle` | 下界 ≥ 1.20 | 持平带：几何均值 ≤ 1.05 且单场景 ≤ 1.25 | 1.7168 | 需对象域替换 |
| `receiver_method_signature` | ≤ 1.05 / 上界 ≤ 1.10 | 不变 | 1.0566 / 1.1298 | 边际失败，先判噪声 |
| `property_basic_value` | ≤ 1.05 / 上界 ≤ 1.10 | 不变 | 1.0095 / 1.0417 | 通过 |
| `builtin_utility` | ≤ 1.10 | 改为结构性优势：下界 ≥ 1.20 | 下界 63.45 | 通过 |
| `packed_array` | ≤ 1.10 | 改为结构性优势：下界 ≥ 1.20 | 下界 1.2722 | 通过 |
| `variant_container` | ≤ 1.10 | 结构性优势：下界 ≥ 1.10（**不要写 1.20**） | 下界 1.0662 | 按 1.10 边际通过 |
| `signal_callable` | ≤ 1.10 / 上界 ≤ 1.15 | 不变 | 1.9761 | 失败，需修 |
| `frame_mixed` | ≤ 1.05 / 上界 ≤ 1.10 + 绝对预算 | 不变 | 0.8890 | 通过 |
| `scene_churn` | ≤ 1.05 / 上界 ≤ 1.10 | 不变 | 2.0464 | 失败 |
| `data_pipeline` | ≤ 1.05 / 上界 ≤ 1.10 | 不变 | 1.3926 | 失败，机制未定位 |
| `longSession` | 独立商业门禁 | 不变 | `null` | 未采集 |

这张表就是 Go 路线的**可达终点**：对象域持平、热机制在误差带内、direct 三族保持结构性领先、组合负载不恶化、长会话内存收敛。它不包含也不应再包含"通用领先 GodotJS 20%"。

注意 `variant_container` 一项：它的 95% 下界只有 1.0662（点估计 1.13x），把它写进"领先 20%"的承诺里会造出第二个不可达门禁。

## 四、成本模型

### 4.1 规模事实（本轮实测行数）

| 区域 | 行数 |
| --- | ---: |
| 手写 native（不含 third_party 与 generated） | 59,274 |
| ├─ 其中 V8 backend 子树 | 26,359 |
| └─ 其中当前对象域争议代码 | **6,328** |
| third_party native（QuickJS-ng 等） | 85,110 |
| 手写 js-core TypeScript | 4,577 |
| tools（生成器 / 校验 / benchmark 编排 / 门禁） | 43,855 |
| generated（native shard + TS 声明） | 3,665,771 |

对象域 6,328 行的构成：`v8_typed_object_arena.cpp` 4,059 + 同名头文件 950 + `engine_object_host.cpp` 700 + 头文件 4 + `jsbradge_engine_object_host_client.cpp` 445 + `jsbradge_engine_object_host_abi.h` 170。

### 4.2 Go 路线的工作分解（按必要性排序）

1. **对象域替换为 pointer-map/lifecycle 基线。** 改写范围是上述 6,328 行中的 identity 查询与回收路径；attach/detach/native-free/RefCounted/Node 所有权语义保留。**这条路线最大的成本优势是现有回归资产可直接复用**：双 session arena 整链、显式销毁/attached Node/RefCounted 拒绝、reload 5 成功 + 11 预期失败 + 8 rollback、三进程长会话（各 12 次 reload + 3,000 次 dispatch）、stability、50,000 次 dispatch soak。这些是沉没成本里真正值钱的部分。
2. **signal emit 通用化。** 目标是把每次 emit 的成本降到与 GodotJS 同级（当前 841.9 ns vs 426.1 ns）。方向必须是通用机制（例如 JS 字符串到 `StringName` 的通用缓存，GodotJS 已有），**不是**给 listener/route/observer 叠补丁，**不是**对具体信号名特调。
3. **`data_pipeline` 未解释成本定位。** 先只读源码成本模型，确认是否为"对象属性返回容器"的往返路径；定位后再决定是否改代码，并同步补齐 canonical 矩阵的覆盖缺口。
4. **`receiver_method_signature` 边际失败诊断。** 1.0566 对预算 1.05、上界 1.1298 对预算 1.10，五个进程比值散布在 0.940–1.212。先判定是调度噪声还是真实退化，再决定要不要动代码。

### 4.3 长期维护成本（比一次性改写更重要）

- **生成器与 3.67M 行生成产物**必须随 Godot 版本重生成：20 个 shard、72 个文件的幂等门禁、34,680 个 thunk 的 Host 分支顺序审计（其中 1,035 个含 Object 参数）。这既是产品核心资产，也是持续成本。
- **五产物 + 共同宿主的 provenance 体系**（1,597 项输入指纹）必须继续维护。历史已证明"漏记第 5 个共同宿主的输入"会直接浪费一次正式授权。
- **每个 Godot 小版本升级**都要重跑 clean-checkout 可重建、完整 development-stage、五产物统一准入。
- **若继续自研对象域**，还要额外承担线程/ABA/回收的正确性证明成本。这是选择 pointer-map 基线的主要动机：把这项成本换成"对照两个成熟实现"。

## 五、残值分析：如果 GodotJS 补齐同等能力，JsBradge 还剩什么

按可复制难度分三档：

**容易被复制，不应作为长期卖点。** generated JS 纯值 facade 与 generated direct binding 本身。前者不需要 native 静态绑定；后者在 GodotJS 的源码配置中仍标记为未实现。一旦参照实现分别补齐，builtin 66.9x、PackedArray 1.32x、容器 1.13x 的当前优势都会显著缩小甚至消失。它们是有效的工程实现优势，**不是 GodotJS 无法复制的理论壁垒**。

**中等难度，有时间窗但不是护城河。** TypeScript 类型生成的质量与规模（3.67M 行生成声明、稳定 class/method/property/signal ID）、20 shard 生成器的幂等体系。可复制，但复制成本真实存在且需长期维护投入。

**最难被复制，应作为产品定位核心。** 商业交付工程体系：五产物加共同宿主的输入指纹与 provenance 链、clean-checkout 可重建、失败证据不可覆盖不可补样的门禁纪律、reload/rollback 事务、长会话绝对内存与收敛门禁、中文验收与可读性门禁。这些不是性能特性，而是"能否被大型商业项目审计并长期维护"的特性，也是 GodotJS 作为社区项目最不可能补齐的部分。

因此诚实的产品理由是：**面向 TS/JS 团队的可审计商业交付体系，加上 API-heavy / 容器密集场景从可接受到领先的性能组合。** 不是"比 GodotJS 快"。

如果用户选择 JsBradge 的唯一理由是"比 GodotJS 快"，按第二节的算术应直接 No-Go——那个承诺在当前边界内无法交付。

## 六、推荐方案的强制六问

用户要求任何新方案必须先回答六个问题。推荐方案是「对象域改用成熟 pointer-map/lifecycle 基线」，逐条回答：

**1. 删除了哪些完整步骤。** identity hit 路径上删除：Engine Typed Host → Object Host 两级 C ABI 往返、`Object::get_instance_binding` 的对象级 mutex 与 binding 数组线性扫描、stable record 的 arena/epoch/generation/ownership 多字段校验。替换为一次 Runtime 内 pointer→record 查表加一次 handle 解引用。实测该路径当前 1,598.1 ns，GodotJS 同等结构 166.5 ns。

**2. 为什么可通用。** 它不针对任何具体类、方法或信号：所有 `Object*` 返回、receiver 校验、native free 与 GC 走同一张表。GodotJS 与 Puerts 两个相互独立的实现都收敛到这个结构类别，是通用性最强的经验证据。交接文档已证明通用 identity 只有三类信息来源（对象本地 instance binding、Runtime 外部 pointer map、调用点假设缓存），第一类已被 9.6 倍结果否决，第三类不具备通用 identity 语义，没有免费的第四类。

**3. 线程/ABA/回收如何证明安全。** 沿用 GodotJS 已被源码审计确认的组合：读写锁保护 map 与 slot 地址；返回的 scoped handle 在 `Global.Get` 完成前保持读锁；native free 在写锁下同步删除 pointer index 与 slot。ABA 由"对象地址不参与跨生命周期 identity"加 generation 推进共同保证；后台线程的 free callback 只做原子状态与入队。**明确否决**再次尝试 owner-thread 无锁 map、hazard pointer、RCU 或 epoch reclamation：后台 free 导致的 ABA 事故在参照实现中真实发生过，且无锁方案新增的原子、回收与间接寻址成本没有任何理论保证低于无竞争或低竞争的 RWLock。

**4. 维护成本。** 约 6,328 行对象域代码中的核心识别与回收路径改写；现有 attach/detach/native-free/RefCounted/Node/reload/长会话回归资产全部复用。新增的是 pointer map 自身的并发正确性维护，但有两个成熟参照实现可逐行对照——这正是相对自研方案的成本优势。

**5. Amdahl 上限。** `object_lifecycle` family 达到持平（rawRatio 约 0.98–1.05，speedup 约 0.95–1.02），**不可能达到 1.20**；`frame_mixed` 从快约 12.5% 提升到约快 26%（模型推算）；`scene_churn` 从慢 2.05 倍回到预算带内。全局上限由 direct 三族决定，不由对象域决定。

**6. GodotJS 复制后还剩什么。** 对象域本来就是采用 GodotJS 的结构，**这一项没有剩余优势，也不得宣称有**。剩余产品价值见第五节。

## 七、本轮新发现的事实

### 7.1 不可达的具体信号/具体类特调残留

`native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp:975-1045` 存在一段硬编码特调代码：

```text
KnownGeneratedSignalId{ READY, TREE_EXITED, BODY_ENTERED }
cached_signal_name_ready / cached_signal_name_tree_exited / cached_signal_name_body_entered
cached_v8_signal_ready / cached_v8_signal_tree_exited / cached_v8_signal_body_entered
v8_known_signal_to_string_name(...)
class_has_known_generated_signal(...)   // 硬编码 JSB_CLASS_NODE / JSB_CLASS_NODE3D / JSB_CLASS_RIGIDBODY3D
```

核对结果：`v8_known_signal_to_string_name` 与 `class_has_known_generated_signal` 在整个 native 树中只有定义、没有调用点；`cached_*` 系列各只有 2 处引用（定义加上在这两个死函数内部的使用）。因此整块代码不可达。

两个结论：

1. **它不影响本次正式测量结果。** `signal_callback` 的 1.9761 是在没有任何具体信号特调生效的情况下测出的，这个数字是干净的。
2. **但它违反"禁止具体类名/单 API 特调"的边界，而现有静态门禁没有捕获"死代码形式的特调"。** 注意 canonical 信号场景使用的正是 `"tree_exited"`，与这段死代码硬编码的信号名重合——如果它哪天被接回调用链，就会构成 benchmark 单 API 特调。

处置建议：删除该块，并把静态门禁扩展到"不可达的特调残留"。本轮不改 Runtime，仅登记。

### 7.2 canonical 微观矩阵的覆盖缺口

`data_pipeline` 的每轮 387,938 ns 超额无法由任何已测微观 family 解释（见 3.4）。这说明矩阵漏掉了一个真实存在的通用机制。它需要被补进契约，否则后续即使对象域和 signal 都修好，这个负载仍会失败且没有对应的微观诊断项。

### 7.3 唯一的"边际"失败项

`receiver_method_signature`（`method_call`）是全部失败项中唯一处在噪声量级的：几何均值 1.0566 对预算 1.05，bootstrap 上界 1.1298 对预算 1.10，五个进程比值 0.940 / 1.109 / 1.212 / 0.940 / 1.025。散布远大于两侧差值。它应当先按调度噪声/进程间方差处理，不应作为"方法调用路径退化"的证据去改代码。

### 7.4 项目文档清单门禁在本轮之前已经是红的

`tests/project-doc-status-regression.cjs:17` 断言 `docs/` 下的文件清单**严格等于** 4 个白名单条目。上一轮加入的 `docs/project/jsbradge-runtime-final-handoff-2026-09-03.md` 不在白名单内，因此该门禁在本轮开始之前就已失败；本文件的加入使多余条目变为 2 个，失败类别不变。

实测输出（只运行了这一个只读文档门禁，没有运行任何 benchmark 或构建）：

```text
actual   包含 jsbradge-product-route-go-no-go-2026-09-03.md 与 jsbradge-runtime-final-handoff-2026-09-03.md
expected 只有 docs/SKILL.md 与三份 windows-v8 文档
```

本轮**没有修改这个测试**：用户当前授权范围是补充中文事实文档、矩阵、成本模型与交接资料，不含改动门禁。修复方案已经核实到可执行程度，交由裁决者选择：

1. 把两份文档路径加入 `expectedDocs`（清单登记）。
2. 但**不要**把 `jsbradge-runtime-final-handoff-2026-09-03.md` 直接纳入第 132 行的内容循环：该循环会检查所有反引号包裹的 `.md` 引用必须真实存在，而交接文档正文有意记录了一个**已不存在**的文件（`docs/project/` 下的 high-performance-runtime-handoff-2026-08-14 文档），纳入后会以"引用了不存在的文档"失败。可选做法是内容循环保留原有三份文档清单，或把该处引用改为非反引号纯文本。
3. 本文件已预先自检通过第 132 行的两项检查：无乱码，且全部反引号 `.md` 引用真实存在（因此本节提到那份缺失文档时刻意不使用反引号）。

## 八、需要用户裁决的三个问题

1. **是否接受"工程化增强 GodotJS"的定位**——对象域采用成熟 pointer-map/lifecycle 基线，接受该域结果为持平而非领先，不再把原创 ObjectDB 或 instance-binding 热路径当作卖点？
2. **是否接受把 20% 结构性优势的验收对象从对象域改为 direct 三族**，并按 3.5 的表更新 `workload-contract.json` 的门禁定义？（这两条必须一起接受；只接受第 1 条会让 Go 路线注定验收失败。）
3. **如果两条都不接受**，是否确认停止独立 Runtime 投入，改用 GodotJS、GDScript、C# 或 C++/GDExtension？

## 九、裁决前的不做清单与可做清单

**不做（在用户裁决前）：**

- 修改 Runtime，包括删除 7.1 的死代码；
- 运行任何正式或非正式 benchmark、补样、重跑已消耗的授权；
- 同步 Android、微信、抖音，或为它们构建、验收；
- 宣称 Windows 已冻结、性能已闭合或"完整商业级"；
- 恢复 ABI 4 `InstanceBindingLifetimeInterest`；
- 发明新的缓存、PIC、owner-thread 无锁 map、stable record 变体；
- 给 signal listener / route / observer 叠加补丁；
- 引入 PAPI、字符串 op、JSON 分发、GDScript 业务 fallback、小游戏业务重绘或单 API benchmark 特调。

**可做（如用户需要）：**

- 回填三份过期状态文档中 `...091857Z-17784` 的 run 身份与结果（只补事实，不改架构结论）；
- 按 7.4 修复文档清单门禁的白名单；
- 细化平台/功能矩阵与成本模型；
- 对 `data_pipeline` 未解释成本做**只读**源码成本模型定位；
- 起草 3.5 契约修订的具体 diff 提案（供裁决，不直接落地）。

## 十、证据入口

```text
最新正式报告（本文全部数字的来源，只读核对）
.generated-checks/windows-v8-canonical-commercial/mechanism-runs/
  windows-v8-canonical-mechanisms-20260903T091857Z-17784/canonical-mechanism-report.json

门禁与负载契约定义
tools/windows-v8-canonical-commercial/workload-contract.json

对象域争议代码
native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp
native/jsbradge_engine_typed_host/engine_object_host.cpp
native/jsbradge_runtime/core/jsbradge_engine_object_host_client.cpp

死代码特调残留
native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp:975-1045
```

正式入口 `npm run benchmark:windows-v8-canonical-mechanisms` 与 `npm run validate:windows-v8-canonical-admission` 本文**不授权**执行。

## 十一、接手者的独立判断：与交接文档的四点分歧

前任交接文档的三项核心判断我认同并已复核：20% 对象域目标已死、pointer map 是对象域的正确结构类别、ABI 4 / PIC / 无锁 map / listener 叠补丁必须停止。以下四点我不同意，前两点会直接改变下一步该做什么。

### 11.1 门禁本身从写下的那天起就不可达，交接文档没有质疑它

读 `tools/windows-v8-benchmark-core/jsbradge-runner.cjs` 与 `godotjs-runner.cjs` 的场景实现后，`object_lifecycle` family 的五个成员中有三个由**引擎自身工作**主导，两个 Runtime 都删不掉：

```text
object_create_free                  = new Node3D() + addChild + removeChild + free   （GodotJS  2.70 µs）
object_return_first_materialization = methodProbeNode.duplicate() + free             （GodotJS 21.99 µs）
node_parent_destroy                 = new parent + new child + addChild + parent.free()（GodotJS 3.35 µs）
object_identity_cache_hit           = methodProbeNode.getChild(0) === methodProbeChild（GodotJS 0.17 µs）
object_explicit_free                = new Node3D() + free                            （GodotJS 1.18 µs）
```

关键点：`object_return_first_materialization` 实际测的是 `Node3D::duplicate()`——一次引擎侧深拷贝——加一次销毁。22 µs 里绝大部分是引擎工作。这个场景名字有误导性，而且有两个后果：它把 Runtime 侧的真实惩罚（6.4 µs 超额）稀释在 22 µs 的共享基线里而**低报**了缺陷严重程度；同时它在结构上**永远无法表达 Runtime 侧的领先**，最好结果是持平。

JsBradge 在引擎主导场景上能拿到的全部空间，就是它自己那一侧比 GodotJS 少做的事。`object_explicit_free` 给出了这个量级的实测值：1,054.2 vs 1,181.4 ns，赢 127 ns。按此上界外推整个 family 的理论天花板：

```text
create_free 1.05 × first_materialization 1.01 × identity 1.57 × explicit_free 1.12 × node_destroy 1.04
= 1.9298 ，开 5 次方 = 1.1405
```

其中 identity 的 1.57 是第 2.3 节的 method_call 地板上界。**两条完全独立的推导（第 2.2 节的"查表免费"路径与本节的"逐场景可达上界"路径）分别落在 1.120 和 1.141，都低于门禁 1.20。** 结论不是"当前实现没做到"，而是**这条门禁对任何实现都不可达，包括一个完美实现**。它把引擎主导场景放进了"Runtime 加速"family，编码了一个关于成本位置的错误理论；实现随后按这个错误目标优化了数月（ABI 4、stable record、Object Host 热 identity），损失是真实的，但正确结论是"修契约"，不是"停项目"。

### 11.2 signal 的根因判断是错的，真正的原因是一个便宜的通用修复

交接文档第 6.3 节把每次 emit 的成本归给"receiver snapshot/decode、继承检查、UTF-8 转换、StringName 构造/查询、通用 callable 状态检查"。读源码后这个描述与代码不符：

- 每次 emit 走的 `V8JsFunctionCallable::call`（`v8_typed_bindings.cpp:1379` 起）在快路径上是**精简**的：一次 thread-id 比较、一次 atomic acquire、isolate/context 比较、两次 Global→Local、HandleScope、参数装箱、`Call`。没有 receiver snapshot，没有继承检查，没有 StringName 构造。
- receiver snapshot 与 registry/callable-owner 那套重活在 **connect** 路径（`v8_direct_typed_signal_connect`），而场景断言 `nativeSignalConnectionCreateCount = 1`——整个场景只连接一次。

真正的热循环是 `state.rootNode.emitSignal("tree_exited")`：`emitSignal` 是**变参 API**，第一参数是 StringName，而传入的是 JS 字符串字面量，**每次调用都要做一次 JS string → `String::utf8` → `StringName` 转换**（后者含哈希与全局 StringName 表加锁查询）。

决定性的对照事实：

```text
JsBradge  native/jsbradge_runtime 内（非 generated）没有任何 JS-string → StringName 缓存
GodotJS   .tools/godotjs-source/bridge/jsb_string_name_cache.h
          TStringNameCache：以 v8::String 对象身份为键、双向索引、LRU 有界
```

V8 会内部化字符串字面量，所以重复的 `"tree_exited"` 在 GodotJS 侧稳定命中缓存，完全跳过解码与构造。一次 UTF-8 拷贝加 StringName 构造合理落在 200–400 ns 量级，与实测 415.8 ns/emit 的差额吻合。

因此这**不是**"signal 架构优化目标错位"，而是**缺少一个参照实现已有的通用缓存**，且它影响所有以字符串为键的 Godot API（`call`、`get`、`set`、`emit_signal`、按名 connect、`has_method`）。这是整个待办里性价比最高的一项，而交接文档的表述会把下一位执行者引开。

必要的诚实标注：以上是调用点与转换原语的源码追踪，不是测量。确认它需要一次只读源码成本模型，不需要重跑 benchmark。

### 11.3 交接文档埋掉了唯一具有商业含义的结果

`frame_mixed` 同时通过相对预算与绝对预算，快 12.5%，95% 下界 1.0707——而且是**在 identity 慢 9.6 倍、signal 慢 2 倍的情况下**取得的。在一份 648 行的交接文档里，它只是一行表格，从未进入结论；"如果对象域仅仅回到持平会怎样"（约快 26%）这个数字从未被计算。那是全部数据里最具决策价值的一个数。一份坐在通过了的商业帧负载上、却写出"可能没有存在理由"的交接文档，框架是错的。

### 11.4 残值分析方向对，但资产定价错了

builtin 66.9x（12.3 ns vs 821.9 ns）不是护城河：后续 test-probes 已证明该 workload 的 `Vector3.normalized/dot` 由 generated JS 本地执行，完全没有进入 `callBuiltinMethod`；GodotJS 可复制同类纯值 facade。把产品定价建立在 66.9x 上是危险的。PackedArray 1.32x 与容器 1.13x 更站得住但幅度小得多。真正耐久的资产是交付与审计体系（第五节）。

### 11.5 我的结论与前任的差别

前任的文档读起来是"架构失败了，考虑停止"。我读同一批证据加上 runner 与 GodotJS 源码后的结论是：**架构没有失败，是验收契约编码了一个关于成本位置的错误理论，实现随后按错误目标优化了数月。** 现在剩下的是两个具体、通用、且在 `.tools/` 下就有成熟参照实现的缺陷：identity 路径上约 1,430 ns 可避免的两级 C ABI + mutex + 数组扫描；以及缺失的 StringName 缓存约 400 ns/emit。把这两项加上契约一起修，仅凭现有证据就投射到帧负载快约 26%。

所以我给的是 Go，但理由不是"体面撤退"，而是：**在目前唯一存在的端到端商业形态证据上，它带着两个已定位、可修、通用的缺陷仍然赢了。** No-Go 只落在 20% 对象域目标上，而且我比前任更进一步——那个目标本就不该被写下来，因为它的五个场景里有三个根本无法表达 Runtime 侧的胜负。

仍然未解释的一项：`data_pipeline` 每轮 387,938 ns 超额无法由任何已测微观 family 解释（第 3.4 节）。这是矩阵的真实空洞，不是又一个 identity 症状。

## 十二、真正的根因：receiver 校验税，以及可确信超越的架构

### 12.1 一个理论解释全部四类结果

把胜负按"边界上是否出现 Engine Object"重新排列，规律是完美的：

| 场景类别 | 边界上有 Engine Object？ | 实测 | 
| --- | --- | ---: |
| 所测 builtin 值方法 | JS 值 receiver 与值返回，全程在 generated JS facade | 快 66.9 倍 |
| PackedArray / 容器 | 容器 handle，非 Object receiver | 快 1.13–1.53 倍 |
| method_call / property_get_set / vector3_write | **有** Object receiver | 1.006–1.056（持平） |
| object_identity_cache_hit | **有** Object receiver **且**返回 Object | 慢 9.60 倍 |
| signal emit | 每次调用构造 StringName | 慢 1.98 倍 |

`ptrcall + typed metadata` 相对 GodotJS 的 `MethodBind` Variant 调用是**严格删除**，本该在 method_call 上体现为领先。它没有体现，说明有一笔等量的新增开销。源码定位到了它：

`snapshot_v8_typed_object_receiver` + `resolve_record_pointer_fields`（`v8_typed_bindings.cpp:286`、`v8_typed_object_arena.cpp:1017`）在**每次方法调用**上执行：2 次 internal field 读取（其中 field 1 是 tagged value 且要做 `IsUint32` 类型检查）、约 18 项分支校验（`is_owner_thread`、`disposed`、`registry`、`runtime_epoch_exhausted`、`generation_exhausted`、epoch/generation 上界、`record->active`、`opaque.arena`、`opaque.registry`、`opaque.runtime_id`、`opaque.generation`、`opaque.owner_record`、ownership/class_id/engine_object_ptr 一致性）、1 次 `native_destroyed` 的 atomic acquire 载入，以及 6 项输出字段写入，跨 3 个不同 cache line。非 trusted 变体（用于 Object 参数）还额外做一次 `std::upper_bound` 地址区间二分查找加一次 `%  sizeof(record)` 取模除法。

GodotJS 的对应成本是：**1 次 internal field 对齐指针读取**。

**结论：generated direct binding 的红利被 receiver 校验税整额吃掉了。** 这是全系统最热的一条路径（canonical 帧负载里 1024/2144 次操作），而交接文档从未提到它，历史优化全部投在了 identity 和 signal 上。

### 12.2 这笔税可以被证明删除，而不是优化

那 18 项校验绝大多数在一次 owner-thread safepoint 窗口内是**不变量**：runtime 级字段（disposed、registry、epoch/generation 耗尽、arena 身份）在一次 JS 调用期间不可能变化；record 级有效性（active、generation、native_destroyed）按本项目自己的第九节不变量，**只能在 owner-thread safepoint 改变**。

因此：如果销毁路径在 safepoint 清空 wrapper 的 internal field 0（它本来就要访问该 wrapper 做 `Global.Reset` 与 tombstone），那么调用时读到非空指针即等价于有效。**18 项校验可以坍缩为 1 次 null 测试**，而这是集合意义上的严格子集——不依赖机器、调度或微架构。generation 计数器在此之后只用于防御 tombstone 路径自身的实现缺陷，属于 test-probes 构建可保留、release 构建可删除的冗余。

删除后 receiver 成本 = 1 次对齐指针读 + 1 次 null 测试 **≤** GodotJS 的 1 次对齐指针读（GodotJS 在部分路径还要做 ObjectDB verify）。叠加 ptrcall 对 Variant 调用的严格删除，**方法调用路径整体成为 GodotJS 的严格子集**。

### 12.3 确信度分层账本

| 层 | JsBradge 相对 GodotJS | 确信等级 |
| --- | --- | --- |
| 所测 builtin 值方法 | generated JS 本地 facade，未进入 Runtime | **当前 workload 实测领先 66.9x；路由可复制，语义边界仍待差分验证** |
| 容器 / PackedArray 编解码 | 删除通用 Variant 层或批量搬运 | **当前 workload 实测领先 1.13–1.53x** |
| 参数与返回值 marshalling | ptrcall + typed metadata 取代 Variant 调用 | **可证明领先** |
| V8 边界（Fast API 适用处） | 跳过通用 callback 序幕 | **可证明领先**（尚未充分利用） |
| receiver 访问 | 1 读 + 1 null 测试，取代 18 项校验 | **可证明不劣**，条件是先证明 safepoint 不变量 |
| 字符串键 API | 补上 GodotJS 已有的 StringName 缓存 | 只能到**持平**（现在是慢 2 倍） |
| 对象 identity 命中 | 与 GodotJS 同算法的 pointer map | 只能到**持平**；去锁需改用 ObjectID 键，收益退化为常数因子之争 |
| 对象构造 / 销毁 / SceneTree | 引擎主导 | 只能到**持平 ± 约 127 ns 的 Runtime 侧差额** |

**可确信领先的表面是"API 调用与值/容器密集"，可确信不劣的表面是对象域。对象域上不存在可证明的领先——任何要求对象域领先 20% 的规格都是不可满足的。**

按 canonical 帧负载的操作配比，2,048/2,144 = 95.5% 的操作落在可证明领先或可证明不劣的表面上，只有 96 次（identity + signal）落在需要修复的持平表面。**所以帧形态负载上的聚合领先是可以由严格包含关系推出的，而不是靠实测运气。** 这才是"理论上的确信"能够成立的正确表述范围。

### 12.4 与边界第 8 条的冲突必须由用户裁决

12.3 中"identity 去锁"一项与用户边界第 8 条（不得重新设计 owner-thread 无锁 ObjectDB）相撞。必须说清两者不是同一件事：被否决的是**无锁并发结构**（hazard pointer / RCU / epoch reclamation，允许并发读者与后台写者）；这里讨论的是**完全单线程的表**——没有并发读者（JS 执行全在 owner thread），没有并发写者（native free 只入队，改表只在 safepoint）。前任否决它的理由是地址复用 ABA，该理由由"表项携带 ObjectID、命中时比对当前 ObjectID"结构性消除，而不是靠假设不会发生。

即便如此，本文**不建议**把它当作首要投资：它只值一个常数因子，且必须先证明 safepoint 不变量。首要投资是 12.2 的 receiver 税删除，其次是 StringName 缓存，第三是 identity 走与 GodotJS 同算法的持平实现。

### 12.5 tombstone 路径审计：所需原语已经存在，只接了一条路径

本轮追加了一次只读审计，它直接决定 12.2 的可行性与工作量。结论：**把 receiver 指针在失效时置空的原语已经在源码里，但只接到了一条失效路径上。**

```text
v8_typed_bindings.cpp:278  tombstone_v8_typed_object_token(isolate, object)
                           → object->SetAlignedPointerInInternalField(0, nullptr)
                           （只清 field 0，保留 field 1 的 generation）
唯一调用点 v8_typed_bindings.cpp:5593 —— 显式 free() 提交成功之后
```

其余失效路径不碰 V8 wrapper 的 internal field。以外部 native 销毁为例，`V8TypedObjectArena::tombstone_host_binding_before_release`（`v8_typed_object_arena.cpp:3873`）只改 record 自身：

```cpp
record->native_destroyed.store(true);
record->active = false;
record->awaiting_gc_release = false;
record->opaque.object_id = ObjectID();
record->opaque.native_ptr = nullptr;
```

所以当 JS 仍持有一个引擎已销毁对象的 wrapper 时，它的 field 0 仍指向旧 record，**只有每次调用的那 18 项校验能拦住它**。这既是那笔税存在的真实原因，也说明它可以被结构性移除：

- 显式 free 路径上指针已被置空，**18 项校验在该路径上今天就已经是冗余**。
- 外部 native 销毁、weak GC、reload/teardown 路径只需在 owner-thread safepoint 复用同一个原语。这些路径本来就要访问 wrapper 去 `Global.Reset`，手上必然有可用 handle：先取 Local、清 field 0、再 Reset，冷路径三行。
- Global 已是 weak 且对象正在被 GC 的情形无需处理：此时不可能存在任何 JS 引用。

因此 12.2 的改动形态是**热路径纯减法加冷路径三行**，不是新增机制：把 18 项校验降级到 `JSBRADGE_ENABLE_TEST_PROBES` 构建，release 只留一次对齐指针读与一次 null 测试。这符合本项目"必须删除完整步骤才允许进入性能路线"的规矩。

尚未验证、必须在实施前逐条列举的一项：每条失效路径在 tombstone 时刻是否都持有可用的 wrapper handle。本轮只从"它必须 Reset Global"推出必然持有，没有穷举。这是 safepoint 不变量证明文档的主要工作量。

## 十三、建议的执行顺序

1. **取得路线裁决**（第八节三个问题）。在此之前任何 Runtime 改动都不应开始。
2. **先改契约，再写代码。** 当前 `object_lifecycle` 门禁会让任何正确实现失败，必须先按 3.5 的表修订 `workload-contract.json`，并补一个"对象属性返回容器往返"微观场景以关闭 `data_pipeline` 的矩阵空洞。
3. **删 receiver 校验税**：写出 safepoint 不变量证明与失效路径清单 → 把 tombstone 原语接到剩余失效路径 → 热路径校验降级到 test-probes → 用现有回归资产（双 session arena、reload、长会话、soak）验证，它们本来就在跑这条不变量。
4. **补 JS-string → StringName 缓存**，参照 `.tools/godotjs-source/bridge/jsb_string_name_cache.h`。
5. **identity 换成与 GodotJS 同算法的 pointer map**，验收目标写"持平"。
6. **只在 3 到 5 全部闭合、且非计时门禁重新通过之后**，再向用户申请一次正式 benchmark 授权。一次，不是搜索循环。

第 3 步与第 4 步都是调用域的纯减法，不触碰对象 identity 架构，却能把 `method_call` 从边际失败拉回预算带内、把 `signal_callable` 从灾难性失败拉回持平。它们风险最低、可由现有非计时门禁验证，因此应当排在结构性最大的第 5 步之前。

## 十四、V8 Fast API 分发诊断与由此产生的更正

2026-09-04 追加并更正。**本节此前的版本含错误结论，已整段重写。** 完整的最终架构、七家引擎对比、每条决定的备选与否决理由、以及本方案自身的劣势，见 `jsbradge-final-architecture-and-handoff-2026-09-04.md`；本节只保留与本文件其余部分直接相关的实测与更正。

### 14.1 实测：Fast API 已生效

`tests/run-v8-fast-api-dispatch-diagnostic.cjs` 只统计分发次数，不计时、不产生性能样本、不消耗正式授权。test-probes Runtime，JS 侧发起 200,000 次 `Node.getChildCount()` 加 200,000 次 `Node.isInsideTree()`：

```text
jsCallCount               400000
fastApiMethodCallCount    369188    92.3% 真的进入 generated Fast API C 函数
fastApiMethodRejectCount       0    进入后从不退回慢路径
```

**结论：V8 已经在使用 Fast API 路径。** 未走 fast 的 7.7% 是 TurboFan 分层前的预热。「fast 路径没被采用」这一假设被推翻。

### 14.2 二次更正：所测 builtin 是 generated JS 本地 fast facade

本节上一版把 `prototype->Set(...)` 的 Runtime callback 安装与原生 generated builtin 表，当成 `Vector3.normalized/dot` 的实际调用路径。**该归因已被 test-probes 推翻。** 当前可核对事实：

- `godot.full.generated.js:8711` 直接以 JS 实现 `Vector3.normalized()`；
- `godot.full.generated.js:8787` 直接以 JS 实现 `Vector3.dot()`；
- `vector3` 模式共发起 400,000 次方法调用，`callBuiltinMethodCount=0`、`fastApiMethodCallCount=0`；
- 原生 `callBuiltinMethod` 与 generated builtin 表仍是未命中本地规则时的 fallback，但不在这个 benchmark 热循环上。

因此 66.9 倍的正确归因是**选定纯 builtin 绕开 Runtime 边界**。路由容易被 GodotJS 复制；但 `real_t` 精度、NaN/Infinity、负零和退化输入的一致性尚未全面验证，不能把速度当成语义证明。

### 14.3 V8 硬约束（主仓 v8-fast-api-calls.h 一手源码）

- fast 调用**不能返回对象或字符串**："String and api object values are not currently supported return types."
- fast 路径不得堆分配、不得触发 JS 执行，因此不能抛异常。
- receiver 由 `GetAlignedPointerFromInternalField` 取回，"no validation is needed because Type checks are already done by the optimized code."

**推论**：返回对象或字符串的引擎方法**永久**走通用 callback，与实现质量无关。这与第七节第 3 条「JS 引用语义强制 Runtime 外部 pointer map」是同一约束的两面。

### 14.4 builtin 锚点已闭合

**实测：** `tests/run-v8-fast-api-dispatch-diagnostic.cjs` 的 `vector3` 模式已补入 full generated bundle；400,000 次调用得到 `callBuiltinMethodCount=0`。证据为 `.generated-checks/v8-fast-api-dispatch/latest.json`。

**结论：** 正式 run 的 12.3 ns/轮（约 6.2 ns/方法）不是 native 跨界成本，不能用于估算 Layer 1 可回收的纳秒数，也不能证明全面静态 native binding 的不可复制优势。

## 十五、2026-09-04 用户裁决与执行回写

本节是对第八、十三节旧开放项的后续裁决；若与旧执行措辞冲突，以本节和 2026-09-04 最终架构为准。

1. **动态 `MethodBind + Variant` 基线获批。** 仅用于构建期静态热点子集与包体调节；同一个 API 在一份发行包中只能有一个编译期确定的 route，不得运行时在 static/dynamic 间 fallback，也不得复活旧 `stock-gdextension` 模式。
2. **两层 API 获产品承诺。** 兼容节点 API 保持即时语义；显式批量标量 API承担多对象热循环，并以 flush/read barrier、索引化错误、固定容量背压和诊断可见性作为公开契约。该承诺授权产品提案，不等于授权实现。
3. **Layer 1 当前非计时闭合。** receiver 单次 token 读取与 per-arena 512 项 StringName LRU 已通过完整 Windows development-stage 和统一五产物准入；StringName 诊断为 516 次 JS 调用、hit=2、miss=514、eviction=2、teardown/restart 零残留。生成/Host 计数因正式 evidence 依赖保留，TLS 与类检查前移因生命周期/JS 方法借用语义撤销。
4. **性能仍未闭合。** 当前 release DLL 相对紧邻本批归档产物净增 3,584 bytes（约 0.0044%）；该数字是整批产物差，不是缓存符号级归因。本轮没有运行正式 benchmark，最新 run `windows-v8-canonical-mechanisms-20260903T091857Z-17784` 及全部 `false` 闭合标志不变。

Layer 3 的完整 v1 提案与成本模型见 `jsbradge-layer1-layer3-design-cost-model-2026-09-04.md` 第 5 节。正式验证 `method_call <= 0.95`、`signal_callback <= 1.10`、`frame_mixed <= 0.85` 仍需用户新的单次明确授权；任一失败即停止 Layer 2 并回到源码调用图。

## 十六、2026-09-07 单次正式验证回写

本节只更新第十五节之后的当前状态，不改写 2026-09-03 历史 run 的原始诊断。用户明确批准的唯一一次正式 run 已由 `windows-v8-canonical-mechanisms-20260907T002139Z-11832` 消耗；不得重跑或补样。

**实测：** 5/5 对独立进程全部退出码 0。`method_call` 的几何均值/上界为 `0.761720/0.773476`，`signal_callback` 为 `0.947378/0.960075`，`frame_mixed` 为 `0.701845/0.705433`，三条 Layer 1 预测全部达标。**由实测推导：** 第十二、十三节关于“receiver 与通用 StringName 路径值得做安全减法”的方向没有被本次正式结果推翻；端到端样本没有隔离单个组件，因此不能把全部变化归功于某一个补丁。

**实测：** 总体仍为 No-Go：`object_identity_cache_hit=8.965893`、`object_lifecycle=1.601605`、`scene_churn=1.906431`、`data_pipeline=1.262613`，`longSession=null`；六个商业闭合标志仍为 `false`。**未验证假设：** scene churn、data pipeline 和 identity 的剩余根因尚未由源码热路径逐项闭合，不从这些 aggregate ratio 发明结论，不复活第四种对象缓存，也不重论证“通用稳定领先 GodotJS 20%”。

用户对构建期动态基线的批准与两层 API 的产品承诺继续有效；它们分别要求独立语义/包体矩阵和 Layer 3 v1 契约，但均不等于自动授权实现。Windows V8 仍是唯一活动平台，Android、微信、抖音继续冻结。

## 十七、2026-09-07 安全修正后的口径

用户已批准先修调用安全，再评估共享 typed 调用内核。源码审核推翻了“非空 token 即可替代 release 存活校验”的充分性证明：native-free 通知入队与原生析构不是同一生存期边界，参数转换与引擎信号也可能同步进入 JS。release/test-probes 已恢复相同的有效性判定；未经无重入、JS 堆和错误等价性证明的 Fast API 暂停注册，生成资产保留。

**实测：** 两份 Runtime 的定向非计时用例均已覆盖同一 dispatch 内级联销毁、旧 Object 参数拒绝、同步回调和转换 getter 中销毁/重建。**由实测推导：** 旧正式 run 的阈值通过不能证明被删检查无必要性，更不能外推新产物的性能。当前源、产物 SHA、完整阶段及后续 admission 状态只以 `windows-v8-runtime-status.md` 为准，证明和八问成本见 `windows-v8-object-lifecycle-architecture.md` 第十七节。不重新运行正式 benchmark，不同步冻结平台。

## 十八、安全修复后的新单次正式结果

用户随后明确授权的新 run `windows-v8-canonical-mechanisms-20260907T063543Z-31564` 已完成，无重试或补样。**实测：** method_call=9.918611、signal_callback=1.050777、frame_mixed=3.491281，前者与后者未达原预测，全部 canonical 商业闭合标志仍为 false。**由实测推导：** 当前安全过渡产物不能作为达标商业基线，也不能跳过失败继续新内核实现。下一步仅先回普通 callback 调用图和成本模型；不以恢复不安全 Fast API 或删除必要安全检查来追分。详细证据与未验证归因由 `windows-v8-runtime-status.md` 第十五节维护。
