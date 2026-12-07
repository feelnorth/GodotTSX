(function installEditorCommercialRuntimeDemo(root) {
  class EditorCommercialRuntimeDemo {
    constructor() {
      this.startCount = 0;
      this.updateCount = 0;
      this.inputCount = 0;
      this.stressHistory = [];
      this.stressChecksum = 0;
    }

    start(context) {
      this.startCount += 1;
      console.log("editor_commercial_start", context.nodePath || "");
      return { event: "start", startCount: this.startCount, nodePath: context.nodePath || "" };
    }

    update(context) {
      this.updateCount += 1;
      const stressItems = Array.isArray(context.stressItems) ? context.stressItems : [];
      let frameChecksum = 0;
      for (const item of stressItems) {
        const id = Number(item && item.id) || 0;
        const value = Number(item && item.value) || 0;
        frameChecksum += id + Math.floor(value * 1000);
      }
      if (typeof root.__godottsxNativeDebugProbe === "function") {
        root.__godottsxNativeDebugProbe({
          instrumentation: "source-line-probe",
          sourcePath: "res://scripts/ts/EditorCommercialRuntimeDemo.ts",
          sourceMapIdentity: "res://scripts/ts/EditorCommercialRuntimeDemo.ts",
          line: 21,
          column: 5,
          functionName: "update"
        });
      }
      this.stressChecksum += frameChecksum;
      this.stressHistory.push({ frameChecksum, count: stressItems.length });
      if (this.stressHistory.length > 64) {
        this.stressHistory.shift();
      }
      return {
        event: "update",
        updateCount: this.updateCount,
        stressChecksum: this.stressChecksum,
        stressHistory: this.stressHistory.length,
        stressItems: stressItems.length,
        delta: context.delta || 0
      };
    }

    physicsUpdate(context) {
      return { event: "physicsUpdate", delta: context.delta || 0 };
    }

    input(context) {
      this.inputCount += 1;
      return { event: "input", inputCount: this.inputCount, input: context.input || null };
    }

    throwDiagnosticsProbe(context) {
      throw new Error("editor_commercial_diagnostics_probe:" + String(context.nodePath || ""));
    }

    dispose() {
      return { event: "dispose" };
    }
  }

  root.EditorCommercialRuntimeDemo = EditorCommercialRuntimeDemo;
})(globalThis);
