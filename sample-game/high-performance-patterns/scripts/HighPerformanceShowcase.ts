// ============================================================================
// 标准范例 3：业务组件与全栈高性能特性综合演示（HighPerformanceShowcase.ts）
// ----------------------------------------------------------------------------
// 本脚本可直接挂载在 Godot Node3D 节点上运行，涵盖并自检验证全部核心写法：
// 1. `import * as PhysicsKernels` 点号风格调用原生 C++ Auto-AOT 函数；
// 2. `Vector3` 链式运算 SROA 标量化 + `Node3D` 跨界零分配直传（含不逃逸与逃逸安全对照）；
// 3. `defineStruct` 连续内存结构体 + 游标编译期静默内联；
// 4. `parallelFor` 同帧多核同步切片计算 + `runTaskAsync` 跨帧原生异步计算；
// 5. `WorkerPool.run` 多 Isolate 并发 + `SharedArrayBuffer` / `WorkerPool.transfer` 零拷贝。
// ============================================================================

import {
  FileAccess,
  GodotBehaviour,
  Node3D,
  Vector3,
  WorkerPool,
  defineStruct,
  gdclass,
  gdexport,
  parallelFor,
  runTaskAsync,
} from "godottsx/godot";
import * as PhysicsKernels from "./kernels/physics_kernels.aot";
import { buildTerrainChunkSummary } from "./workers/worker_tasks";

// 定义紧凑连续内存弹幕表（每个实体 20 字节，0 GC 压力）
const ProjectileStruct = defineStruct({
  x: "f32",
  y: "f32",
  vx: "f32",
  vy: "f32",
  hp: "i32",
});

function assertCondition(cond: boolean, message: string): void {
  if (!cond) {
    throw new Error(`[ShowcaseSelfCheckFailed] ${message}`);
  }
}

@gdclass({ name: "HighPerformanceShowcase", base: "Node3D" })
export class HighPerformanceShowcase extends GodotBehaviour<Node3D> {
  @gdexport("float")
  moveSpeed = 12.0;

  private quitCountdown = -1;

  _ready(): void {
    void this.runAllPatternsSelfCheck();
  }

  private async runAllPatternsSelfCheck(): Promise<void> {
    try {
      const owner = this.owner;

      // ----------------------------------------------------------------------
      // 1. 调用原生 C++ Auto-AOT 纯标量公式（使用 import * as 命名空间点号风格）
      // ----------------------------------------------------------------------
      const damage = PhysicsKernels.calcMitigatedDamage(300, 80, 30, 1.5);
      // effectiveArmor = 80 - 18 = 62 -> 300 * (100 / 162) * 1.5 = 277.78
      assertCondition(Math.abs(damage - 277.78) < 1e-2, `Unexpected AOT damage: ${damage}`);

      // ----------------------------------------------------------------------
      // 2. Vector3 链式标量化与节点坐标跨界直传（不逃逸 0 分配 vs 逃逸安全独立实例）
      // ----------------------------------------------------------------------
      owner.position = new Vector3(1, 2, 3);
      for (let i = 0; i < 100; i++) {
        // curPos 与 nextPos 均不逃逸 -> 编译器自动降级为局部 double 寄存器 + V8 Fast API 直传
        const curPos = owner.position;
        const nextPos = curPos.add(new Vector3(0.5, 0, -0.25).scale(0.1));
        owner.position = nextPos;
      }
      // 逃逸场景：装入数组保存历史轨迹点 -> 编译器自动保留真实独立 Vector3 实例，绝不相互覆盖！
      const history: Vector3[] = [];
      history.push(owner.getPosition());
      owner.position = new Vector3(99, 88, 77);
      history.push(owner.getPosition());
      assertCondition(Math.abs(history[0].x - 6.0) < 1e-3, `Waypoint[0] aliased or wrong: ${history[0].x}`);
      assertCondition(Math.abs(history[1].x - 99.0) < 1e-3, `Waypoint[1] wrong: ${history[1].x}`);

      // ----------------------------------------------------------------------
      // 3. defineStruct 连续内存结构体与游标编译期静默内联
      // ----------------------------------------------------------------------
      const projectiles = ProjectileStruct.allocate(256);
      const initCur = projectiles.cursor(0);
      for (let i = 0; i < projectiles.length; i++) {
        initCur.bind(i);
        initCur.x = i;
        initCur.y = 0;
        initCur.vx = 10;
        initCur.vy = 5;
        initCur.hp = i % 2 === 0 ? 10 : 0;
      }
      const stepCur = projectiles.cursor(0);
      let aliveCount = 0;
      for (let i = 0; i < projectiles.length; i++) {
        stepCur.bind(i);
        if (stepCur.hp <= 0) continue;
        stepCur.x += stepCur.vx * 0.5;
        stepCur.y += stepCur.vy * 0.5;
        aliveCount++;
      }
      assertCondition(aliveCount === 128, `Expected 128 alive projectiles, got ${aliveCount}`);
      assertCondition(Math.abs(projectiles.getField(2, "x") - 7.0) < 1e-5, "StructView update mismatch");

      // ----------------------------------------------------------------------
      // 4. parallelFor 同帧多核数据并行 + runTaskAsync 跨帧异步原生计算
      // ----------------------------------------------------------------------
      const particleCount = 4096;
      const particleBuf = new Float32Array(particleCount * 4);
      for (let i = 0; i < particleCount; i++) {
        const o = i * 4;
        particleBuf[o] = 1.0;
        particleBuf[o + 1] = -1.0;
        particleBuf[o + 2] = 4.0;
        particleBuf[o + 3] = 3.0;
      }
      parallelFor(PhysicsKernels.stepParticlesRange, particleBuf, particleCount, 0.016, 0.99);
      const totalEnergy = await runTaskAsync(PhysicsKernels.sumKineticEnergy, particleBuf, particleCount);
      assertCondition(totalEnergy > 40000, `Expected positive kinetic energy, got ${totalEnergy}`);

      // ----------------------------------------------------------------------
      // 5. WorkerPool.run 通用多线程 + SharedArrayBuffer / WorkerPool.transfer 零拷贝
      // ----------------------------------------------------------------------
      const sabSupported = typeof SharedArrayBuffer === "function";
      const backing = sabSupported ? new SharedArrayBuffer(64 * 4) : new ArrayBuffer(64 * 4);
      const sharedElevation = new Float32Array(backing);
      for (let i = 0; i < sharedElevation.length; i++) {
        sharedElevation[i] = i + 1;
      }
      const scratch = new Float32Array(64);
      const terrainSummary = await WorkerPool.run(
        { timeoutMs: 5000 },
        buildTerrainChunkSummary,
        sharedElevation,
        WorkerPool.transfer(scratch),
        2.0,
      );
      assertCondition(terrainSummary.peak === 128, `Expected terrain peak=128, got ${terrainSummary.peak}`);
      if (sabSupported && WorkerPool.isMultiThreaded()) {
        assertCondition(sharedElevation[0] === 128, `Expected SAB in-place writeback=128, got ${sharedElevation[0]}`);
      }

      const report = {
        ok: true,
        damage,
        aliveCount,
        totalEnergy: Math.round(totalEnergy * 100) / 100,
        terrainPeak: terrainSummary.peak,
        multiThreaded: WorkerPool.isMultiThreaded(),
      };
      const reportJson = JSON.stringify(report);
      console.log(`SHOWCASE_SELF_CHECK_OK:${reportJson}`);
      const outFile = FileAccess.open("showcase_result.json", 2);
      if (outFile) {
        outFile.storeString(reportJson);
        outFile.flush();
        outFile.close();
      }
      this.quitCountdown = 2;
    } catch (err) {
      console.error("SHOWCASE_SELF_CHECK_ERROR:", err);
      this.owner.getTree()?.quit(2);
    }
  }

  _process(_dt: number): void {
    if (this.quitCountdown > 0) {
      this.quitCountdown -= 1;
      if (this.quitCountdown === 0) {
        this.owner.getTree()?.quit(0);
      }
    }
  }
}
