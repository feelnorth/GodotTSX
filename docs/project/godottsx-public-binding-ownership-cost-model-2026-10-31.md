# 公开 GDExtension binding 所有权与关闭清理成本模型

日期：2026-10-31。本文先于本轮 Runtime 修改。

当前结果：c224 release／2ae3 probes 已完成本轮原正确性和完整非计时验证；
c224单次正式性能也已完成，整体性能预算未通过。以下保留设计时与功能收尾时
判断，最新正式结果见文末。

## 已核对的完整调用链

**实测（源码核验）：** 当前 b947 的 `construct_typed_object` 先预留原 arena record，
调用公开 provider 的 `construct_attached -> construct -> attach`。构造沿用公开
ClassDB.instantiate；attach 经引擎 instance-binding 锁创建 PublicBinding，再单独
取得 binding 锁，扫描、插入会话关联并增加 live 计数，然后读取真实 Object 状态。
原 arena 接着发布 identity、JS wrapper、turn pin/journal。add/remove/get_parent
走既有 native slots/ptrcall；journal 收敛不等于逐方法查询全部 Node 状态。

显式 free 经原 receiver 准入、Signal 事务、wrapper tombstone、provider destroy、
引擎 PREDELETE、native binding 回调，再同步撤销 identity／确认销毁，最后回收。
父节点导致的子对象原生销毁保留原队列和 generation 校验。取消销毁走原回滚。
`object_explicit_free` 的循环也含 new，不能把其全部耗时解释为释放成本。

**实测（源码核验）：** GodotJS 的 `GodotObject::constructor` 直接调用
ClassDB::instantiate，Environment::bind_godot_object 发布原 ObjectDB/Global，
get_instance_binding 的 create_callback 直接返回原生指针。原生 free 回调立即
调用 Environment::free_object 撤销 ObjectDB。它作为引擎模块不协调 godot-cpp
library wrapper，也没有本 DLL 的扩展关闭全局链表。本项目的 library token 共用、
多 Runtime、SDK wrapper 协作是实际职责，不能直接照搬它的 session token。

对应源码：

- native/godottsx_runtime/core/godottsx_public_object_api.cpp
- native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp
- .tools/godot-4.6.2-src/modules/GodotJS/bridge/jsb_environment.cpp
- .tools/godot-4.6.2-src/modules/GodotJS/bridge/jsb_transpiler.h
- .tools/godot-4.6.2-src/core/object/object.cpp
- .tools/godot-4.6.2-src/core/extension/gdextension_manager.cpp

**实测（源码核验）：** b947 的 PublicBinding 无论是否有会话负责，都在创建时
取得全局 binding_list_mutex、插入关闭清理链，在原生销毁时再取锁摘链。
引擎自动追踪仅在 TOOLS_ENABLED、可重载扩展等条件下存在，不能直接删掉本 DLL
关闭清理能力。`classdb_construct_object2 + notification` 也不等价于当前构造：
Object::_postinitialize 还可能创建 signal_mutex，并且 placeholder 策略不同。
本轮保留完整 ClassDB.instantiate 路径。

## 删除的完整步骤及新不变量

**设计，待动态验证：** 一份 binding 始终由以下两者之一负责正常关闭：

1. 存在至少一个 RuntimeAssociation：由原 session live/in-flight/关闭协议负责。
2. 没有 RuntimeAssociation：由现有 DLL 全局关闭清理链负责。

在所有对外可观察的稳定边界上，`listed == records.empty()`。原生销毁期间，
引擎 binding 锁持有到回调返回，binding 即将删除，不再重新加入关闭清理链。

首次 attach 通过原 PendingAttach 事务在 binding create_callback 内直接发布
candidate 和 live 计数。该回调在引擎 binding 锁内、binding 尚未公开时执行，
因此不需要返回后再取本地锁扫描/插入同一条关联。其它已有 binding 的 attach
仍在原 binding 锁内核对；重复 attach 返回原 record，不替换 identity。

无会话的 binding 首次获得会话时摘出关闭清理链；最后一条关联 detach 时回到
关闭清理链，再发布 live 归零。native free 只摘除确实在链表内的 binding。
SDK-only binding 的创建、wrapper detach、最终扩展关闭路径保留。

因此，对新建且在原生销毁前始终由 Runtime 管理的对象，删除整个全局关闭链
入链/摘链生命周期，以及首次 attach 的第二次锁/扫描/发布过程。保留 PublicBinding
及关联 vector 分配，不把没有删除的成本计入收益。对 SDK 已持有或多 Runtime
对象仍按真实状态转换执行，不按类名、API、benchmark 场景分支。

## 线程、ABA、回收和重入证明义务

- 原引擎 binding 锁保护首次创建到公开；PendingAttach 为线程局部，只为匹配
  object/session/candidate 的本次事务供值，创建失败不发布完成标志。
- 所有已有 binding 的 records 与 listed 状态由原 binding 锁保护；链表链接
  仍由全局锁保护。锁序为 binding -> list；shutdown 只在取出链首后释放 list
  锁才取得 binding 锁，不引入反向嵌套。
- 最后 detach 先删关联并转交关闭链，再走原 notify_free/live/in-flight 归零；
  finish_close 不会留下无负责者的 binding。多会话 detach 不提前交出责任。
- native free 仍逐条同步通知所有会话，保留 identity exact erase、native death、
  generation/epoch 和 queued pin。SDK wrapper 在原 Runtime 通知之后释放。
- Ref callback 合取、owner-thread/worker 分工和受控最后释放保持；不镜像引用数。
- shutdown 仍要求 session_count==0、无生产者；此时全部存活 binding 必在关闭链。
  不新增原生 DLL 带活 Runtime 热卸载能力，不扩大 Godot 并发销毁合同。
- 不变更 Host ABI、arena record 布局、identity map、GC 协议、孤儿 Node 回收或
  PREDELETE/cancel_free 事务。原本禁止的任意 session 公开 token 不恢复。

## 五维成本与产品价值

| 维度 | 本轮成本／边界 |
| --- | --- |
| 性能 | 源码确定可删两次全局链表锁和链表写入，以及新建 binding 的第二次发布；实际 ns 和整体收益未验证 |
| 包体 | 少量条件与 listed 位，保留现有 vector；具体 DLL 字节及 PublicBinding sizeof 由构建核对；不新增生成 thunk |
| 平台 | 只改已有 Windows 公开 provider；不构建/同步 Android、微信、抖音 |
| 维护 | 用单一“会话负责／无会话清理”不变量替代所有对象全局登记；需覆盖角色转移和关闭回归 |
| 正确性 | 保留原全部动态检查及协议；新增检验首次发布一次、重复 attach、多会话转移、SDK-only 关闭和 callback 顺序 |

Windows V8：本轮验证范围。Android V8：相同 native 所有权方向可供后续审查，
未验证、冻结。微信和抖音：WASM/宿主加载边界不同，不继承 native DLL 结论，冻结。

**Amdahl：** 若被删除工作的占比为 f，剩余新增条件成本占原耗时 h，则
`T_new/T_old = 1 - f + h`。现有 b947 正式结果没有分项占比，f/h 不填数值；
不能从 29.39% 汇总差距推算两把锁成本，不能预先承诺追平。

即使 GodotJS 补齐相同能力，产品价值仍在官方引擎插件部署、类型化 SDK、构建
诊断、脚本 reload/回滚和版本验收。此修改不以降低生命周期义务换取分数。

## 验证与交付边界

先用真实生产 provider 的非计时断言核对新不变量和所有权转移，再构建两库，
完成官方引擎原13项正确性及两库原25场景×40轮完整非计时，保留原断言和预算。
原 b947 源码、DLL及正式结果保留；新DLL不继承性能成绩。正式性能须新单次授权。
没有新增栈采集、重跑正式或补样许可；失败不能改预算或拿旧结果代替。

## 实施与验证结果（2026-10-31）

**实测：** 改动仅涉及公开 Object provider、probes 声明和原 host probe 的追加
调用。112份 Native 输入中其余109份逐SHA保持，生产 arena／Host／SDK未改。
release SHA 为 c2248c13acdf6fb5579fb1526b80a15aca57f1c8c79642b761bcd87120256935，
70,094,848字节，较b947增加1,536字节；probes SHA为
2ae369cd20031a0cec09526d7f874b8eadd0dfe8b349b450cb4ed31f46e64618，70,593,024字节。
当前 PublicBinding sizeof 为168字节；没有对旧布局直接测sizeof，不把估算当实测。

**实测：** 官方4.6.2引擎的31项新增所有权断言全部通过，包括首次关联只发布一次、
重复attach保留原record、多会话／SDK wrapper共存、最后detach转交关闭清理链、
SDK-only关闭及worker原生销毁通知。计数直接确认：新建并原生销毁的会话对象
没有全局关闭链入链／摘链动作。这证明被删除步骤在该验证路径确实未执行，
不证明这些步骤原来占总耗时多少。

**实测：** 官方标准编辑器与官方发布模板各原13项正确性通过；两DLL在官方
发布模板上各完成原25场景×40轮、642检查点，原业务和断言保持，原300／420秒、
1GiB、High／0xfff预算与调度保持。record、native/GC队列、binding、Node journal
最终均归零。没有把probes工作集或整段运行时间当作正式性能结果。

**由实测推导：** 当前修改满足已覆盖的功能与回收合同，可以进入一次固定正式
对照。**未验证：** c224实际性能、原长期、compact及冻结平台；b947正式成绩
与c88a资格都不能转授。下一次正式沿用既有共同Host／V8、五对进程／原25场景，
原统计和预算、不重试不补样，尚待新的单次授权。

完整输入、两库、原件、职责转移断言和固定方案见
[c224验收结果](../../artifacts/windows-v8-public-gdextension/20261031-02/验收结果.md)。

## 单次正式对照结果（2026-10-31）

**实测：** 用户单次授权后，同既有b6c6 Host／V8 13.6.233.17、原五对十进程、
25场景完整执行，run为windows-v8-canonical-mechanisms-20261031T112536Z-276416。
5000原值、十个PID＋创建时间身份、1516项边界及原报告复算通过；零重试补样。

**由实测推导：** 19/25点估计、18/25上界低于1；6/7机制、22/22原子宽门、
2/3完整负载通过，整体Windows性能预算仍失败。场景周转1.237555／1.257640，
较GodotJS仍慢23.76%；对象生命周期族1.122923／1.132988，仍超原1.05／1.10门。
显式释放1.209954／1.243593、父节点销毁1.207300／1.223007已过原子宽门。

**实测的独立批次差异：** 场景本方绝对耗时较b947下降5.86%，GodotJS下降1.57%；
普通方法本方增加7.99%，GodotJS增加0.38%；数据管线本方下降2.10%，GodotJS下降
3.60%。Signal本方仅下降0.36%、GodotJS增加17.99%，新上界1.047584仍跨1。
这不是同批受控A/B，不能将全部变化认领为两把锁或首次发布的净收益，也不能
把Signal的点估计转好当成该整改带来的提速。现有证据不能唯一归因普通方法变化。

最新正式不继承其它版本，八flag仍全false、longSession=null。官方模板性能、
本DLL长期、compact和冻结平台仍未验证；单次授权已消耗，没有追加采样或代码
修改。全部25项、绝对耗时和五对明细见
[c224与GodotJS完整对比](../../artifacts/windows-v8-public-gdextension/20261031-03/c224-GodotJS完整对比.md)。
