// ============================================================================
// 标准范例 2：通用多 Isolate 后台任务模块（worker_tasks.ts）
// ----------------------------------------------------------------------------
// 编写要点：
// 1. 适合需要操作复杂 JS 对象、字符串解析或动态数组的后台任务（由 WorkerPool.run 调度）。
// 2. 支持 SharedArrayBuffer 原地零拷贝共享，或通过 WorkerPool.transfer() 零拷贝转移所有权。
// 3. 严禁传入存活的 Godot Node / Resource 句柄（只传纯数据或 TypedArray）。
// ============================================================================

export function buildTerrainChunkSummary(
  sharedElevation: Float32Array,
  transferredScratch: Float32Array,
  heightScale: number,
): { peak: number; checksum: number; count: number } {
  let peak = -Infinity;
  let checksum = 0;
  const n = Math.min(sharedElevation.length, transferredScratch.length);

  for (let i = 0; i < n; i++) {
    const h = sharedElevation[i] * heightScale;
    transferredScratch[i] = h;
    if (h > peak) peak = h;
    checksum += h;
  }
  // 原地写回 SharedArrayBuffer 槽位，主线程无需拷贝即可立即可见
  if (sharedElevation.length > 0) {
    sharedElevation[0] = peak;
  }
  return { peak, checksum, count: n };
}
