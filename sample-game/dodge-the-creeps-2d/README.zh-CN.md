# Dodge the Creeps (2D) — GodotTSX 示例工程

[English](./README.md) | **简体中文**

参考 Godot 官方 **"你的第一个 2D 游戏"（`Dodge the Creeps`）** 结构编写的 2D 躲避玩法示例，全部逻辑采用 TypeScript（GodotTSX）实现，不含 `.gd` 脚本。

画面与碰撞均使用 Godot 内置节点（`Polygon2D`、`ColorRect`、`StyleBoxFlat`、`CircleShape2D`）构建，不依赖外部图片、字体或音频文件，便于直接打开对照 2D 组件写法。

---

## 目录结构

```text
sample-game/dodge-the-creeps-2d/
├── scripts/
│   ├── Main.ts      # 边界刷怪调度、计分/开局计时器、结束重置与批量刷怪测试辅助方法
│   ├── Player.ts    # Area2D 键盘 + 鼠标/触屏拖拽移动、视口边界限制与 @gdsignal("hit")
│   ├── Mob.ts       # RigidBody2D 三种怪物外观配置与离屏自动销毁（VisibleOnScreenNotifier2D）
│   └── Hud.ts       # CanvasLayer 分数、提示文本、异步 wait() 与 @gdsignal("start_game")
├── Main.tscn / Player.tscn / Mob.tscn / Hud.tscn
└── project.godot
```

---

## 快速运行（官方 Godot 4.6.2+）

在 **GodotTSX 仓库根目录** 下执行：

```bash
# 1. 初始化示例工程的 GodotTSX 运行时插件与 TypeScript 类型声明
npm run godottsx -- init --project sample-game/dodge-the-creeps-2d

# 2. 编译 TypeScript 脚本（开发期可追加 --watch 开启增量编译）
npm run godottsx -- bundle --project sample-game/dodge-the-creeps-2d --sourcemap

# 3. 使用官方 Godot 4.6.2+ 打开 sample-game/dodge-the-creeps-2d/project.godot 按 F5 运行
```

### 操作方式

- **开始 / 重开**：点击画面下方 `Start` 按钮，或按 `空格` / `回车`。
- **移动角色**：`WASD` / 方向键，或在画面内按住鼠标 / 手指拖动。

### 无头端到端回归测试

自动执行严格 TypeScript 类型检查，并在本地安装 Godot 4.6.2 与运行时后启动无头场景，验证点击开局、角色移动、计分计时、四周刷怪、碰撞受伤与失败重开完整闭环：

```bash
npm run test:dodge-the-creeps-2d
```
