# Godot Renderer-first Puerts Basketball Design

## Context

JsBradge is migrating a Unity Puerts mini-game solution to Godot, with the near-term goal of building Godot projects for WeChat mini-games and the later goal of supporting other major domestic mini-game platforms.

The project already has a working Puerts-style `papi.*` bridge path:

- TypeScript business logic runs in the host mini-game JavaScript VM.
- `js-core/` provides the Puerts-style runtime, object mapper, class registry, variant codec, and generated Godot API wrappers.
- `godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd` dispatches `papi.*` operations into Godot objects, resources, scenes, singletons, and signals.
- `tools/package-wechat-minigame/package-wechat-minigame.cjs` can package Godot Web exports into a WeChat mini-game project.
- `sample-game/puerts-basketball/` ports the Puerts `2_Basketball` TypeScript entry structure to Godot.
- Basketball-specific Godot headless and WeChat DevTools smoke gates already pass.

The remaining blocker for final Puerts Basketball acceptance is not the TypeScript bridge. It is renderer correctness. The current `headless-canvas-validation` strategy proves bridge semantics and draws WeChat canvas markers, but that is not equivalent to running a Godot game. The final acceptance path must render the real Godot scene to the mini-game canvas.

## Puerts Reference Finding

The newly added `puerts/puerts_unity_webgl_demo` reference confirms that Puerts Basketball uses Unity WebGL renderer output, not a custom JavaScript re-render of the game:

- `minigame.md` instructs the build to use WeChat's Unity WebGL transform, then add `puerts-runtime.js`.
- `build-minigame/2_Basketball/minigame/game.js` imports `webgl.wasm.framework.unityweb`, `unity-sdk`, and `puerts-runtime`, then creates a `UnityManager` through `requirePlugin("UnityPlugin")`.
- `build-minigame/2_Basketball/minigame/game.json` declares `UnityPlugin`, `wasmcode`, and `data-package` subpackages.
- Puerts WebGL itself keeps JavaScript logic in the host JS VM and bridges Unity APIs through `puerts.jslib` / `PuertsWebGL`, while Unity remains responsible for rendering, physics, resources, and scene output.

The Godot migration should mirror this structure:

```text
WeChat mini-game JS VM
  -> JsBradge Puerts-style runtime / TypeScript business logic
  -> Godot Web adapter + WASM transport
  -> Godot WASM + Godot Renderer
  -> Mini-game canvas displays the real Godot 3D Basketball scene
```

## Goals

1. Make `godot-webgl-direct` the A-stage mainline renderer strategy.
2. Treat Godot Renderer direct output as the only final Puerts Basketball acceptance route.
3. Preserve the existing `papi.*` ABI and Basketball TypeScript port.
4. Split renderer strategy, Godot Web mini-game template, JavaScript resource build, package generation, and runtime diagnostics into clearer modules, following Puerts' separation of responsibilities.
5. Complete WeChat Basketball acceptance first, then use the validated shape to design Douyin and other mini-game platform support.

## Non-goals

- Do not accept JavaScript canvas re-rendering as the final Basketball solution.
- Do not replace Godot's renderer, physics, scene, or resource ownership with a mini-game-side custom renderer.
- Do not treat `headless-canvas-validation` marker output as commercial renderer completion.
- Do not begin broad multi-platform packaging before the WeChat Godot Renderer direct path has passed final Basketball acceptance.

## Renderer Strategy Semantics

`headless-canvas-validation`

- Purpose: bridge smoke and diagnostic validation.
- Godot runs headless for `papi.*` semantics.
- WeChat canvas marker output is allowed only to prove mini-game canvas access.
- This strategy cannot satisfy final Puerts Basketball acceptance.

`godot-webgl-direct`

- Purpose: final A-stage mainline.
- Godot Web/WASM owns rendering and draws the real Basketball scene to the mini-game canvas.
- The runtime must not pass `--headless`.
- DevTools and device validation must reject marker fallback as a substitute success signal.

`custom-renderer`

- Purpose: research or emergency diagnostics only.
- It does not count as final acceptance because it bypasses Godot renderer ownership.
- It can remain in manifests as an experimental strategy, but implementation priority belongs to `godot-webgl-direct`.

## Architecture

The implementation should retain the existing bridge layers:

```text
sample-game/puerts-basketball
  -> generated Puerts-style mini-game resources
  -> wechat-host Puerts-compatible public boundary
  -> WeChat Godot adapter
  -> WeChat/Godot WASM transport
  -> Godot BridgeRuntime papi.* dispatcher
  -> Godot Basketball scene and renderer
```

The key change is that renderer work becomes a first-class subsystem instead of being embedded inside the package generator.

### Module Boundaries

`tools/wechat-render-strategies/`

- Owns `WECHAT_MINIGAME_RENDER_STRATEGY` parsing.
- Emits the `godot.renderStrategy` manifest block.
- Defines per-strategy expected runtime logs.
- Provides direct-renderer diagnostic helpers.
- Keeps WeChat-specific strategy logic out of `package-wechat-minigame.cjs`.

`tools/godot-web-minigame-template/`

- Owns Godot 4.6.2 Web export template customization for mini-games.
- Stores renderer patches under `patches/`.
- Builds or validates a mini-game-ready Web template.
- Records Godot version, patch hash, disabled renderer features, Wasm compatibility, and audio worklet handling.

`tools/build-minigame-js-resources/`

- Continues to own business TypeScript to `puerts_minigame_js_resources` compilation.
- Should stay close to the Puerts `webgl-jsbuild` split: resource collection/building is separate from package generation.

`tools/package-wechat-minigame/`

- Owns WeChat package structure only.
- Calls renderer strategy and JavaScript resource modules.
- Writes package manifest and generated `game.js`.
- Should not become the owner of renderer patching, diagnostics, or resource build internals.

`tests/run-wechat-devtools-runtime-log.cjs`

- Owns DevTools runtime evidence gathering.
- In direct mode it must capture renderer capabilities, shader failures, Godot renderer status, and screenshot/pixel evidence.

`godot-js-bridge-demo/scenes/basketball/` and `godot-js-bridge-demo/scripts/basketball/`

- Own the real Godot 3D Basketball scene, physics, triggers, camera, materials, and prefab behavior.
- Headless tests verify engine semantics.
- Direct renderer tests verify visual output.

## Renderer Investigation Path

The current direct probe blocks on:

```text
Fragment shader active uniforms exceed GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)
```

The next implementation phase should turn this into a stable renderer capability report before changing engine code. The report should capture:

- WebGL version and context type.
- `MAX_FRAGMENT_UNIFORM_VECTORS`.
- `MAX_VERTEX_UNIFORM_VECTORS`.
- Texture unit limits.
- Precision formats.
- Canvas source and dimensions.
- Godot renderer method and engine arguments.
- Failing shader names, including `CanvasShaderGLES3` and `SceneShaderGLES3`.
- Whether the failure occurs during shader compile, link, or first draw.

After the report is stable, fix work should proceed in this order:

1. Disable Basketball-unneeded renderer features in project/template configuration: shadows, fog, reflection, post-processing, particles, skeletal features, and complex material branches.
2. Reduce Basketball materials to a conservative mobile/simple profile while preserving real Godot meshes and renderer ownership.
3. If configuration is insufficient, patch Godot's Web/Compatibility shader generation for a mini-game export profile.
4. Build a dedicated `web_minigame` export template and rerun direct DevTools gates.
5. Re-enable visual features only after the direct path renders reliably.

## Basketball Scene Acceptance Shape

The Basketball scene should remain a real Godot 3D scene:

- Puerts source FBX court and stand assets remain the main visual assets.
- Ball remains a Godot `RigidBody3D` with mesh and collision.
- Score triggers remain Godot `Area3D` / signal behavior.
- Camera, scale, hoop collision, ball radius, spawn point, and velocity are calibrated against Puerts `projects/2_Basketball`.
- Materials start simple and renderer-safe, then move closer to source visuals after direct rendering is stable.

The TypeScript gameplay flow remains:

```text
entry.ts
  -> createGodotJsBehaviourHost
  -> JSGameManager / JSBallBehaviour
  -> papi.object.call / set / signal events
  -> Godot BasketballGameManager
```

## Error Handling And Diagnostics

Direct renderer failures must stay visible. The runtime must not suppress console errors, abort rejections, shader failures, or Godot print errors.

Renderer reports should classify failures with stable codes, including:

- `webgl_fragment_uniform_vectors_exceeded`
- `webgl_context_unavailable`
- `godot_renderer_shader_compile_failed`
- `godot_renderer_shader_link_failed`
- `godot_renderer_canvas_blank`
- `godot_renderer_started_without_scene_visual`

Every failed DevTools run should preserve:

- JSON runtime report under `.generated-checks/`.
- Console screenshot.
- Relevant DevTools/runtime logs.
- Package manifest snapshot.
- Renderer capability snapshot.

## Test Gates

### Gate 1: Bridge Semantics Do Not Regress

Commands:

```powershell
npm run check
npm test
npm run test:puerts-basketball-port
npm run test:godot-basketball
```

Acceptance:

- Existing `papi.*` bridge remains the only commercial path.
- Basketball TypeScript port continues to drive `spawn_ball`, `shoot_ball`, `get_game_state`, and signal events.
- Godot headless validates object returns, signal arguments, and physics state.

### Gate 2: Godot Web Mini-game Template Is Valid

Commands:

```powershell
npm run test:godot-web-export
npm run diagnose:wechat-wasm
node tools/godot-web-minigame-template/validate-template.cjs
```

Acceptance:

- Export template is tied to Godot 4.6.2 or an explicitly recorded version.
- Template report includes patch hash and renderer feature flags.
- No rejected Wasm EH section is present.
- Godot audio worklet abort path remains disabled for mini-games.
- Direct renderer mode does not pass `--headless`.

### Gate 3: WeChat DevTools Direct Renderer Diagnostic

Command:

```powershell
$env:WECHAT_MINIGAME_RENDER_STRATEGY="godot-webgl-direct"
npm run test:wechat-basketball-runtime-log
```

Diagnostic failure is acceptable during development only if it produces actionable structured output:

```json
{
  "renderStrategy": "godot-webgl-direct",
  "webglVersion": "webgl1",
  "maxFragmentUniformVectors": 261,
  "shaderFailures": [],
  "godotRenderBlocked": true,
  "blockedReason": "webgl_fragment_uniform_vectors_exceeded"
}
```

Passing acceptance:

- `godot-started` is reported.
- `godot-render-blocked` is absent.
- Godot renderer canvas pixels change over time.
- Marker fallback logs are not accepted as success.

### Gate 4: Puerts Basketball Final Acceptance

Command:

```powershell
$env:WECHAT_MINIGAME_RENDER_STRATEGY="godot-webgl-direct"
$env:JSBRADGE_WECHAT_PROFILE="basketball"
npm run test:wechat-basketball-runtime-log
```

Acceptance:

- `profile.name` is `basketball`.
- `renderStrategy.mode` is `godot-webgl-direct`.
- DevTools has no fatal runtime error, abort rejection, or shader blocker.
- Screenshot/pixel gate detects real Godot Basketball scene elements: court, stand/hoop, ball, and shot state.
- Runtime logs prove TypeScript business logic triggered `spawn_ball`, `shoot_ball`, and score-chain events.
- At least one real device run preserves package, screenshot, logs, device model, WeChat version, and base library version.

## B-stage Platform Expansion

Douyin and other mini-game platforms start only after Gate 4 passes for WeChat.

B-stage should reuse the boundaries established in A-stage:

- Platform package profile.
- Platform adapter.
- Platform resource publishing rules.
- Platform renderer capability diagnostics.
- Shared Godot Web mini-game template pipeline where possible.
- Per-platform final device gate.

This keeps platform abstraction from spreading an unresolved renderer problem across multiple targets.

## Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Godot Compatibility renderer cannot be reduced enough for WeChat WebGL limits | Direct renderer remains blocked | Patch Godot Web shader generation for a `web_minigame` profile and keep diagnostics precise |
| WeChat's UnityPlugin has private advantages unavailable to regular mini-games | Godot direct path may need deeper template/runtime work | Measure raw WebGL caps first, then isolate differences between plugin and regular canvas behavior |
| Renderer patch makes Godot visuals too limited | Basketball looks unlike Puerts source | First pass accepts conservative materials, then re-enable visual features incrementally |
| Package generator keeps accumulating responsibilities | Multi-platform expansion becomes brittle | Split renderer strategy, template, resource build, and package writing modules before B-stage |
| Device behavior differs from DevTools | DevTools pass is misleading | Require at least one device evidence bundle for final A-stage acceptance |

## Open Decisions Resolved

- Final A-stage renderer route: `godot-webgl-direct`.
- Final acceptance definition: real Godot Renderer output, not mini-game canvas re-rendering.
- `custom-renderer`: non-final diagnostic/research path.
- Priority order: WeChat Puerts Basketball first, multi-platform package abstraction second.
