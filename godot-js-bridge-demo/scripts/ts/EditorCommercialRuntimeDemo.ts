import { gdclass, gdexport } from "godottsx/godot";

@gdclass({
  name: "EditorCommercialRuntimeDemo",
  base: "Node",
  manifest: "res://../sample-game/editor-commercial-flow/godottsx.bundle.json",
  runtime: "../GodotTSXRuntime",
  lifecycle: ["start", "update", "physics_update", "input", "dispose"],
})
export class EditorCommercialRuntimeDemo {
  @gdexport("number")
  speed = 4.5;

  @gdexport("boolean")
  enabled = true;

  stressHistory: Array<{ frameChecksum: number; count: number }> = [];
  stressChecksum = 0;

  start(_context: Record<string, unknown>) {}
  update(context: { stressItems?: Array<{ id?: number; value?: number }>; delta?: number }) {
    const stressItems = Array.isArray(context.stressItems) ? context.stressItems : [];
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
      delta: context.delta || 0
    };
  }
  physicsUpdate(_context: Record<string, unknown>) {}
  input(_context: Record<string, unknown>) {}
  throwDiagnosticsProbe(_context: Record<string, unknown>) {}
  dispose(_context: Record<string, unknown>) {}
}
