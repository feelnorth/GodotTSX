# Squash the Creeps (3D) — GodotTSX TypeScript 移植版

[English](./README.md) | **简体中文**

本项目是对 Godot 官方 **"你的第一个 3D 游戏"（`Squash the Creeps`）** 示例（来源：[`godotengine/godot-demo-projects`](https://github.com/godotengine/godot-demo-projects)，MIT 开源协议）的 **1:1 强类型 TypeScript 完整移植版**。

由于 Godot 官方仓库同时维护了完全同场景、同美术的 **GDScript 版** 与 **C# (.NET) 版**，本示例可直接作为 **GDScript vs C# vs GodotTSX (TypeScript)** 的三语言同场景写法与性能对照标杆。

---

## 目录结构

```text
sample-game/squash-the-creeps-3d/
├── scripts/
│   ├── Main.ts        # 刷怪调度、Compatibility 光影适配、重开循环与可选压测波次
│   ├── Player.ts      # CharacterBody3D 移动跳跃、踩怪反弹碰撞与 @gdsignal("hit")
│   ├── Mob.ts         # 怪物随机朝向/速度、moveAndSlide 与 @gdsignal("squashed")
│   └── ScoreLabel.ts  # 通过 @gdcomp 零开销绑定的 HUD 计分组件
├── Main.tscn / Player.tscn / Mob.tscn / MusicPlayer.tscn
├── art/               # 官方 MIT player.glb / mob.glb 模型与材质；CC BY 3.0 背景音乐
├── fonts/             # Montserrat-Medium.ttf 字体（SIL OFL）
├── project.godot
└── THIRD_PARTY_GODOT_DEMO_LICENSE.md
```

---

## 快速上手（官方原版 Godot 4.6.2+）

在 **GodotTSX 仓库根目录** 下执行：

```bash
# 1. 为示例工程部署 GodotTSX 运行时插件、.d.ts 类型声明与纯净导出预设
npm run godottsx -- init --project sample-game/squash-the-creeps-3d

# 2. 编译 TypeScript 脚本（开发期加 --watch 开启毫秒级增量编译与 HMR）
npm run godottsx -- bundle --project sample-game/squash-the-creeps-3d --sourcemap

# 3. 用官方 Godot 4.6.2+ 打开 sample-game/squash-the-creeps-3d/project.godot 按 F5 即可游玩！
```

### 一键无头真机回归验证

自动在隔离工程中用官方 Godot 4.6.2 headless 启动完整场景，实测 4 个 `@gdclass` 组件挂载、`CharacterBody3D` 移动跳跃、怪物生成、踩怪加分与角色死亡重开流程：

```bash
npm run test:squash-the-creeps-3d
```

---

## 三语言同场景对照：GDScript vs C# (.NET) vs GodotTSX (TypeScript)

| 官方 GDScript (`Player.gd`) | 官方 C# (`Player.cs`) | GodotTSX TypeScript (`scripts/Player.ts`) |
| :--- | :--- | :--- |
| 动态类型（`var mob`），调用 `mob.squash()` 缺少编译期强类型检查 | 强类型（`is Mob mob`），但依赖 `.NET` 版 Godot 与 C# SDK，且 Web/小游戏受限 | **直接跑在官方标准版 Godot 4.6+ 上**，`asScript(collider, Mob)` 强类型直取 + 局部 `Vector3` 0-GC 标量化 + 全端（含 WebGL2 / 13 大小游戏 / 鸿蒙）统一交付 |

```ts
// scripts/Player.ts（GodotTSX 强类型写法）
@gdclass({ name: "Player", base: "CharacterBody3D" })
@gdsignal("hit")
export class Player extends GodotBehaviour<CharacterBody3D> {
  @gdexport({ type: "float", min: 1, max: 50, step: 0.5 }) speed = 14;
  @gdexport({ type: "float", min: 1, max: 60, step: 0.5 }) jumpImpulse = 20;
  @gdexport({ type: "float", min: 1, max: 60, step: 0.5 }) bounceImpulse = 16;

  @gdnode("Pivot") pivot!: Node3D;
  @gdnode("AnimationPlayer") animationPlayer!: AnimationPlayer;

  _physics_process(delta: number): void {
    // ... 输入移动与 moveAndSlide() ...
    const collisionCount = Number(this.owner.getSlideCollisionCount());
    for (let index = 0; index < collisionCount; index += 1) {
      const collision = this.owner.getSlideCollision(index);
      const collider = collision ? (collision.getCollider() as Node | null) : null;
      if (collider && collider.isInGroup("mob") && Vector3.UP.dot(collision.getNormal()) > 0.1) {
        asScript(collider, Mob)?.squash();
        this.owner.velocity = new Vector3(this.owner.velocity.x, this.bounceImpulse, this.owner.velocity.z);
        break;
      }
    }
  }
}
```

### 同场景高密度三语言压测开关
在 `Main.tscn` 的 Inspector 中调整导出属性 `stressMobBurst`（默认 `0`，即 1:1 官方原版节奏；设为 `500` 或 `1000` 可在开局批量刷出同屏高密度 3D 怪物），便于在相同官方场景与模型下横向对比 **GDScript vs C# vs GodotTSX** 帧耗时。

---

## 第三方开源资产署名

本示例中的 3D 模型（`art/player.glb`、`art/mob.glb`）、场景布局与材质源自 Godot 官方示例仓库 [`godotengine/godot-demo-projects`](https://github.com/godotengine/godot-demo-projects)，遵循 **MIT License**，完整许可证见 [`THIRD_PARTY_GODOT_DEMO_LICENSE.md`](./THIRD_PARTY_GODOT_DEMO_LICENSE.md)。

背景音乐 `art/House In a Forest Loop.ogg` 版权归 [HorrorPen](https://opengameart.org/users/horrorpen) 所有（© 2012），采用 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) 许可（来源：<https://opengameart.org/content/loop-house-in-a-forest>），不属于 MIT 许可范围。

`Montserrat-Medium.ttf` 字体遵循 SIL Open Font License（[`fonts/LICENSE.txt`](./fonts/LICENSE.txt)）。
