import { GodotBehaviour, Node, gdclass, parallelFor } from "godottsx/godot";
import { step, mark } from "./work.aot";

type BenchBridge = typeof globalThis & {
  __jsb_ap(slot: number, rangeOffset: number, count: number, grain: number, data: Float32Array): void;
  __jsb_a(slot: number, data: Float32Array, begin: number, end: number): void;
};

@gdclass({ name: "ParallelBench", base: "Node" })
export class ParallelBench extends GodotBehaviour<Node> {
  private data = new Float32Array(new SharedArrayBuffer(262144 * 4));

  reset(): void { this.data.fill(0); }

  check(count: number): number {
    let sum = 0;
    for (let i = 0; i < count; i++) sum += this.data[i];
    return sum;
  }

  batch(count: number, grain: number, repeats: number, kernelKind: number): number {
    const kernel = kernelKind === 0 ? mark : step;
    const slot = (kernel as typeof kernel & { _s?: number })._s;
    const bridge = globalThis as BenchBridge;
    if (typeof slot !== "number" || typeof bridge.__jsb_ap !== "function") {
      throw new Error("This measurement requires the exported native AOT kernels.");
    }
    for (let i = 0; i < repeats; i++) {
      if (grain === 0) {
        parallelFor(kernel, this.data, count);
      } else if (grain === -2) {
        bridge.__jsb_ap(slot, 1, count, 0, this.data);
      } else if (grain === -1) {
        const part = Math.max(64, Math.ceil(count / 16));
        for (let begin = 0; begin < count; begin += part) {
          bridge.__jsb_a(slot, this.data, begin, Math.min(count, begin + part));
        }
      } else {
        bridge.__jsb_ap(slot, 1, count, grain, this.data);
      }
    }
    return slot;
  }
}
