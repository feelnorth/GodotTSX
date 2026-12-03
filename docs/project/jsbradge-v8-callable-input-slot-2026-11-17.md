# 固定签名的原生 Callable 输入槽

## 当前调用链与成本边界

**实测（源码核对）。** 场景周转提前创建 `CallableVariant`。JsBradge 的固定签名先读取 `mode` 和必要的 `value`，验证 wrapper 所属的 Runtime 和当前载荷，再将一个拥有引用的 `Callable` 放入 `JsBradgeNativeValue`。全部参数捕获及重入后复核完成后，codec 识别这个已经是 `Callable` 的 alternative，将其移动到最终 `ptrcall` 槽。GodotJS 在普通方法分发中把预建 Callable 转为 Variant，交给引擎模块内的 MethodBind。当前 JsBradge 已经消除了先复制原始 Variant 再解包的往返。

**实测。** cfc14540 和 GodotJS 的两组交叉诊断在共同原生 `Object::connect` 函数外分别得到 90 对 11、53 对 13 个主线程样本。JsBradge `getParent` 路径下可定位的调用租约仅覆盖 15/1968、14/1452 个主线程样本。连接函数外还包含 V8 回调进入、名称解析、属性读取、必要的引用取得、生命周期准入和清理。样本范围大于本改造触及的步骤。

## 拟删除的工作与适用边界

**由源码推导。** 已通过原 envelope 读取和 wrapper 校验且恰为 `Variant::CALLABLE` 的参数，在原取得引用的位置构造到最终的 `V8NativeActualStorage<Callable>`。从这个成功分支移除 `JsBradgeNativeValue` 的构造、赋值、Callable alternative 管理、codec 二次准备和向最终槽的移动。严格按生成签名的参数 kind 启用，当前表中有 23 个包含 Callable 实参的生成入口，复用 13 个签名。默认参数、超出签名的实参、普通对象、Function 和错误类型继续按原分支判定。仍在原参数位置读取 `mode` 和必要的 `value`，随后才检查经过 getter 后的 wrapper。保留后续 getter、原异常对象和覆盖 inout 拒绝的原 flags 验证。

**由源码推导。** 一份同址的独立拥有值可以满足原快照和最终槽的生命周期。它必须和原来一样在两种阶段释放。捕获到准备之前，参数帧拥有最终槽内的值，按参数帧逆序退出。原 `prepare` 到达此参数时，移交释放责任给最终槽并公布该槽地址。此后最终槽在原位置退出。不能简单提前改由 tuple 析构，早期失败会改变最后一份 `CallableCustom` 引用的释放阶段。使用只在有 Callable 形参的帧元素上存在的栈内指针实现该交接。该指针只指向同次 callback 的槽，槽在帧外层构造，失败清理先撤掉槽的 constructed 状态再释放。准备阶段的逐参数短路决定哪些槽已交接。类型检查、默认槽、租约和原 `ptrcall` 调用保持原证明。

**由源码推导。** 捕获发生在 isolate owner thread。后续 getter 可以销毁原 wrapper 和复用原 record，所以必须在原捕获点取得拥有引用的 `Callable`。指针不指向 wrapper record、Variant view 或资源地址，后续 getter 及异步通知都不能使本地副本发生 ABA。方法/receiver 的重入复核、native 返回后检查、owner thread 回收和会话关闭继续调用原实现。

## 五维成本和验证

- **性能。** 每次已拥有的 native Callable 输入减少兼容值生命周期和一次移动。新增一次栈内释放责任交接。以两份诊断中整个连接函数外区间为粗略覆盖界，该区间占主线程样本 `90/1968` 和 `53/1452`，约 `4.57%` 和 `3.65%`。实际可删工作只是区间的一部分。Amdahl 理想上限为 `1/(1-f)`，净模型为 `1/(1-f*r+h)`，其中 `f` 是实际可移除部分的时间占比，`r` 是删除比例，`h` 是交接和布局增量。实际 `f`、`h` 及正式耗时待验证。按上一批正式 GodotJS 绝对耗时固定的预算计算，场景点值需减少约 `142.66 µs/周期` 才能达到 `1.05`。
- **包体。** 同一生成表、现有 slot 类型和公开 ABI。只给具有 Callable 实参的帧增加栈内指针，每个存活输入至多一份。核对整个 DLL、实际 COFF 分支、入口栈和未涉及签名的机器码。
- **平台。** 实施和验证限 Windows V8 speed 公开 GDExtension。Windows compact 继续使用原生成路由。Android V8 理论上可以复用参数语义，实际编译、owner thread 与 native API 未验。微信和抖音的 WASM 路径各自没有这个 V8 参数帧，无法继承验证或收益。三个冻结平台没有执行动作。
- **正确性。** 先编译隔离所有权模型，正反控制覆盖同址持有、全部 getter 后失败、准备部分成功后失败和成功退出。再用原 `fixedCallableInputs`、调用安全与 Session、native death、容器及完整 25 场景各 40 轮验证真实两库，核对旧业务结果、连接/触发和释放计数。
- **维护。** 复用原参数 envelope、签名解码、slot 生命周期和持有证明。无单 API 名单、缓存、引擎补丁或 SDK 分叉。任何形状分路用签名在编译期选择，额外的 cleanup 不应扩散到其它签名。

即使 GodotJS 采用等价的原生参数槽，JsBradge 的产品价值仍在官方 Godot 上部署的公开 GDExtension、类型绑定、可选包体模式、诊断和热重载语义。正式性能按原合同另行单次授权。

## 候选产物与验证

**实测。** release `28b8f8b8427ed2d30cff98afbc71eca089d02ea48d0b2aea44ae0f4db6fc8c7e`，test-probes `9a91c2a14a5caa6003bb7af521054fe333a4325c84a77a4de38939ae234b4030`。两者源码指纹均为 `892469f0fee4414e700a9ba7b5bf7bba0956b960a18cee7f5e9307b7f1851f81`。对照旧 DLL 和新 DLL 的 COFF 重定位与链接字节，两个新库的原生 Callable 成功分支均把 `Variant::operator Callable` 的结果直接构造到最终槽。准备分支清除帧的释放指针并写入该槽地址。兼容分支仍有原 codec 和移动。`getParent` 固定签名的 COFF 正文字节一致。release DLL 增 10,752 字节，探针增 10,240 字节。`connect` 主体栈预留分别增加 128 与 160 字节。 [release 机器码](../../.generated-checks/v8-callable-input-slot-20261117/speed-linked-slots-qualified.json) [探针机器码](../../.generated-checks/v8-callable-input-slot-20261117/probes-linked-slots-qualified.json)

**实测。** 编译模型的 12 组所有权差分一致，提前交接、遗漏帧清理和遗漏最终交接均被检出。两版各在原版 Godot 4.6.2 验证 3 代会话的原 18 项 Callable 用例。原 14 条检查中 11 条正常退出。3 条历史源码哈希门仍报错，保留原退出码。两条 binding-plan 的 Godot 业务报告和旧 cfc14540 原始报告逐字段一致。 [正确性证据](../../.generated-checks/v8-callable-input-slot-20261117/correctness-x7SAAa/report.json) [历史门核对](../../.generated-checks/v8-callable-input-slot-20261117/correctness-x7SAAa/historical-gates-audit.json)

**实测。** 两库在共同 b6c6 Host 和显式 weak 下，各完成 25 场景 × 40 轮非计时验证。每库 1,000 项业务结果与旧版一致。探针的 40 个 `scene_churn` 窗口均销毁 20,480 个节点，identity 与日志计数和旧版一致。两版会话关闭后对象、identity、待处理队列与 Host 绑定均归零。12 份内容相同的验证 DLL 共用封存副本，原报告和现用构建输出保持独立。正式输入只读准入通过，同一 Host 和 V8 13.6.233.17。 [全量验证证据](../../.generated-checks/v8-callable-input-slot-20261117/full-acceptance.json) [正式输入核对](../../.generated-checks/v8-callable-input-slot-20261117/formal-input-preflight.json)

**未验证。** 端到端净耗时、场景周转预算和商业验收。新 release 等待单次正式测量授权。
