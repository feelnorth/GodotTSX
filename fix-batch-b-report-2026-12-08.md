# B 批实测记录

## C12 篮球计分

使用演示场景中的两个 Area3D、原碰撞形状和原出手参数。球先进入 PrescoreTrigger 再进入 ScoredTrigger 才计分。空心的判定是球进入 ScoredTrigger 时，在触发器本地坐标中的 x 偏移绝对值小于 0.18。

| 出手 | 旧 x 偏移 | 旧空心 | 旧本球得分 | 新 x 偏移 | 新空心 | 新本球得分 | 命中后连击 |
| --- | ---: | --- | ---: | ---: | --- | ---: | ---: |
| 1 | 0.192176 | 否 | 4 | 0.119263 | 是 | 5 | 1 |
| 2 | 0.172215 | 是 | 7 | 0.099889 | 是 | 7 | 2 |
| 3 | 0.188501 | 否 | 13 | 0.116634 | 是 | 14 | 3 |

三球在两次运行中均命中。第一、三球的偏移跨过 0.18，各多得 1 分，最终从 24 分变为 26 分。开发包和 Windows 发版包分别用 30、120 FPS 运行，四次均得到 `0/0/1, 5/1/1, 5/1/2, 12/2/2, 12/2/3, 26/3/3, 26/3/4`。三列依次是累计得分、连击数和出手数。第四次出手用于确认前三球已结算。

### 复现

在仓库根目录运行 `node tests/basketball-area-scoring-regression.cjs --compare-baseline`。测试从提交 `70b5b889` 读取旧版 `godot-js-bridge-demo/scripts/ts/test_script.ts`，只在临时工程中把就绪和帧方法改为 Godot 原名，并在 `evaluateBallHoopPassage()` 确认得分时打印 `shotCount` 和 `dxSc`。新版本在 ScoredTrigger 的 `body_entered` 回调内、计算加分前打印 `shotCount` 和 `Math.abs(area.toLocal(body.globalPosition).x)`。两次均使用 compact 开发包和固定 60 FPS，从同一个 `scoreChanged` 信号读取记分牌，取连续累计得分的差得到本球得分。

运行 `node tests/basketball-area-scoring-regression.cjs` 可复测两种帧率及两种构建。此用例接入 `test:full-stack-performance-optimizations`。演示场景另由 `node tests/run-godot-basketball-validation.cjs` 执行 Godot 无头验收。

无头场景实测输出 `Godot Puerts Basketball migration headless validation passed.`。场景 `basketball_demo.tscn` 挂载的 `BasketballGameManager.ts` 通过 manifest 加载 `res://native-js/basketball/godottsx.bundle.json`。因此保留该目录，用更新后的示例和 SDK 重新生成了资源，生成器的 `--check` 校验通过。
