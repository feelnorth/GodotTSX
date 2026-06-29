(function installCommercialAuthoringDemo(root) {
  class CommercialAuthoringDemo {
    constructor() {
      this.startCount = 0;
      this.updateCount = 0;
      this.inputCount = 0;
      this.physicsCount = 0;
    }

    start(context) {
      this.startCount += 1;
      return {
        event: "start",
        startCount: this.startCount,
        nodePath: context && context.nodePath ? context.nodePath : ""
      };
    }

    update(context) {
      this.updateCount += 1;
      return {
        event: "update",
        updateCount: this.updateCount,
        delta: context && context.delta ? context.delta : 0
      };
    }

    physicsUpdate(context) {
      this.physicsCount += 1;
      return {
        event: "physicsUpdate",
        physicsCount: this.physicsCount,
        delta: context && context.delta ? context.delta : 0
      };
    }

    input(context) {
      this.inputCount += 1;
      return {
        event: "input",
        inputCount: this.inputCount,
        input: context && context.input ? context.input : null
      };
    }

    dispose() {
      return { event: "dispose" };
    }
  }

  root.CommercialAuthoringDemo = CommercialAuthoringDemo;
})(globalThis);
