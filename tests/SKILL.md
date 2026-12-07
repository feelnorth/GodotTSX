---
name: tests
title: "GodotTSX Windows V8 测试说明"
tags: ["tests", "windows-v8", "runtime"]
---

# Windows V8 测试说明

2026-10-30用户约束：优先官方Godot＋公开GDExtension，不到万不得已不自行
编译引擎；例外须先证明接口缺口并取得针对性批准，见唯一状态93.220。
当前c88a及下列Host验证仍属于旧实现资格。未来迁移保留原正确性、Ref/GC、
线程／ABA、重入、多Runtime、reload和完整负载义务；旧required-mode/stock拒绝
断言不得被解释为公开GDExtension技术不可行。新实现不能继承旧性能成绩，
也不能用放宽行为断言取得通过。本次仅更新约束，没有修改或执行测试。

长期验收报告传输：`node tests/windows-v8-canonical-long-report-regression.cjs`
覆盖旧marker、单key envelope与共享disposed record；收尾一次序列化并
复用给progress/stdout，单次print，重复／截断／额外字段及坏元数据拒绝。
原`windows-v8-canonical-long-session-regression.cjs`的17个业务、
GC／reload、内存及清理拒绝控制保持。完整真实Host报告payload字节对照
另见artifacts/windows-v8-long-session-report/20261030-01/；不把独立输出
重放当作0390三进程长期验收，也不因此重复Runtime构建或正式性能测试。

非Ref返回与满容量策略（18.81／18.82）：
`node tests/v8-turn-pin-capacity-regression.cjs`直接锁实际四份变化源、
105份未变源、compact完整投影及四处调用合同；原canonical／pin正文
保持。1008受控世界与八编译坏算法不冒充真实并发或GC。
`node tests/v8-engine-return-materialization-regression.cjs`核对255受控例、
八坏算法与按需C++包装／回滚；在读取边界精确逆回18.81，以保留原
oracle，不能拿历史投影替代当前新门。两库仍须原14实际正确性及
各原25×40完整非计时；新增bypass在原40轮scene须为每轮61637，
原16指标和六pin计数不得放宽。实际状态只见唯一状态93.207。
旧源码profile需本轮受限reader：
`node --require ./artifacts/windows-v8-engine-return-materialization/20261028-01/source-reader-bootstrap.cjs tests/v8-native-call-profile-regression.cjs`。
该reader只在精确旧文件的读取处适配，不挂钩fs或改断言；实际DLL
验证子进程不预加载。原哈希失败及所有后续验证原件分别保留。
新增计数和非计时不能证明净提速，正式须另取新单次授权。

固定值输入与Object边车分责（18.80）：`node tests/v8-closed-value-inputs-regression.cjs`
直接核实际生产源、其它108源、完整compact投影和新旧完整callback差分。
最终单主体使用运行时闭包值及延迟构造的Object边车；不合格签名使用
原Frame，未知输入保留原预分类与全部安全路径。两个新增空构造器
必须保留，分别删除时结构门直接拒绝，避免value-initialize原始容量。
1137例／18532断言、七个编译后坏算法、真实V8同正文shape的40项
证据分别绑定候选身份，不能把旧candidate SHA套到当前源码。
旧30源码门只通过完整字节精确读取投影保留原oracle，局部legacy
fixture预加载只改唯一binding读取，不修改旧夹具或全局fs。
产品仍须原14正确性、两库各原25×40完整非计时及16／6计数。
实际机器码资格由自动PE/COFF原件与独立逐块PC／字节／调用边证据
共同封存，不拿源码证明替代机器码。原64KiB内部包体门失败记录
保持；可选PC成本裁决另有精确DLL／源SHA绑定，不能伪称原门通过，
也不放宽正确性、资源或正式性能门。当前产物及进度只见唯一状态。

回调作用域职责补齐（18.79）：`node tests/v8-callback-scope-completion-regression.cjs --compile`
独立读取三份实际生产源并逐字逆回0610，compact整源投影保持；
核对3244个生成callback、三个转发、free的同步参数闭包及十项源码
破坏反例。真实锁定V8默认/jitless各42项，实际clear helper、
标量转发、GC、异常、嵌套和冷C++入口均覆盖；删除冷入口作用域的
编译坏算法必须失败。外部Host和标量common主体受控，不能代替
原14实际正确性及两库原25×40非计时。旧源码门只在读取边界精确
恢复0610字节，原oracle、哈希及负例保留；新门另读真实新源。
实际链接需确认回调分支整段绕过作用域构造/退出，冷及异isolate
分支仍保留；不能仅看函数中是否还存在HandleScope符号。性能及
当前产物资格只见唯一状态，不继承0610正式成绩。

固定 required-Object 静态路由（18.78）：`node tests/v8-static-required-object-regression.cjs --compile`
读取实际生产源，完整源精确逆回正式95ed，保留57方法／7签名映射、
原required事务及错误／fallback顺序。真实新旧entry的1260个分区和
三个编译坏算法须分别通过／拒绝；canonical／Host是受控外界，
不冒充真实GC／并发。旧28源码门仅在读取边界恢复95ed，原oracle、
断言和负例保持。两库原14实际正确性、各原25×40完整非计时及
完整TU／真实链接核验通过前不得宣称新版本合格或实际净提速。

单Object完成与多Object事务分责（18.77）：`node tests/v8-unary-object-completion-regression.cjs --compile`
直接锁完整实际生产源及compact整源投影，其它108份Native源不变。
完整旧/新生产完成算法425600个受控用例须比较有序外部调用、元组、
角色/proof_index、返回/失败及完成副作用；七个坏算法须编译成功后
被拒绝。单Object不再建立多Object账本，多入参原visited算法保留，
共享一份安全/Node收敛正文。外部Arena/Host受控，不冒充真实GC并发
或净性能证明。旧门只在读取边界精确恢复b4a4，原oracle/断言保持。
新两库、原正确性及完整非计时未过前不能继承b4a4正式资格。

独立纯值固定调用的临时retention（18.76）：`node tests/v8-independent-call-retention-regression.cjs --compile`
直接锁完整生产源及compact整源投影、108份其它Native源；编译完整
8c7e/新callback、原canonical/lease及完成正文，21返回形状、参数/
default、实际Object别名/独立实参、死亡/同址复用、关闭/epoch/owner、
入口失效/饱和、失败/嵌套均须保持原业务；七坏算法必须拒绝。
只减少纯值无别名域的临时lease，原pin、Object/Ref/借用和别名保留。
外部V8/Host世界受控，不冒充真实GC全并发或性能。旧18.75及更早门
只在读取边界精确恢复8c7e，旧oracle/断言原件不改；新门另读实际源
并接入原profile。实际两库及完整非计时未过前不能认领新资格或提速。

获批纯值完成合同（18.75）：`node tests/v8-owned-value-completion-regression.cjs --compile`
直接核对两份完整生产源，独立验证旧／新完成正文，speed44166项及受控
compact caller 44218项、21返回形状、六坏算法；原pin／lease、Object实参和
别名、非纯值完成仍旧，不冒充实际V8／GC全并发或性能证明。
另执行`node tests/v8-owned-value-completion-regression.cjs --compact-host-errors`，
证明活receiver的Host／投影错误仍拒绝，“忽略该错误”坏算法必须失败。
条件选择同时处理SPEED及!SPEED；修正前compact夹具通过不继承。
`node tests/v8-owned-value-binding-plan-report-regression.cjs`保留原业务
producer／checker完整SHA，独立断言新增session及减少receiver检查
的两项精确计数；旧计数及24项破坏反例须拒绝。只向旧checker传临时
计数视图，不改原报告，不用于正式报告重建。实际两库、原14组及两份
完整非计时的最终资格只见唯一状态93.187，未通过前不能认领验收。

生成构造器单publisher（18.74）：`node tests/v8-constructor-callback-publication-regression.cjs --compile`
直接锁住完整新生产TU、compact整个投影、32份原输入和944类唯一性，
12个源码破坏反例须拒绝。固定真实V8默认／jitless各588项，19场景、
7注册模式及四坏算法覆盖旧epoch、owner、旧metadata禁读／地址复用、
GC、namespace setter重入、半发布、通用BigInt重发和重复class guard。
GetFunction／prototype失败使用明确两处V8边界注入，Host、epoch分配器
和teardown外界受控，不冒充真实Runtime全并发／关闭证明；早关闭未
提交时两版均仍有效，成功关闭后才拒绝。继承门只精确逆出9a74四块，
原全部哈希／断言／负例不改；新门另读实际生产源并接入原profile。
真实两DLL、原14门、各原25×40完整非计时、linked步骤与新增成本只见
唯一状态93.184；源码或非计时通过不等于性能，正式前另获单次授权。

零实参固定调用完成边界（18.73）：`node tests/v8-zero-argument-completion-regression.cjs --compile`
独立锁住完整生产回调、compact整文件投影、7份原生产源和13个源码
破坏反例。完整旧／新callback及实际canonical／lease正文执行24282
项受控差分，18种返回形状、五个坏算法必须拒绝；V8／Host／回收
外界受控，不冒充实际GC／全并发或性能。继承门只精确逆向18.73，
旧hash、断言及负例保留；独立新门读实际生产正文，接入原profile门。
实际9a74／0561原14正确性及两库各25×40完整非计时已过，事实只见
唯一状态93.182。首版丢失首次pin尝试被原binding-plan拒绝，原断言
未改，修正后全部重验；prepare已有59 pin，不把run.reuse为0误当
所有调用无pin。当前无正式性能结论，新正式前须单次授权。

固定native receiver转运层（18.72）：`node tests/v8-native-call-transport-regression.cjs --compile`
直接锁住四份实际生产源、compact整个投影、d4df八段精确逆向及13项
源码破坏反例；26类参数264项受控差分、4坏算法和2非法成员读取
拒绝通过。资源／Host为替身，不冒充真实V8或性能。继承门只在读取
边界恢复旧oracle，旧hash、断言和负例不变；新协议另读实际生产源
检查，已接入原profile门。实际两speed DLL原14正确性及各25×40
完整非计时、额外传参／通用适配成本和旧失败只见唯一状态93.180。
当前两新DLL不继承d4df正式；未做新正式或profile，正式前另获单次授权。

普通Object方法callback载荷（18.71）：`node tests/v8-method-callback-payload-regression.cjs --compile`
独立锁住完整三源、compact整文件投影、ab51精确逆向和18个源码破坏
反例。固定真实V8默认／jitless各1482项检查，5坏算法必须拒绝，含
同身份发布失败使旧回调失效、getter后复核、owner／epoch、GC及
metadata释放后PAGE_NOACCESS；不是Host／GC全并发或性能证明。
原indexed-slot门和204项差分保留，通过精确逆向只检验旧slot义务；
新的私有载荷另读实际生产正文编译，不依赖逆向oracle证明新算法。
真实两DLL的原14组与两份25×40非计时不可省略，正式仍须新授权。
最终d4df／f430的上述原验证已通过，事实及所有中间失败只见唯一
状态93.178。夹具保留arena private边界，新epoch入口不公开通用
验证器；160窗口原16计数相同不代表净提速，未跑正式性能。

Object只读局部地址资格（18.69）：`node tests/v8-object-token-boundary-regression.cjs --compile`
锁住完整三源及compact投影，22源码反例、真实固定V8默认／jitless各
37204项、10坏算法及6类非法字段改写编译拒绝，包含整值复制／自赋值、
实际CallLocalArray／span／optional／异常、raw溢出、跨arena及错线程。
外部Host／pin世界仍受控，不替代实际DLL或全并发证明。原18.68门经
完整严格逆向保留全部旧断言和反例，新算法另读实际生产源验证。
原14组、两库完整非计时、所有中间失败只见唯一状态93.174：probes
原全量通过；release默认调度300秒超时保留，固定正式High／0xfff后
原业务／300秒／1GiB完整通过，不能伪装为首批全绿或净提速。
160窗口原16项计数不减，release缺失探针字段不当0；正式仍须新授权。

私有Object token页定位（18.68）：`node tests/v8-object-token-index-regression.cjs --compile`
冻结完整三源、全部proof接线与compact整个投影，15个源码破坏反例
必须拒绝。固定真实V8默认／jitless各29266项及七个坏算法覆盖来源
epoch、旧generation、非单调页、扩容、所有槽、分配失败和raw溢出
回退；外部Host／pin／回收仍为受控world，不冒称全并发证明。
继承门只精确逆向本包，原哈希、断言和负例保留；新协议另独立编译，
原完整前端可观察事件模型不充当新地址proof。builtin-tag原门仅新增
显式/Fo到其原临时runDir，保留全部23 tag／边界／零分配及负例，
不得覆盖用户根v8-builtin-tag.obj。原14项实际资格、两库各25×40完整
非计时／teardown及实际指令／新增成本只见唯一状态93.172；首次Node
OOM失败保留，接续不改绿原批次；当前新DLL不能继承91fe正式成绩。

原identity表删除收拢（18.67）：`node tests/v8-identity-delete-regression.cjs --compile`
锁住五个完整map函数、原record／锁及compact整个TU，12个源码破坏
反例须拒绝。真实旧／新map与独立oracle、混合home／回绕120种删除
次序、满表、旧tuple、条件替换、实际vector分配失败及持锁线程world
375025项检查通过；三坏算法须exit41。合成计数区分新增删除guard、
占用槽处理及搬移，不计时、不当原地址轨迹。继承旧门只精确逆向
本包五函数，保留全部旧断言／负例，新路径另独立验证；actual原14
门、两库完整25×40、额外机器码成本和实际表状态只见唯一状态93.170。
不覆盖用户原v8-builtin-tag.obj，不将未重跑门说成本轮执行。

required-Object无输出准入（18.66）：`node tests/v8-required-object-projection-regression.cjs --compile`
独立锁住完整三源、compact投影、同一canonical谓词、封闭caller与
14个破坏反例。编译实际旧／新生产片段，保留2520项完整输出／失败／
别名、1260项无输出／默认／未知context及420项原pin清理对照；新侧
encoder另沿原57方法的570 ABI、570默认次数、171嵌套与完整前端
21760项原断言验证。Host／GC／线程世界仍为受控替身，不代替真实
DLL或全并发证明。继承九条读取接线只作20区间严格逆向，恢复原始
换行／旧哈希及原全部断言、负例；新路径由上述独立门检验，不把
逆向旧逻辑冒充新路径测试。实际原14门／两库完整非计时、linked
减法及额外转发成本／包体只见唯一Windows状态93.168，不预支性能。

callback环境准入复用（18.65）：`node tests/v8-pair-context-regression.cjs --compile`
锁住三源限定差分及唯一已审查caller，12个破坏反例须拒绝。原完整
tuple／地址／native-free／pin算法不变，默认及未知阶段仍走FULL。
新当前改前／改后1140项及10项公共入口检查保留原1140项对象准入、
48清理／48固定签名边界；只计环境门次数，不计时。外界／回收为
受控替身，不能代替实际V8／Host或全并发证明。旧源码门通过精确
逆向保留原哈希、负例及原始换行，不放宽断言；独立新门检验新算法。
原14实际门、两库完整非计时及40轮实际步骤核对的事实只见唯一
状态93.166；compact三整文件投影不变不等于compact DLL验收。

客户端依赖所有权：`node tests/godot-cpp-dictionary-move-regression.cjs`
锁住完整生成器逆向与6个破坏反例；原patch链门只增加第二允许补丁
及结果路径，原负例保留。真实库的重复赋值、自移动、共享private与
typed字典使用独立GDExtension验证；完成事实只见唯一状态93.162。

合法UTF-8读取层：`node tests/v8-module-source-read-regression.cjs --compile`。
完整core精确逆向2823、13个源码破坏反例；旧模块通道门只增加独立
逆向，恢复全文d8dd61d2及原19负例。完整生产读取与固定Godot解码
函数共2313744检查，穷举Unicode标量／双字节输入，对照独立UTF-8
oracle并拒绝六坏算法；文件／容器为受控模型，不代替真实DLL输入
差分、OOM、并发文件修改或原长期门。当前事实仍只见状态93.162。

模块数据通道：`node tests/v8-module-source-data-regression.cjs --compile`
锁住五份完整产品源的精确逆向、正向唯一接线和19个破坏反例；
固定真实V8编译完整新旧函数及String编码，compact／speed、默认／
jitless原88项语义差分、50项字节输入、4项边界和6个坏算法必须拒绝。
完整快照predicate／clone在3个编译期选择下另做63项受控检查，3个
元数据浅复制／正文深复制／可写形状误共享算法须拒绝。旧reload源码
门只将一项旧内联duplicate断言接入五源精确逆向，逆向该单行后全文
仍为4caa2456；不删原断言或降低准入。Godot容器／JSON转义
与safepoint为受控替身，不是实际DLL长期内存或性能资格。原CommonJS
源码门接入该独立回归，旧全部断言保留；完成事实只见唯一状态93.162。

固定9422验收收尾见唯一状态93.161。`repository-text-scan-regression.cjs`
锁住原active-route完整源码的四处接线逆向，原路径／正则／负例不变；
最多8个文件读取，异常须等在途关闭后拒绝，不排除ignored活动输入。
`windows-v8-validation-inputs-regression.cjs`锁住原compact默认及显式
speed＋共同Host选择，原短会话／reload断言和目标时限不放宽；隔离
项目准备空class-cache，不复制历史／冻结产物。`windows-v8-canonical-long-session-regression.cjs`
读取原3×60／30分钟合同、核对实际工作／GC／reload／identity及真实
最终计数的解析，原17个破坏反例和新增12个采样握手反例须拒绝；两项
增长都独立核对32 MiB可通过、超过1字节须拒绝。`windows-v8-memory-sampler-regression.cjs`
只用自己的有界空子进程核对原observe-only默认、峰值拒绝以及同PID轮末
采样后才能放行；轮末样本缺失时即使业务进程正常退出也须拒绝。
这些工具夹具不是实际Runtime长期通过。正式长期入口为
`node tools/windows-v8-runtime-validation/run-canonical-long-session.cjs`，
无减轮数／时长选项，不产生API耗时或正式性能样本，不改原正式报告。
实际完成／失败、身份和测后test-only差分只由唯一状态维护。

18.63共享调用控制快照：原journal门先执行
`v8-method-post-call-capture-regression.cjs`，五个完整body只允许锁定
的值／引用捕获差分；逆向后原完整TU哈希及compact完整投影必须
不变，15个破坏反例须拒绝。ReturnValue／error／地址资格与所有
拥有资源仍为原引用；不是删生命周期检查。继承journal／frontend
全部旧断言、负例、10880／21760完整差分保持，不改旧oracle。
隔离编译及COFF变化不代替真实DLL正确性、完整非计时或净性能；
本包当前实施／产物／全部失败与完成边界只见唯一Windows状态93.158。

当前默认测试面只覆盖 Windows V8 开发阶段，不执行 Android、微信、抖音、Apple 或 JSC 的构建与最终验收。

18.62标量缺省借用已撤回，见唯一Windows状态93.157。三准备消费者、
元数据／生成器和八份继承测试接线均恢复实验前原始字节；没有删改
旧断言／负例。五份新增实验测试连同d95d／62a3和确切差分归档于
artifacts/windows-v8-scalar-default-withdrawal/20261021-01，不再提供
活动测试命令。原287053项受控检查、12负例、原14门、两库完整非计时
及正式结果保留为18.62历史证据，不移给恢复后的14bc／6f49。
恢复原字节不等于实测提速，也不证明18.62为退步独占根因；旧failed
全部保持。下一工作为完整Object事务源码对照，无新正式或采集许可。

18.61 journal策略分路：`node tests/v8-journal-strategy-regression.cjs`
锁住完整五事务、整TU精确逆向、compact完整投影和13项破坏反例。
原fused门调用该独立门后再逆向，保留原5点／4负例；其它继承门
同样保留原哈希／全部负例，不把新形状替换成宽松正则。`--compile`
编译真实ABI、完整prepare/scope/新策略和原raw TLS控制流，720组
资源／事件对照覆盖模式变化、失效、嵌套、异常及三返回合同，三
坏算法须exit41。完整当前try／outer另做21760项journal／fallback
及两profile差分，原10880前端与全部准入／默认／嵌套检查不减。
原准入片段夹具只精确逆向无关策略，当前完整新前端另编译；替身
不证明真实GC／并发或性能。原14门、两DLL完整25×40非计时及实际
机器码／新增成本／所有失败的完成事实只见唯一状态93.150。正式
性能仍须新单次许可，不提供自动重跑或放宽原预算的入口。

2026-10-20 c78a单次CPU／V8对照见唯一状态93.149。业务窗口取证
不代替完整采集：两个目标merge原60秒超时且无teardown，独立raw
调度复数原240秒超时；不得把bodyCpuCoverageVerified=true写成
fullSequenceCpuCoverage或整体验收通过。一个业务结束之后的raw-only
CPU键保留，任何完整业务anchor内缺键仍拒绝。完整NT路径来自
实际文件句柄证明，不猜FileObject或尾部文件名。只新增离线诊断／
文档，无新Runtime测试通过声明、构建或正式性能样本。18.61未实施，
不提供自动重跑或放宽上限命令。

required-Object静态签名入口（18.60）已撤回，见唯一状态93.148。
受控差分76,160项、11项破坏反例及原14门通过不等于全量准入：
cf28 release两次原300秒非计时超时，旧c78a同预算完整通过。四份
原测试及Runtime源码均精确恢复；四个新增实验测试已连同DLL／
机器码归档于artifacts/windows-v8-required-signature-entry/20261020-01，
不再提供活动测试命令，不改绿历史失败。当前为原c78a／54a3，
无新性能提升；当前另批完整CPU／V8栈对照不是正式benchmark。

固定名称同步消费（18.59）：`node tests/v8-name-immediate-copy-regression.cjs`
锁住三个完整生产函数、原三文件的精确逆向字节、compact投影、唯一
借用消费者及Host最后读取位置，14项破坏反例须拒绝。原indexed门
先逆向这一独立已审查差分，全部原哈希／负例保留，不改旧基线。
`--compile`编译完整生产借用函数及真实std::list／unordered_multimap，
执行22项命中／miss无副作用、碰撞、LRU、256边界、线程／关闭及
先拥有再清空的受控检查，三个错误算法须exit41拒绝。V8／Engine为
替身，不证明实际GC或净性能。原typed-return三session／两reload及
全部旧用例保留；独立int／void热窗口各要求borrow-hit和原hit增1，
原Host一次调用断言保留，release须不含新增计数。Runtime两库及
完整非计时／机器码／实际包体资格只见唯一Windows状态。

`node tests/generated-object-variant-regression.cjs --compile` 验证20个
完整生成Object→Variant helper、compact原投影和原完整生成器；编译
真实解析函数并以Engine／Variant替身核对已有wrapper、slot、惰性物化、
合法null与拒绝路径，旧算法须复现丢失。它不是实际GC／Engine／性能
证明；真实语义仍在原typed-return三session及原全部speed门内验证。

## 当前门禁

变参固定前缀Host桥（18.57）：原RawArgs和Typed Host门先核对独立
engine-typed-host-vararg门；三个完整生成函数、原生成器及旧Host完整
源码用限定逆向保留原哈希／全部旧断言，18项破坏变异须拒绝。
--compile编译真实ABI和完整生产解析、调用、客户端加载／调用控制流，
Engine／Variant为资源事件替身；旧表保护页、能力／长度／指针拒绝、
一次执行／业务错误、嵌套和寿命及三坏算法反例不代替实际Godot／GC。
typed-return原三session追加七项真实int／void签名、额外变参identity、
重入／缓存驱逐、断连销毁／旧wrapper及this检查；原检查和预算不减。
当前两DLL／共同Host及完整非计时与性能资格只见唯一状态93.141。

调用完成去重（18.56，退役实验）：按唯一Windows状态93.139精确
恢复旧profile／scalar接线，三个新增测试逐字归档后移出活动tests。
原31,616项受控差分、五坏算法及八源码负例证据保留，不改写失败
或拿它们作真实V8／Host／GC／吞吐证明。当前门回到下述18.55及
此前义务；不为撤回修改旧哈希、负例或正式预算。

私有callback Data（18.55）：原native-call-profile先调用新indexed
源码门，三完整生产文件仅允许锁定差分、compact完整投影不变；
11项破坏变异必须拒绝。继承的旧表示／整TU门先精确逆向本包，
保留原哈希与负例，NIL负例仍可独立变异，不因“非当前文件”先拒绝。
--compile使用固定真实V8、完整旧／新factory／五类解码与slot验证，
默认／jitless共408项比较，另三份epoch／role／lossless错误算法必须
exit41拒绝。替身不能代替真实Host／GC或性能。实际arena原40项保留
加7项indexed检查，compact仍22；两DLL及实际门完成范围只见状态。
typed-return的隔离项目同时写list=[]空全局脚本缓存，并拒绝该cache
加载ERROR；原61／22／37等负例、三会话与60秒预算不变。这个准备
输入修正不证明历史超时的原因，分批失败／诊断／续验只见唯一状态。

Callable NIL返回（18.54）：原RawArgs门先独立核对两完整旧生产函数、
完整TU及compact原算法，再反向还原限定差分给原全部旧断言／负例。
12项破坏变异必须拒绝。--compile编译完整旧／新call和invoke，使用
固定真实V8及带资源事件的Variant／转换替身；默认／jitless各1280组，
覆盖错误线程、两context、零／带参、discard、异常、转换失败及输出
别名改写，三种错误算法均须被反例抓住。替身不是实际Godot ABI或
任意NativeCustom并发证明。原生dispose probe保留全部原门，probes
增加32项真实Variant的NIL返回检查；两DLL及正式资格只见唯一状态。

显式销毁事务（18.53）：原single-validation-free／native-destroy-boundary
及callback-scope／RawArgs全文件门先调用v8-raw-destroy-once-regression。
七个完整生产函数反向还原原哈希；compact完整算法、私有资格唯一
发布者／消费者及17个破坏变异保留。追加--compile编译完整旧／新
准入和raw销毁，512项受控差分覆盖显式／GC、取消／确认缺失、失败、
空Global和pin blocker；外部V8／Host／回收及按load注入的失效为替身，
不称真实并发／GC证明或吞吐。实际两DLL、原14项门、完整非计时及
linked步骤／成本只见唯一状态，不由计数减半预支性能。

原始StringName输入（18.52）：原profile门接入native-name-input差分门，
保留原固定快照完整正文／complex和NodePath回退、原string-input实际
探针及compact完整名称LRU算法；10个破坏变异必须拒绝。speed复用
既有512项名称缓存，仅缓存≤256 UTF16代码单元的独立key；原真实
探针增加同内容句柄命中、驱逐后拥有值、长串不入表及external父串
强根负控制／有界GC。binding-plan只将原StringName一次兼容解码
从预期计数删除，Vector3及全部原准入／Host／回收断言保留。
原typed-return两库各三session接入五类名称输入检查，保留原15项、
容器／Callable／GC／reload／teardown断言；Unicode只检验可观察结果。
实际DLL、原套件、完整非计时与性能资格只见唯一状态。

native值所有权（18.51）：原profile／storage门接入共享所有权回归，
冻结原两生产函数及NativeValue／ActualStorage；只准同类型Callable
标记与最终槽move，10项破坏变异须拒绝。--compile编译原／新完整
模板及三种错误算法，在受控资源中核对默认／类型／失败／嵌套及
最终释放位置；不冒充V8／Host／GC或实际吞吐。原18项Callable交错
与两DLL实际门／完整非计时序列保留，结果只见唯一状态。

对象记录废弃载荷（18.50）：原arena源码门增加三类废弃名称缓存字段
及两类清理的五个拒绝反例，不删除原生命周期断言。原typed-return
两DLL／三session增加Node挂接前后改名、销毁旧wrapper和新对象名称
检查，并跨原有GC／turn验证旧wrapper继续拒绝；不冒称实际同址ABA
或性能证明。原single-admission的历史record对照只扣除该废弃Global，
其它字段逐字锁定，原14变异另加重引入／误删字段两项。真实布局、
构建及原门结果只见唯一状态。

原生实参传输／identity发布（18.49）：原native-call-profile门接入
v8-raw-args-transport-regression.cjs与v8-identity-publication-regression.cjs。
前者核对466个生成声明／定义、完整原正文、五个共享前端和生成器
的限定类型迁移及15项破坏变异；其它Object载体不动。后者保留
compact完整旧发布函数，锁住speed同一mutex、旧tuple验证、rehash
后重探测与原计数，10项破坏变异须拒绝。--compile编译真实旧／新
map及完整发布控制流，对照两profile、实际vector分配失败和两个
错误算法负控制；V8／Host、地址归属／线程环境为受控替身，不称
真实GC／并发证明或吞吐改善。新DLL及原实际门结果只见唯一状态。

零参标量一次准入（18.48）：原生成scalar门接入
v8-scalar-single-admission-regression.cjs，15项破坏变异锁住两个真实
前端、owner／关闭边界及原pin／lease／错误／完成后缀。--compile
复用原完整生产准入差分，另加168项generated／shared对照；原1140项
Object、48项cleanup、48项fixed不删。替身不代替V8／Host／并发。
默认speed的binding-plan普通／identity阶段要求每调用一次canonical
receiver准入，原1／1个pin获取及同量释放；identity的getChild(0)原
primitive路线不发布首次pin，getParent发布child的pin。旧推测resolver计数不再
要求大于0，不以零推断没有pin使用。direct可选旧adapter仍保留原
正计数要求，原所有native／getter／销毁／GC断言不删。实际构建、
原完整套件和正式性能只见唯一状态，不以源码通过预支收益。

同包primitive共享保活门从原primitive-route门调用，冻结真实旧完整
函数，只允许现有pin disposition、无pin原lease及proof贯通；原代码
负控制和13项破坏变异须拒绝。实际清理／原子lease／完成控制流参与
84项准入、配对释放、失效清退及受控同址新generation比较；另核对
全部68个primitive纯字面量缺省及native后先检查捕获token。已有pin
时旧lease阶段消失、无pin原lease保留；不假设失效pin永远保留。
外部native／回收世界仍为替身，不是实际allocator ABA、并发或吞吐证明。

报告失败诊断（93.108，工具回归）：原benchmark-core门接入
windows-v8-benchmark-failure-diagnostics-regression.cjs，34项纯Node／
临时文件检查覆盖原错误链、JSON pointer首差异、UTF-8分块、体积
截断、排他留存、写盘／资源失败及路径junction拒绝；资源API为
替身，不启动Godot／正式采样。普通原生Error栈仅接受当前检查过的
Node内建getter及默认formatter，任意getter／toJSON／自定义formatter
不执行。原core门保留11类重签篡改和缺原文件拒绝，并检查真实
重建payload留存及来源／lineage底层原因；原编排门覆盖写报告／
验证失败后不重跑、留存失败及冻结Error不替换原错误，成功路径
不得调用失败观察。canonical失败清单保留code／stage／cause与
诊断路径、unknown=null、原不重试／不覆盖规则。人工fixture不
进入正式统计；详细执行与限制仅见唯一状态，不恢复93.107有效性。

普通V8回调作用域（18.45，限定验证）：原native-call-profile门接入
v8-callback-handle-scope-regression.cjs，锁住22个私有FunctionCallbackInfo
入口、仅Windows speed借用V8边界及43个其它显式scope保留；恢复旧
scope后逐函数SHA须相同；75处文本引用、15个注册／转发函数及native
引用文件集合也须保留，13个破坏变异必须拒绝。此保守文本门不是
C++ AST或任意alias证明。--compile使用实际
生产适配类型与固定SDK／wee8.lib，compact、Windows speed及仅取消
_WIN32选择的负控制分别执行默认／jitless，共150项正常／构造、GC、
handle block、重入、异常身份及C++入口负控制；非Windows选择不是
Android或小游戏构建／资格。原完整前端10880项差分仍保留compact
全部事件、speed全部非scope事件及显式scope边界次数；原15个负例、
传输／pin／准入断言不删。实际两DLL、linked、原非计时套件、包体和
开放项只见唯一状态；步骤删除不等于净性能或完整商业验收通过。

共享前端工作区（18.44，限定验证）：原required-Object传输门
接入v8-required-object-frontend-regression.cjs，用冻结的真实try／outer
entry锁住完整算法和原布尔分区，15个破坏变异必须拒绝。--compile
编译两profile的新旧完整函数，执行10880项前端差分，其中compact
5440项；另检查native形状确实只构造1槽而非16槽token。V8／slot／
pair、pin清理、Host和fallback外界为受控替身，不冒充真实GC／并发。
原1140准入／48清理／48固定边界、57方法的570项传输／570项默认
次数／171项嵌套检查、47项pin及地址／发布差分保留；源码门只迁移
模板接线、局部表示与不可变argc
拼写，不删除原负例或原行为义务。实际DLL／机器码／包体和开放项
只维护在唯一状态，不用构造计数或栈字节预报性能。

注册method Data（18.43，限定验证）：原trusted-call-boundary门调用
v8-registered-method-data-regression.cjs，9项破坏变异锁住冷工厂、
三个私有args.Data来源、speed格式分路及compact/public原义务。
--compile抽取旧/新真实decoder及原epoch/slot控制流，每profile62项
受控差分；V8格式和owner为替身，不代替真实V8/GC/性能。原
single-validated门同步修正namespace回调的现有registered decoder
名字，并增加三类转换后复核/role的6个反例，不删除原先后顺序义务。
stable-slot门沿当前薄callback追到共享entry、registered snapshot及
slot/epoch解码，constructor追现有registered decoder；新增4个绕行/
错误role反例。两项旧门失败均以原089b源码重现，原回执保留，不把
函数名迁移说成Runtime修复。实际两DLL、非计时完整序列、环境失败
和未闭合项只见唯一状态；诊断退出预算不作为性能证据。

required-Object共享原生传输（93.94／18.42）：原required-Object门接入
`v8-required-object-native-transport-regression.cjs`，核对全部57方法／
7签名映射、完整共享前端及原失败／pin／fallback／post／计数接线；
17项新增破坏变异须拒绝。`--compile`编译当前生产encoder与冻结的
旧真实Host分支，执行570项传输、570项缺省次数及171项嵌套局部检查。
原single-admission差分同时核对legacy／native两路，共1,140项准入、
48项cleanup和48项fixed边界；原57×2／47／24及负控制保留。
Host／类图等外部世界仍为受控替身，不单独作为整体DLL准入。
旧接线断言随共享入口／局部carrier迁移，不删原行为义务；实际两DLL
原suite、容器／销毁、完整非计时序列及机器码／代价只见唯一状态，
通过不代替compact DLL、完整stage、长期会话或新单次正式性能测试。

共享对象一次准入（93.90）：原callback-address-proof门调用
`v8-call-single-admission-regression.cjs`，14个破坏变异锁住canonical
完整字段、成功后局部pin disposition、getter后计划复核、单Object
首次pin在class之前及原multi／完成后缀。`--compile`抽取新旧真实
生产片段，以封存f318为oracle，执行570项required-Object差分（含
24项cleanup）及24项fixed转换边界；原57×2／47／24及publication
差分不删。外部世界为受控替身，不冒充真实V8／Host／GC或线程。
两条继承旧源门改用显式profile条件：native-slot分别核对compact／
speed全映射，constructor核对direct=false活动Host链；未知条件、
结构破坏及活动绕行必须拒绝，不以冷metadata名字误判默认路线。
实际两DLL原suite／容器、完整非计时序列、linked及未闭合项只见
唯一状态；source门通过不代替compact DLL、完整stage或正式性能。

私有callback Data（93.86）：原container-receiver／native-call-profile门
调用`v8-native-callback-data-regression.cjs`，14个破坏变异锁住首次
External判别、state传递、registry错误顺序及compact原初始化路径。
`--compile`抽取新生产helper／七个初始化段，以冻结的7d旧段作oracle，
compact／speed各160项受控差分，并核对Data／判别／提取次数。
替身不证明真实V8、getter、GC或吞吐；实际两DLL原suite／容器和完整
非计时序列的结果与未闭合项只见唯一状态，不另开正式性能入口。

wrapper发布资格（93.77）：原callback-address-proof门接入
`v8-wrapper-publication-regression.cjs`，新增18个破坏变异锁住首次
membership、同一个record／arena、原Global/root/newborn顺序和失败
rollback。`--compile`抽取真实生产函数，以固定3e原函数为oracle，
compact/speed各78项受控差分，另核对speed首次／复用及无资格回退。
Global／压力／Ref为替身，不冒充真实GC/Host/并发。原真实speed
suite、两DLL销毁和完整非计时序列保留，计数不代表性能。93.77当时
两条旧源门未闭合，当前源码修复范围见93.90；正式须新单次授权。

共享地址资格（93.75）：`v8-callback-address-proof-regression.cjs`
从原 required-Object 门调用，19 个破坏变异检查首次 membership、
局部私有 mask、原 snapshot 不变、pair 同页值副本、getter 后清位、
完整 pin／journal 发布与 cleanup 控制流、动态 generation/native_destroyed
及未证明入口的原回退。`--compile` 使用固定旧生产 oracle 和实际新
resolver 执行 24 项受控分支差分；原 57×2 载体／47 pin 项不删。
探针 arena 的旧 13 项 trusted-boundary 保留，扩为 23 项，新增真实页
扩容后的局部资格、第一查找／复用计数、owner 拒绝和 generation／
destroyed guard 单测；手动改 guard 不称为并发 ABA。release 擦除两
新增计数。完整 speed suite 与非计时 canonical 序列仍不能代替正式
性能；当时独立native-slot-generation旧解析拒绝及本轮源码修复范围，
均见唯一状态，不继承为全部产物验收。

- 文档与边界：唯一状态文档、Windows V8 开发阶段边界、中文可读性。
- 主线完整性：以正向清单校验唯一 Windows V8 Object Host 实现、活动文档、构建入口和默认测试闭包。
- Runtime：Engine Object Host session/binding/native-free、V8 stable record、single-validation free、长会话与 reload transaction。
- Engine Typed Host：Windows editor、release template、stage provenance 与运行时语义。
- Benchmark 合同：唯一 canonical workload 入口直接校验每个独立进程的正式产物与 provenance；历史样本不改写，也不作为前置资格。

## 常用命令

- `npm test`
- `npm run test:windows-v8-development-stage`
- `npm run test:windows-v8-active-route`
- `npm run verify:godot-cpp-patch`
- `npm run test:engine-typed-host-windows-stage`

当前 Windows 构建与正确性总门禁的事实只以 `../docs/project/windows-v8-runtime-status.md` 为准。正确性通过不代表性能准入、Windows 冻结或完整商业验收完成。

声明零参共享框架（93.70）：原 callback 名字／生成表不变，共用实现
按编译期 supplied-frame 类型隔离。storage 门调用新的零参接线检查，
9 个破坏变异须拒绝；原七类检查迁移到真实 impl，原变异不删。
typed-return 每 session 保留 61／22／37／18 项，另加 9 项零参 Object／
值／Ref identity、额外参数 getter 不执行、receiver 不被副作用销毁及
旧 wrapper 拒绝。空参数包原 primitive trial 先拒绝额外 argc，不能
强迫 getter 观察而改变原错误合同。新 DLL 的完整 speed suite、实际
机器码、完整非计时序列与正式性能分别记录，不继承旧 DLL 成绩。

共享调用准入与当前 SDK 输入（93.68）：原 required-Object 源码门保留 10 个
变异并新增 12 个局部 attempt-mask 变异；原 lease 的 6 个变异保留，新增
8 个初次／rare lease 和 12 个固定 Callable／mode 异常变异，合计 48 个。
`--compile` 保留 compact/speed 各 57 项原载体差分，再抽取生产两个 pin
准入片段，执行 47 项受控差分；替身不代替真实 GC／线程或 native invoke。
原 typed-return 三 session／两 GC／两 reload 的 61／22／37 项保留，每
session 增加 18 个共享 Callable／getter／64 live overflow 用例。
fast-dispatch、typed-return 和公共容器正确性在独立 Windows 诊断目录用
`v8-current-sdk.cjs` 从当前 TS 源转译整九模块 CommonJS／profile 闭包，
记录 source/output SHA；不再复制旧 basketball SDK，不覆盖 demo 或冻结
输出。公共容器 Host 从原完整 canonical 来源门取得，不以旧裸哈希放行。
原异常身份、后 getter 停止、inout 拒绝、后参数 dispose/reuse、连接后
source dispose＋GC、原回收与 ERROR／泄漏门均保留，不用修诊断冒充性能。

## 可选 Windows native 准备内核

- 默认仍为 compact。`node tools/native-runtime-build-toolchain/build-windows-v8.cjs --binding-profile=speed --jobs=1` 构建独立 speed release；追加 `--test-probes` 构建独立探针版。
- `npm run test:v8-native-call-profile` 只检查 profile、生成映射和输出隔离，不启动 Godot 或冻结平台。
- 该门包含 `node tests/v8-required-object-admission-regression.cjs`，锁住私有解析器的两处新局部载体、失败退出、成功覆盖与 compact reset，10 个破坏变异必须拒绝。追加 `--compile` 编译真实载体／resolver 与原 reset 基线，compact/speed 各覆盖 57 项参数数量、partial pin、失败、未用槽及嵌套局部隔离差分；arena/decoder 为受控替身，不代替真实 GC、线程或 native→JS 重入，也不采集性能。
- 原 container-receiver 源码门现调用 `v8-container-input-transaction-regression.cjs`：锁住全部 19 处输入转换的后置 wrapper 核对、default/变参/显式 receiver 接线及 Object set 的当前范围核对，10 个破坏变异必须拒绝。实际 typed-return 原三 session／两 reload／GC 入口增加 22 个输入 getter 交错，含 dispose／同类型复用、default、变参中途失效、initializer 显式 receiver、清空后范围失效、原异常与正常重入。不计时，不代表 Engine 内部 Ref/Callable 释放或第三方 hook 的全部重入证明。
- 同一 source 闭包包含 `v8-container-input-kernel-regression.cjs`：14 个破坏变异锁住 speed 合法最终 slot、compact 原赋值／缺省初始化、scalar range、一次类型分路、独立 String 快照及 owner-thread／clear 接线。追加 `--compile` 用生产两模板与受控 Value/Key 执行 compact/speed 各 18 项构造、失败／嵌套、缺省、碰撞／容量／COW 驱逐差分；不冒充真实 V8 或 Engine。原 typed-return 两 DLL 的三 session 增加 37 个 scalar／范围／STRING 类型／legacy Unicode／后参数驱逐与失败用例，原 61 项输入和 22 项 getter 交错保留。原 probes 字符串 self-test 增加真实 V8 碰撞、LRU、external 大父串负控制及有界 GC，session/reload/teardown 缓存必须归零；不读时钟、不设 API 白名单、不改变 workload 或正式性能门。实际完成范围见唯一状态 93.66，OOM／任意 hook、compact DLL 和净性能未闭合。
- 该源码门同时检查五个公共 fused post-call 调用点只在原资格通过后构造临时 payload，四个破坏变异必须拒绝。`node tests/v8-fused-post-call-host-regression.cjs --compile` 另编译生产 prepare/scope 与真实 ABI，执行 28 项非计时路由/嵌套/异常检查；arena/Host/TLS 为受控替身，不代替真实 GC/并发。`node tests/run-engine-object-host-arena-validation.cjs --binding-profile=speed --common-host` 使用经 canonical 来源门验证的当前共同 Host 执行原 arena 断言，不放宽 ERROR/leak 门，不启动正式 benchmark；默认 editor Host 入口不变。
- `node tests/v8-string-input-regression.cjs` 检查可选 speed 字符串输入接线与 10 项破坏变异，已串入原 `test:v8-call-safety`；新增容量含 terminator、完整写入及 surrogate 合成检查。原生探针保留原 27 项并扩至 33 项，使用独立旧 UTF-8 解码作 oracle，覆盖通用/typed PackedStringArray、Unicode 边界和满容量。原 binding-plan 的独立 27 项保留。实际内容/类型/路径计数纳入原 binding-plan 和 arena 两个非计时入口，不另建性能入口；compact 维持 UTF-8，release 不含计数器。
- `node tests/v8-trusted-call-boundary-regression.cjs` 检查私有 Data 布局与已知 record 分配地址的分路，已由原 validation-phase/method-boundary 入口调用，保留原 9/7 项变异并新增 8 项。binding-plan 记录地址查询与 Node 实际 query，另有原生方法重入 JS 时创建 600 个 Node 的真实页扩容用例；arena 的 generation 人工改写属于 guard 单测，不称为真实并发 ABA。
- `node tests/v8-native-plan-admission-regression.cjs` 检查speed固定元数据冷准入、getter后动态检查和通用入口保留，13项源码破坏变异由原native-slot-kernel门运行；原native-method-entry门另编译实际资格函数，执行40项检查，不调用默认initializer。storage门保留原7项变异与公共容量检查，不再要求固定callback重复调用通用validator。均不计时、不证明并发或性能闭合。
- `node tests/v8-post-call-fast-path-regression.cjs` 检查speed无 Object 参数后处理早分支位于 visited 载体之前，并保留下层 receiver／Node 状态校验和非零 Object 参数去重；4项源码破坏变异必须拒绝。实际计数由speed binding-plan／arena回归核对，不计时。
- `node tests/v8-node-state-projection-regression.cjs` 检查Host查询成功后的speed状态不变早返回、native_destroyed acquire保护、状态变化setter和flags投影保留；5项源码破坏变异必须拒绝，不计时。
- `node tests/v8-container-receiver-once-regression.cjs` 检查speed公共写入口复用本次shape判别、compact保留原路径和原registry/runtime_id/active/type验证；7项源码破坏变异必须拒绝，已接入native-call-profile门。
- `npm run test:v8-container-receiver`／`npm run test:v8-container-receiver-speed` 使用已构建的对应release和probes DLL，在固定共同宿主执行117项公开容器正确性检查；probes另执行原100,000 wrapper容器矩阵及foreign-registry／registry错误优先级检查。须先准备对应两份产物与共同宿主；有1 GiB观察阈值／60秒超时，不计时、不跑benchmark，不以通过代替GC全并发或性能验收。
- 同一命令追加 `--compile` 编译生产query控制流，compact／speed各17项状态路由检查；Host／record／setter是受控替身，只补分支证明，不代替实际DLL的arena、GC或线程验证。
- `npm run test:v8-speed-correctness` 验证已经构建的 speed release/test-probes 的调用、安全、session 和 Object Host arena；不运行 benchmark，不代替默认完整阶段或正式长期会话。
- `node tests/v8-native-container-return-frame-regression.cjs` 校验固定 Array/Dictionary getter 的整类 frame、三个原调用点及八个破坏变异；追加 `--compile` 只编译实际 godot-cpp/ABI 头的类型／布局正向与错误类型反例，不执行 Runtime。真实 alias、只读状态、typed Array、GC/reload 由原 `run-v8-typed-return-carrier-validation.cjs` 两 DLL 入口覆盖；混合 JS getter 不冒充 native→JS 重入，bad receiver 拒绝不冒充 Host 失败写回注入。
- `node tests/run-v8-invocation-lease-native-free-validation.cjs --binding-profile=speed --native-destroy-boundary` 使用当前共同 Host 与 release，追加 `--test-probes` 使用探针版；在同一 JS turn 保留旧父子 wrapper，核对成功显式销毁后的队列、复用、失效和退出清理。不计时，采用原有超时／1 GiB 观察阈值；原不带该参数的 emitting-self-free 夹具若出现 Godot ERROR 必须失败，不能当作干净准入。
- `node tests/v8-node-state-journal-regression.cjs --compile` 包含满容量 pressure 的 13 个破坏变异及实际生产控制流编译；只结算已挂接强根，不提前弱化孤儿、不驱逐 receiver pin。Host／Global 替身不证明实际 GC／并发。原 `run-v8-fast-api-dispatch-diagnostic.cjs --mode=node-state-journal --binding-profile=speed --runtime=test-probes` 保留 65 个挂接子节点并检查 retirement+flush，另加独立 65 个未挂接节点检查原 fallback／单次扫描；release 同语义且擦除三个 pressure 计数。仅非计时，实际完成范围见状态 93.53。
- `node tests/v8-single-validation-free-regression.cjs` 已包含成功返回边界的新 8 个破坏变异；`test:windows-v8-active-route` 只允许 Git 忽略、无跟踪／取消忽略文件、无产品或包脚本引用的本地 artifacts 证据，6 个反例必须拒绝。证据目录不是第二发布／性能入口。
- speed 产物位于 `.generated-checks/native-runtime-speed/windows/`；其定向证据在原证据目录的 speed 子目录，不覆盖 compact／canonical 报告。正式入口支持显式 --binding-profile=speed，但不把定向结果当成正式性能。
- `npm run validate:windows-v8-canonical-admission -- --binding-profile=speed` 检查选定产物、版本资格与隔离用户目录启动；compact 使用同一入口且为默认。版本通过后启动十个不加载 benchmark／GodotTSX DLL 的最小 Godot 进程，验证日志和用户目录写入。退出码 2 表示版本或启动条件拒绝，不是性能测试失败；本命令不创建正式进程或样本。
- `node tests/windows-v8-canonical-profile-admission-regression.cjs` 使用模拟执行器和假 DLL，检查 profile 传递、真实文件暂存、探针／模式／版本拒绝以及旧无标签证据，不执行实际 benchmark。
- `node tests/windows-v8-startup-environment-regression.cjs` 检查双方命令的目录隔离、大小写别名、父环境保持、无效目录及链接写入目标拒绝。
- `node tests/windows-v8-startup-preflight-regression.cjs` 在真实文件 fixture 上替代子进程边界，检查十个目录映射、失败日志留存、失败不重试／不进入采样和准入失败分类；不启动真实 Godot。上述两项及 profile 预检接线回归均在默认 Windows 阶段内。
- 同一 startup-preflight 门还要求启动前准备空全局脚本类缓存；新增六个日志反例检查 stdout／stderr／文件日志的 ERROR、script error 和泄漏均必须在首个进程留证拒绝。实际非计时 admission 沿用该门，退出 0／成功 marker 不可覆盖错误；不因此获得正式采样授权。

## 同库共同宿主（非计时）

- `npm run build:windows-v8-canonical-common-host -- --jobs=1` 构建独立 .v8136shared 宿主；需要已准备的本地 SDK、固定参照源码和 MSVC／SCons。保留原 GodotJS checkout、旧模块 junction、旧宿主与四份 Runtime DLL，不构建冻结平台。
- `npm run validate:windows-v8-canonical-common-host` 只核对隔离宿主的完整来源、实际消费配置、SDK 与四份 Runtime provenance 的一致性和产物字节。
- `node tests/windows-v8-shared-dependency-host-regression.cjs` 检查模块隔离、构建／来源合同；`node tests/windows-v8-shared-host-seals-regression.cjs` 以临时 fixture 检查 SDK 换库／集合偏差、模块污染与 DLL／provenance 篡改拒绝。
- `node tests/windows-v8-shared-dependency-compile-regression.cjs` 使用已准备模块的实际 SCons 编译参数、编译器和 INCLUDE，编译最小正向与负向头文件次序对照。此项需要本地 MSVC 和导出配置，不是可在无 SDK 环境运行的纯静态测试。
- `node tests/run-windows-v8-shared-host-smoke.cjs` 在新宿主执行 GodotJS 基础语义，并启动当前四份 GodotTSX DLL 核验实际 V8 版本；不采集耗时或启动正式 benchmark。
- 上述专项回归需显式执行，未加入默认完整阶段；它们不替代原完整 arena／reload／长期会话。非计时准入通过仍不代表获准采样，正式入口必须另获新的单次明确授权。
