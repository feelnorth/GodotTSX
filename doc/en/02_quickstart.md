# Quickstart — Hello World

**English** | [简体中文](../zhcn/02_quickstart.md)

Once [Installation & Project Initialization](./01_install.md) is complete, you can run your first TypeScript component inside a Godot scene in three steps.

---

## Step 1: Create a TypeScript Component Script

Create a script either from inside the Godot Editor or via the CLI:

### Option A: Create from the Godot Editor
1. Right-click the `scripts` folder in the **FileSystem** dock and choose **New -> Script**.
2. Select **`GodotTSX`** under **Language**, set **Path** to `res://scripts/HelloSpinner.ts`, and click **Create**.

### Option B: Generate via CLI
```bash
npm run godottsx -- new-script --project E:/my_godot_game --name HelloSpinner --base Node3D --dir scripts
```

Open `scripts/HelloSpinner.ts` and write the following component:

```ts
import { GodotBehaviour, Node3D, Vector3, gdclass, gdexport } from "godottsx/godot";

@gdclass({ name: "HelloSpinner", base: "Node3D" })
export class HelloSpinner extends GodotBehaviour<Node3D> {
  // Expose properties to the Godot Inspector with range slider hints
  @gdexport({ type: "float", min: 0, max: 10, step: 0.1 })
  rotateSpeed = 1.5;

  @gdexport("string")
  greeting = "Hello from GodotTSX TypeScript!";

  // Called once when the node and its children enter the scene tree
  _ready(): void {
    console.log(this.greeting);
    this.owner.position = new Vector3(0, 1, 0);
  }

  // Called every rendered frame
  _process(delta: number): void {
    this.owner.rotateY(this.rotateSpeed * delta);
  }
}
```

---

## Step 2: Compile & Enable Incremental Watch

During development, run `bundle --watch` (or leave **Auto Incremental Build on Save** checked in the **`GodotTSX Studio -> TS 构建与监听`** bottom dock):

```bash
npm run godottsx -- bundle --project E:/my_godot_game --sourcemap --watch
```

Every time you save a `.ts` file in VS Code, the bundler recompiles only the modified file in milliseconds.

---

## Step 3: Attach to a Node & Run the Scene

1. Create a new 3D scene in Godot with a `Node3D` root, a `MeshInstance3D` (assign a `BoxMesh` so rotation is easy to see), and a `Camera3D`.
2. Drag `res://scripts/HelloSpinner.ts` directly onto the **`Script`** property slot of `MeshInstance3D` (or the root `Node3D`) in the **Inspector**.
3. The Inspector immediately displays the `rotateSpeed` slider and `greeting` text field for live editing.
4. Press **`F5`** (or **`F6`** to run the current scene) — the cube rotates smoothly and prints to the Output console:
   ```text
   Hello from GodotTSX TypeScript!
   ```

---

Previous: [Installation & Project Initialization](./01_install.md) ｜ Next: [Components, Inspector Exports & Signals](./03_component_and_lifecycle.md)
