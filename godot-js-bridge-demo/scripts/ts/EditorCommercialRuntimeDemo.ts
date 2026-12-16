import { GodotBehaviour, InputEvent, gdclass, gdexport } from "godottsx/godot";

@gdclass({
  name: "EditorCommercialRuntimeDemo",
  base: "Node",
  manifest: "res://../sample-game/editor-commercial-flow/godottsx.bundle.json",
  runtime: "../GodotTSXRuntime",
})
export class EditorCommercialRuntimeDemo extends GodotBehaviour {
  @gdexport("number")
  speed = 4.5;

  @gdexport("boolean")
  enabled = true;

  stressHistory: Array<{ frameChecksum: number; count: number }> = [];
  stressChecksum = 0;
  pendingStressItems: Array<{ id?: number; value?: number }> = [];

  _ready(): void {}
  _process(delta = 0) {
    const stressItems = Array.isArray(this.pendingStressItems) ? this.pendingStressItems : [];
    let frameChecksum = 0;
    for (const item of stressItems) {
      const id = Number(item && item.id) || 0;
      const value = Number(item && item.value) || 0;
      frameChecksum += id + Math.floor(value * 1000);
    }
    this.stressChecksum += frameChecksum;
    this.stressHistory.push({ frameChecksum, count: stressItems.length });
    if (this.stressHistory.length > 64) {
      this.stressHistory.shift();
    }
    return {
      event: "update",
      stressChecksum: this.stressChecksum,
      stressHistory: this.stressHistory.length,
      stressItems: stressItems.length,
      delta
    };
  }
  _physics_process(_delta: number): void {}
  _input(_event: InputEvent): void {}
  throwDiagnosticsProbe(context: Record<string, unknown>) { void context; }
  _exit_tree(): void {}
}
