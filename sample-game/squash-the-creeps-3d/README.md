# Squash the Creeps (3D) — GodotTSX TypeScript Edition

**English** | [简体中文](./README.zh-CN.md)

A 1:1 TypeScript port of Godot's official **"Your First 3D Game" (`Squash the Creeps`)** demo from [`godotengine/godot-demo-projects`](https://github.com/godotengine/godot-demo-projects) (MIT License), built to showcase idiomatic **GodotTSX** development and enable direct, apples-to-apples **GDScript vs C# (.NET) vs GodotTSX (TypeScript)** code and performance comparisons on identical scenes and 3D assets.

---

## Project Layout

```text
sample-game/squash-the-creeps-3d/
├── scripts/
│   ├── Main.ts           # Spawner, GL Compatibility lighting parity, retry loop & optional stress wave
│   ├── Player.ts         # CharacterBody3D movement, jumping, mob-squash bounce & @gdsignal("hit")
│   ├── Mob.ts            # Enemy heading spread, moveAndSlide & @gdsignal("squashed")
│   ├── ScoreLabel.ts     # Score HUD component bound via @gdcomp
│   └── TouchControls.ts  # Zero-texture Godot StyleBoxFlat virtual joystick + JUMP button (multi-touch + jump buffer)
├── Main.tscn / Player.tscn / Mob.tscn / MusicPlayer.tscn
├── art/               # Official MIT player.glb, mob.glb and materials; CC BY 3.0 BGM loop
├── fonts/             # Montserrat-Medium.ttf (SIL OFL)
├── project.godot
└── THIRD_PARTY_GODOT_DEMO_LICENSE.md
```

---

## Quick Launch — Official Stock Godot 4.6.2+

From the **GodotTSX repository root**:

```bash
# 1. Initialize GodotTSX runtime addon, .d.ts types & clean export presets into the sample
npm run godottsx -- init --project sample-game/squash-the-creeps-3d

# 2. Bundle TypeScript (add --sourcemap --watch for live HMR while editing)
npm run godottsx -- bundle --project sample-game/squash-the-creeps-3d --sourcemap

# 3. Open sample-game/squash-the-creeps-3d/project.godot in Godot 4.6.2+ and press F5!
```

### Automated Headless End-to-End Verification

Run the official Godot 4.6.2 headless gameplay verification (mounts all 5 `@gdclass` scripts, tests `CharacterBody3D` movement, mob spawning, mob squash scoring, and player death retry flow):

```bash
npm run test:squash-the-creeps-3d
```

---

## Verified Cross-Platform Matrix & Export Commands

This sample has been live-verified with **0 runtime errors** across 5 platforms from the exact same TypeScript codebase:

| Platform | Backend | Controls | Export Command |
| :--- | :--- | :--- | :--- |
| **Windows (x64)** | Godot 4.6.2 + V8 `13.6` | `WASD` / Arrow + `Space` | `npm run godottsx -- export-windows --project sample-game/squash-the-creeps-3d` |
| **WebGL2 Browser (H5)** | Browser JS + Wasm | `WASD` / Arrow + `Space` + Virtual Joystick / `JUMP` | `npm run godottsx -- export-web-h5 --project sample-game/squash-the-creeps-3d --channel standard` |
| **Android (ARM64 APK)** | Godot 4.6.2 + V8 `13.6` | On-screen Virtual Joystick + `JUMP` | `npm run godottsx -- export-android --project sample-game/squash-the-creeps-3d --archs arm64` |
| **WeChat MiniGame** | WeChat Wasm Subpackage | `WASD`/`Space` + Virtual Joystick / `JUMP` | `npm run godottsx -- export-minigame --project sample-game/squash-the-creeps-3d --platform wechat --orientation landscape` |
| **Douyin MiniGame** | Douyin Wasm Subpackage | Virtual Joystick / `JUMP` (PC keyboard via `tt.onKeyDown`) | `npm run godottsx -- export-minigame --project sample-game/squash-the-creeps-3d --platform douyin --orientation landscape` |

> **Tip for Mini-Game CDN Remote Loading**: Pass `--remote-url https://cdn.example.com/squash3d` to `export-minigame` to offload `/godot/` (engine Wasm), `/godot-pack/` (`.pck` game assets), and script bundles to CDN while keeping only the lightweight bootstrap main package (~350–530 KB) inside the mini-game upload.
>
> **Note on Douyin DevTools Mobile Simulator**: Douyin DevTools's phone simulator (e.g., iPhone 15 Pro) does not forward PC physical keyboard events into the mini-game sandbox by design; use the built-in on-screen virtual joystick and orange `JUMP` button (or real-device preview QR code) to playtest.

---

## Side-by-Side: GDScript vs C# (.NET) vs GodotTSX (TypeScript)

Compare the core mob-squash collision loop inside `Player`:

| Official GDScript (`Player.gd`) | Official C# (`Player.cs`) | GodotTSX TypeScript (`scripts/Player.ts`) |
| :--- | :--- | :--- |
| Dynamic typing (`var mob = ...`), string groups, no IDE check on `mob.squash()` | Strong typing (`is Mob mob`), requires Godot `.NET` build + `dotnet` SDK | **Strong typing (`asScript(collider, Mob)`) on stock Godot Standard Edition** + zero-GC local `Vector3` scalarization |

```ts
// scripts/Player.ts (GodotTSX)
@gdclass({ name: "Player", base: "CharacterBody3D" })
@gdsignal("hit")
export class Player extends GodotBehaviour<CharacterBody3D> {
  @gdexport({ type: "float", min: 1, max: 50, step: 0.5 }) speed = 14;
  @gdexport({ type: "float", min: 1, max: 60, step: 0.5 }) jumpImpulse = 20;
  @gdexport({ type: "float", min: 1, max: 60, step: 0.5 }) bounceImpulse = 16;

  @gdnode("Pivot") pivot!: Node3D;
  @gdnode("AnimationPlayer") animationPlayer!: AnimationPlayer;

  _physics_process(delta: number): void {
    // ... movement & moveAndSlide() ...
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

### Reproducible 3-Way Stress Mode
In `Main.tscn`, adjust the exported `stressMobBurst` property in the Inspector (default `0` for official 1:1 gameplay; e.g., `500` or `1000`) to spawn an identical dense wave of 3D `Mob` bodies for apples-to-apples frame-time comparisons against Godot's official GDScript and C# builds.

---

## Third-Party Asset Attribution

The 3D models (`art/player.glb`, `art/mob.glb`), scene layouts and materials originate from the official Godot Demo Projects repository ([`godotengine/godot-demo-projects`](https://github.com/godotengine/godot-demo-projects)) under the **MIT License**. See [`THIRD_PARTY_GODOT_DEMO_LICENSE.md`](./THIRD_PARTY_GODOT_DEMO_LICENSE.md).

The music `art/House In a Forest Loop.ogg` is Copyright © 2012 [HorrorPen](https://opengameart.org/users/horrorpen), licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) (source: <https://opengameart.org/content/loop-house-in-a-forest>). It is not covered by the MIT License. The `Montserrat-Medium.ttf` font is licensed under the SIL Open Font License ([`fonts/LICENSE.txt`](./fonts/LICENSE.txt)).
