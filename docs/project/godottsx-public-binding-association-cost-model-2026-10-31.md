# 公开 Object binding 的关联存储成本模型

日期2026-10-31。先于本轮Runtime修改。基线c224／2ae3，最新正式见状态93.225。

## 已核对的调用链与边界

**实测（源码核验）：** JS构造经arena预留record、公开ClassDB完整instantiate、
provider construct_attached/attach、引擎binding_create，再发布identity和wrapper。
挂接／脱离使用既有native slots和公开ptrcall；显式free经原Signal事务、tombstone、
provider destroy、原生free回调、identity撤销和arena回收。父子销毁的callback
及worker原生销毁仍走相同binding。没有理由删掉这些安全义务。

c224已消除有会话对象的全局关闭链重复登记，但PublicBinding.records仍为
std::vector：首次加入会话必分配数组，取关联需再访问该数组，binding析构时
再次释放数组。即使只有一个会话，也承担整段数组存储生命周期。GodotJS使用
其environment token，create_callback直接返回原生指针，不创建本DLL的跨会话
协调数组。公开library token须与godot-cpp共存，不能照搬GodotJS的token方案。

**实测（源码/构建日志核验）：** 普通方法场景循环调用getChildCount，返回独立
标量；普通方法完成不调用本provider的attach/free，也不逐次查询Node状态。
c224构建没有重编V8 binding/arena主体，公开typed provider因公共头依赖重编。
这排除了“循环新增了binding数组操作”的说法，但未排除链接布局、GC或运行
环境影响。两批结果不是受控A/B；普通方法+7.99%的唯一原因仍未确定，不据此
改动方法热链。c224场景仍慢23.76%，不能由该差额推数组分配的时间占比。

## 本轮方案及删除的完整步骤

仅在既有可选speed模式，将第一份RuntimeAssociation直接存入PublicBinding；
第二份及以后的关联继续使用原std::vector。compact保留纯vector的存储方式。
同一份关联没有额外副本，不新增pointer map、record缓存或对象池。

单会话对象从创建到原生销毁，不再分配／间接访问／释放外置关联数组；空的
SDK-only binding也不分配数组。多会话仍保留真实全部关联和登记顺序。移除
首项时将溢出数组首项移入内置位置，之后按原vector顺序处理其它项。
重新attach空binding重用内置位置，不修改原record、session或identity。

本轮不处理ClassDB构造、Ref retain、状态查询、Signal事务和arena回收。它们
需要独立证明，不能为节省开销假设新对象无父节点或省略postinitialize。

## 安全证明义务

- 创建期关联仍在引擎binding锁下发布；已有binding的全部关联访问仍在原本地
  mutex下。内置项和vector没有并发无锁读取，不变更锁序或计数器内存序。
- find返回的关联地址只在本次持锁操作中使用，不外泄；移位只搬session/record
  两个指针，不移动arena record，不改变generation/epoch或回收队列pin。
- free/ref按原登记顺序遍历，Ref返回值继续合取且所有回调都执行；SDK回调保持
  原位置。detach先删精确关联，最后一项转交关闭链，再notify/live归零。
- 重复attach返回原record，错误record的detach仍拒绝；多会话首／中／尾删除、
  首项提升、清空后重新attach和worker通知须用真实provider验证。
- 构造失败、PREDELETE取消、原生失效、SDK wrapper、Ref与孤儿Node安全合同不变。

## 五维成本、上限和产品价值

| 维度 | 设计成本与验证边界 |
| --- | --- |
| 性能 | 单会话删除一次关联数组申请、一次释放和该层取数；新增内置项分支与初始化。整体收益未知 |
| 包体/内存 | speed内置一对指针预计增加16B绑定内存，替代原单项数组16B请求；分配器头及舍入未知。sizeof和DLL字节以构建为准；compact不增加内置项 |
| 平台 | Windows V8 speed为唯一动态验证范围；Android V8仅可作后续源码审查，微信/抖音WASM路线不能继承，三者继续冻结 |
| 维护 | provider私有存储封装；复用std::vector溢出，不造通用容器、缓存或池；测试涵盖真实多会话移交 |
| 正确性 | 原锁、回调顺序、exact record、关闭链转交与回收协议全部保留 |

Amdahl：若原外置单项存储成本占比f，新增分支/初始化成本为h，则Tnew/Told=
1-f+h。现有证据不能给f/h填百分比，不预先承诺追平。多Runtime对象不继承
单会话零外置存储的结论。参照实现补齐后，产品价值仍是官方引擎插件部署、
类型化API、构建/诊断、脚本reload和可复核的长期验收。

先保留c224源码/产物/正式证据，新增真实所有权断言，构建两库，执行原源码门、
官方编辑器与模板各原13项正确性和两库原25×40完整非计时。原预算不变，失败
保留，不做新profile或正式补样。新DLL正式性能需要用户新的单次授权。

## 本轮落地与实测（6583／4165）

**实测：** release SHA为65830b2639b9d550a04f2cea72cf66eaae243160793102a3d1f20a76abd5e258，
70,094,848B，与c224字节数相同；probes SHA为
41651ca5ad93d82ca0636cfcef2bcae23116d11d39680dde15c483c41ec96fe5，70,598,144B，
新增诊断后比2ae3增加5,120B。112份Native输入只有公开Object provider一份变化，
其余111份及构建输入与c224逐SHA相同，Host／SDK未改或重建。

**实测：** PublicBinding由168B变为184B。两项真实新建单会话检查均确认
overflow容量为0；原31项加本轮26项共57项所有权检查通过，包括三会话首项
提升、中尾删除、错误record拒绝、清空重挂及worker登记顺序／恰好一次通知。
官方4.6.2编辑器和发布模板各原13项正确性通过；两库各原25场景×40轮／642
检查点通过，最终record、两类回收队列、binding及Node journal均为0。

**由实测推导：** 新建单会话binding确实没有外置关联数组存储生命周期；不能
推导为整个对象零分配。SDK-only binding没有单项数组可省，却仍增加16B；
多会话还需overflow，不宣称其总内存降低。compact通过预处理保留纯vector，
本轮没有构建或动态验证compact，三份冻结平台亦不能继承Windows结果。

**实测正式结果：** 6583已完成一次原合同Windows V8对照；18/25项点估计更快，
18/25项单侧95%上界低于1，6/7机制族、22/22原子项和2/3完整负载通过。对象
生命周期族为1.1229／1.1329，场景周转为1.2305／1.2573，性能总预算未通过。
普通方法为0.8939／0.9323，数据管线为0.9720／0.9879；完整25项见
[6583正式对比](../../artifacts/windows-v8-public-gdextension/20261031-04/6583-GodotJS完整对比.md)。

**未验证：** 被删成本的时间占比、整体收益的受控净值、普通方法跨批次变化的唯一
原因、长期资格、官方模板自身性能、compact及冻结平台。不从非计时运行时长推性能，
也不把功能通过写成追平。证据、原件和逐字源码差异见
[6583验收目录](../../artifacts/windows-v8-public-gdextension/20261031-04/验收结果.md)。
