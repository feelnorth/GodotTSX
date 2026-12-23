# Quickstart — Hello World

**English** | [简体中文](../zhcn/02_quickstart.md)

Once [Installation & Project Initialization](./01_install.md) is complete, you can run your first TypeScript component inside a Godot scene in three steps. The standalone toolchain is run from the project root. In a full source checkout, **replace the entire command prefix `node $cli`** with `npm run godottsx --` (for example `npm run godottsx -- bundle --project "$project" --sourcemap`). Do not replace only `$cli`, or you will produce an invalid `node npm ...` command.

```powershell
$project = "D:\Projects\Godot TSX Demo"
Set-Location -LiteralPath $project
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"
```

---

## Step 1: Create a TypeScript component script

If the project had no `.ts` files when you ran `install-runtime --with-starter` in Chapter 01, the CLI already created a starter script at `scripts/HelloGodotTSX.ts` (if any `.ts` file already existed, `--with-starter` skipped generating it). Below, we create a 3D spinner component `HelloSpinner` with directly observable transform changes.

Create the script in the Godot Editor or generate it with the standalone CLI:

### Option A: Create from the Godot Editor

1. Right-click the `scripts` folder in the **FileSystem** dock and choose **New -> Script**.
2. Select **`GodotTSX`** under **Language**, set **Path** to `res://scripts/HelloSpinner.ts`, and click **Create**.

### Option B: Generate via CLI

Without `--dir`, `new-script` writes to **`scripts/ts/<ClassName>.ts`** (`res://scripts/ts/<ClassName>.ts`). Pass `--dir scripts` explicitly to place the script at **`scripts/HelloSpinner.ts`** (`res://scripts/HelloSpinner.ts`):

```powershell
node $cli new-script --project "$project" --name HelloSpinner --base Node3D --dir scripts
```

Open `scripts/HelloSpinner.ts` and write the following component (compatible with both default `compact` and `speed` profiles):

```ts
import { GodotBehaviour, Node3D, Vector3, gdclass, gdexport } from "godottsx/godot";

@gdclass({ name: "HelloSpinner", base: "Node3D" })
export class HelloSpinner extends GodotBehaviour<Node3D> {
  // Expose properties to the Godot Inspector with range slider hints
  @gdexport({ type: "float", min: 0, max: 10, step: 0.1 })
  rotateSpeed = 1.5;

  @gdexport("string")
  greeting = "Hello from GodotTSX TypeScript!";

  // Called once when the node enters the scene tree
  _ready(): void {
    this.owner.position = new Vector3(0, 1, 0);
    console.log(this.greeting);
  }

  // Called every rendered frame
  _process(delta: number): void {
    this.owner.rotateY(this.rotateSpeed * delta);
  }
}
```

### Strong TypeScript IntelliSense (VS Code / TypeScript)

The `tsconfig.json` generated in Chapter 01 maps `"godottsx/godot"` to `libs/godottsx/types/` covering Godot 4.6 classes, enums, properties, and methods. Opening the project folder in VS Code gives full IntelliSense for `Node3D`, `Vector3`, and `@gdexport`. After adding scenes or node paths, run `node $cli codegen --project "$project"` anytime to refresh project environment declarations.

---

## Step 2: Compile, watch, and hot-reload

Run one build first, then keep incremental watch running during development:

```powershell
node $cli bundle --project "$project" --sourcemap
node $cli bundle --project "$project" --sourcemap --watch
```

- You can also enable **Auto Incremental Build on Save** in the bottom **GodotTSX Studio** dock instead of running the second `--watch` command.
- On every `.ts` save, the CLI incrementally rebuilds only the modified module and its SourceMap under `bundle/`. With stateful Hot Module Replacement (HMR) enabled (see [Breakpoint Debugging & Hot Module Replacement](./05_debugging_and_hmr.md)), the running scene reloads updated logic while preserving live node state.

---

## Step 3: Build the scene, attach the script, set Main Scene, and verify

1. Create a new 3D scene with the following hierarchy so the camera stays stationary while only the cube rotates:
   - Root `Main` (`Node3D`): stays stationary — **do not** attach the spinner script to the root node;
   - Child `SpinnerCube` (`MeshInstance3D`): assign a `BoxMesh`, starting at `(0, 0, 0)`;
   - Sibling child `Camera3D`: position at `(0, 1, 4)` facing `-Z` directly toward the cube;
   - Sibling child `DirectionalLight3D`: illuminates the cube faces so rotation is clearly visible.
2. Drag `res://scripts/HelloSpinner.ts` **only onto the child `SpinnerCube` (`MeshInstance3D`)** **Script** slot in the **Inspector**. Attaching it to the root `Node3D` makes the child `Camera3D` spin along with the cube so the rotation appears invisible.
3. Confirm the Inspector displays the `rotateSpeed` slider and `greeting` text field for live tuning.
4. Save the scene as **`res://scenes/main.tscn`** and set it as the project's **Main Scene** under **Project -> Project Settings -> Application -> Run -> Main Scene** (`res://scenes/main.tscn`). This also matches the default `mainScene` in `godottsx.minigame.json` and is required for `F5` and downstream exports.
5. Press **`F5`** to run the Main Scene (or **`F6`** for the current scene) and verify real observable behavior (do not rely solely on `console.log`):
   - **Viewport & node transform changes**: `SpinnerCube.position` moves immediately from `(0, 0, 0)` to `(0, 1, 0)` in `_ready()`, and `SpinnerCube.rotation.y` updates continuously every frame while `Camera3D` remains still (inspectable in the Godot **Remote** scene tree as well);
   - **Zero errors & auxiliary log check**: the Output panel reports zero script or GDExtension errors and prints:

```text
Hello from GodotTSX TypeScript!
```

`install-runtime` installs the runtime and SDK. `bundle` generates the compiled gameplay scripts under `bundle/`. The addon must be enabled (and the editor restarted) before Godot exposes the `GodotTSX` script language and Studio dock. If the first run fails, run `node $cli doctor --project "$project"` from the project root and consult [FAQ & CLI Command Reference](./09_faq_and_cli.md).

---

Previous: [Installation & Project Initialization](./01_install.md) ｜ Next: [Components, Inspector Exports & Signals](./03_component_and_lifecycle.md)
