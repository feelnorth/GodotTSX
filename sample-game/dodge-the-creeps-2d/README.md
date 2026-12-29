# Dodge the Creeps (2D) — GodotTSX Sample

**English** | [简体中文](./README.zh-CN.md)

A self-contained 2D survival sample structured after Godot's **"Your First 2D Game" (`Dodge the Creeps`)** tutorial, written in TypeScript with GodotTSX and zero `.gd` scripts.

All visuals use built-in Godot 2D nodes (`Polygon2D`, `ColorRect`, `StyleBoxFlat`, `CircleShape2D`) so the project requires no external image, font, or audio binaries.

---

## Project Layout

```text
sample-game/dodge-the-creeps-2d/
├── scripts/
│   ├── Main.ts      # Perimeter mob spawning, score/start timers, game-over reset & stress wave helper
│   ├── Player.ts    # Area2D keyboard + touch/mouse movement, viewport clamping & @gdsignal("hit")
│   ├── Mob.ts       # RigidBody2D 3-archetype tint/scale setup & VisibleOnScreenNotifier2D cleanup
│   └── Hud.ts       # CanvasLayer score display, status banner, async wait() & @gdsignal("start_game")
├── Main.tscn / Player.tscn / Mob.tscn / Hud.tscn
└── project.godot
```

---

## Quick Start (Stock Godot 4.6.2+)

Run from the **GodotTSX repository root**:

```bash
# 1. Sync GodotTSX runtime addon and TypeScript declarations into the sample project
npm run godottsx -- init --project sample-game/dodge-the-creeps-2d

# 2. Compile TypeScript scripts (add --watch during development for incremental builds)
npm run godottsx -- bundle --project sample-game/dodge-the-creeps-2d --sourcemap

# 3. Open sample-game/dodge-the-creeps-2d/project.godot in Godot 4.6.2+ and press F5
```

### Controls

- **Start / Retry**: Click `Start` (or press `Space` / `Enter`).
- **Move**: `WASD` / Arrow keys, or press and drag with mouse / touch on the playfield.

### Headless End-to-End Verification

Runs strict TypeScript checking plus an isolated Godot 4.6.2 `--headless` gameplay session covering game start, keyboard movement, score timer ticks, mob spawning, collision hit detection, and game-over recovery:

```bash
npm run test:dodge-the-creeps-2d
```
