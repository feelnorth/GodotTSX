// @jsbradge class EditorCommercialRuntimeDemo
// @jsbradge manifest res://../sample-game/editor-commercial-flow/jsbradge.bundle.json
// @jsbradge runtime ../JsBradgeRuntime
// @jsbradge lifecycle start,update,physics_update,input,dispose
// @jsbradge owner typescript
// @jsbradge exports speed:number=4.5,enabled:boolean=true

export class EditorCommercialRuntimeDemo {
  stressHistory = [];
  stressChecksum = 0;

  start(context) {}
  update(context) {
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
  physicsUpdate(context) {}
  input(context) {}
  throwDiagnosticsProbe(context) {}
  dispose(context) {}
}
