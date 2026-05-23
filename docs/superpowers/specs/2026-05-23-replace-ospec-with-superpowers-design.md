# OSpec 到 Superpowers 流程迁移设计

## 背景

本项目早期使用 OSpec 管理需求、任务、验证记录和归档状态，相关内容分布在 `.ospec/`、`changes/`、`for-ai/`、`SKILL.md`、`SKILL.index.json` 和部分 `docs/project/*` 文档中。当前项目已经引入 Superpowers，并在 `godot-webgl-direct` Puerts Basketball A 阶段验收中使用 `docs/superpowers/specs/` 和 `docs/superpowers/plans/` 承接设计与执行计划。

后续 OSpec 将被弃用并删除。新的工作流必须避免 AI 或人工被旧 OSpec 文档误导回 `changes/active/*`、`ospec verify`、`ospec archive` 等旧流程。

## 目标

1. 将项目流程切换为 Superpowers 唯一主流程。
2. 迁移 OSpec 中仍有价值的历史结论、验收证据和未完成事项。
3. 删除 OSpec 运行结构，避免后续继续使用旧流程。
4. 保持中文文档输出，命令、路径、脚本名保留原始代码标识。
5. 更新项目级 AI 指南，使后续需求默认走 Superpowers brainstorming、writing-plans、executing-plans 或 subagent-driven-development。
6. 明确单人项目分支策略：本次迁移完成后合并到 `main`，后续默认直接在 `main` 上开发，通过清晰提交记录管理演进。

## 非目标

1. 不重写项目业务架构。
2. 不在本次迁移中继续推进抖音、真机证据、Basketball 碰撞精校或全导出接口自动化。
3. 不逐字搬运所有 `changes/archived/*` 历史文档。
4. 不再新增 OSpec change，也不再把 `ospec verify` 作为验收命令。

## 新流程

项目后续使用以下 Superpowers 流程：

1. 需求探索：使用 Superpowers brainstorming，先理解意图、确认边界、提出方案，再写中文设计规格。
2. 设计规格：写入 `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`。
3. 实现计划：设计通过后使用 Superpowers writing-plans，写入 `docs/superpowers/plans/YYYY-MM-DD-<topic>.md`。
4. 执行实现：优先使用 Superpowers subagent-driven-development；任务紧密耦合或无需子代理时使用 executing-plans。
5. 验收完成：使用 verification-before-completion，记录实际运行过的命令、exit code 和关键结构化证据。
6. 分支收尾：使用 finishing-a-development-branch。迁移完成并合并到 `main` 后，后续默认在 `main` 上工作。

## 历史迁移策略

OSpec 历史只保留高价值内容，不保留旧流程结构。

必须迁移的内容：

1. 当前 active change `align-godot-bridge-with-puerts-webgl` 的最终状态。
2. Puerts Basketball A 阶段 Gate 1 到 Gate 4 的验收命令和结果。
3. `godot-webgl-direct` 的关键结论：最终验收必须由 Godot Renderer 直出，不能用小游戏 JS/canvas 重绘或 marker fallback 冒充。
4. Godot Web 小游戏模板的关键经验：微信 WebGL uniform 限制会影响 `SceneShaderGLES3` 和 `CanvasShaderGLES3`，需要模板 shader source profile 裁剪。
5. 未完成事项：Basketball 相机/比例/篮筐碰撞/球 prefab 参数精校，真机证据包，后续平台扩展，全导出接口自动化测试。

不迁移的内容：

1. 旧 OSpec frontmatter、state.json、approval.json、review.md 等流程控制数据。
2. 已归档 change 的逐步执行日志。
3. 与当前项目方向重复、过期或被 Superpowers 文档覆盖的旧流程说明。

## 文件处理策略

迁移实现完成后，目标文件状态如下：

1. 删除 `.ospec/`。
2. 删除 `changes/`。
3. 改写 `SKILL.md` 为中文 Superpowers 项目指南，移除“新增能力必须通过 OSpec change 管理”等旧规则。
4. 处理 `for-ai/`：
   - 如果内容仍有项目价值，改写为 Superpowers/Codex 使用指南。
   - 如果内容只是 OSpec 母版规则，删除或合并进 `SKILL.md`。
5. 更新 `docs/project/*` 中的 OSpec 引用，改为 Superpowers 流程或历史迁移说明。
6. 更新 `godot-js-bridge-demo/README.md` 等面向项目使用者的旧描述，避免继续承诺“后续 OSpec change”。
7. 更新或重建 `SKILL.index.json`，移除 OSpec 标签和旧路径索引。
8. 新增一份 Superpowers 历史快照文档，用来承接 active change 的最终状态和 Gate 证据。

## 验收标准

迁移完成后必须满足：

1. `rg -n "ospec|OSpec|changes/active|changes\\\\active|\\.ospec"` 不再命中仍要求使用 OSpec 的活跃流程文档。
2. 允许历史快照中以“已迁移的旧流程”语境提到 OSpec，但不能包含“必须执行 ospec verify”这类当前指令。
3. `SKILL.md` 明确后续使用 Superpowers，并明确单人项目默认在 `main` 上开发。
4. `.ospec/` 和 `changes/` 已从仓库移除。
5. 现有核心验证继续通过：`npm run check`、`npm test`、`npm run test:godot-basketball`、`npm run test:wechat-basketball-final-acceptance`。
6. 工作树最终保持干净，迁移提交记录清晰。

## 风险与处理

1. 风险：删除 `changes/` 后丢失重要排障证据。处理：先生成 Superpowers 历史快照，再删除旧目录。
2. 风险：旧文档残留 OSpec 指令导致后续 AI 误用。处理：实现计划中加入全文扫描和逐项修正。
3. 风险：`SKILL.index.json` 仍引用旧路径。处理：优先查找现有生成方式；如果没有稳定生成器，则手动更新并用全文扫描验证。
4. 风险：大规模删除影响审阅。处理：拆成多个提交：先迁移历史，再改写流程入口，最后删除旧结构并验证。

## 分支策略

当前迁移继续在 `codex/godot-webgl-direct-puerts-basketball` 分支完成。迁移验收通过后合并回 `main`。合并后，本项目默认直接在 `main` 上开发；只有高风险实验、大规模重构或需要长期隔离的工作才临时创建 `codex/*` 分支。
