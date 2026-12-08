# B 批实测记录

## C12 真实篮球场景

验收使用 `scenes/basketball/basketball_demo.tscn`。场景中的 `BasketballGameManager.ts` 和球上的 `BasketballBall.ts` 加载 `native-js/basketball/godottsx.bundle.json`，该 bundle 由 `sample-game/basketball/` 重新生成。测试给游戏处理松手时调用的 `shootBall(power)` 传入固定力度 `0.66`，由游戏实例化篮球并施加冲量。GDScript 观察器记录场景中两个 Area3D 的 `body_entered`，每球得分从游戏发出的 `basketball-ts-score-recorded` 读取。第四球离手后结束采样。

| 出手 | 进入 PrescoreTrigger | 进入 ScoredTrigger | 本球得分 | 累计 | 连续命中次数 |
| --- | --- | --- | ---: | ---: | ---: |
| 第一球 | 是 | 是 | 1 | 1 | 1 |
| 第二球 | 是 | 是 | 1 | 2 | 2 |
| 第三球 | 是 | 是 | 1 | 3 | 3 |

`JSGameManager.recordPrescore` 把球加入待计分集合。`recordScore` 只有在集合中找到同一球才移除它并执行 `score += 1`。第一球从 0 加到 1，第二球从 1 加到 2，第三球从 2 加到 3。表中连续命中次数由出手与计分事件计算，游戏自身只维护累计比分。开发包在 `--fixed-fps 30` 和 `120` 下均得到表中的序列，三球都先进入预判区，再进入得分区。

旧版对照使用提交 `35190ea1` 的 Windows compact DLL、selection 文件、场景、脚本、SDK 和资源生成器。在临时目录解出该提交的 `sample-game/basketball`、`js-core`、`dist/js-core` 和对应的构建工具，用该提交的 `tools/godot-native-js-resources/build-godot-native-js-resources.cjs --out <临时项目>/native-js/basketball` 生成完整资源。生成步骤会创建 Git 未跟踪的 `node_modules/godottsx/godot.js` 转发模块。临时工程按当前测试的 `prepareProject` 配置同一个观察器，把旧 DLL 放入 Windows 的 debug 和 release 加载目录，再用 Godot 4.6.2 运行 `--headless --fixed-fps 30`。四次出手均执行，前三球各自依次触发两个区域，游戏计分事件数为零。该运行验证了这个提交的行为，未测量更早版本。

Godot 无头场景验收通过，输出 `Godot Puerts Basketball migration headless validation passed.`。Windows 发版验收被导出器阻塞。在提取真实场景及其依赖的工程上执行 `export-windows` 时，导出审计把两个脚本标为 `external_bundle_manifest`，没有将它们纳入 V8 字节码编译，打包器收到零个模块。直接导出完整演示工程可生成 EXE、PCK 和 DLL，其审计也跳过这两个脚本。启动实际发版 EXE 后，Godot 报告 `basketball_demo.tscn:91` 引用的 `res://scripts/ts/BasketballGameManager.ts` 不存在，主场景无法加载。
