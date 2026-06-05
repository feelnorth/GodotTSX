(function installEditorCommercialRuntimeDemo(root) {
  class EditorCommercialRuntimeDemo {
    constructor() {
      this.startCount = 0;
      this.updateCount = 0;
      this.inputCount = 0;
    }

    start(context) {
      this.startCount += 1;
      console.log("editor_commercial_start", context.nodePath || "");
      return { event: "start", startCount: this.startCount, nodePath: context.nodePath || "" };
    }

    update(context) {
      this.updateCount += 1;
      return { event: "update", updateCount: this.updateCount, delta: context.delta || 0 };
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
