// 弹道物理求解、得分阶梯结算与记分牌校验签名模块（标准 TypeScript 模块，无需特殊后缀）

function mix32(state: number, data: number): number {
  let k = Math.imul(data | 0, 0xcc9e2d51);
  k = ((k << 15) | (k >>> 17)) | 0;
  k = Math.imul(k, 0x1b873593);
  let h = (state ^ k) | 0;
  h = (((h << 13) | (h >>> 19)) + Math.imul(h, 4) - 0x19ab949c) | 0;
  return h >>> 0;
}

function finalize32(hash: number, len: number): number {
  let h = (hash ^ len) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function solveBallisticFlightTime(power: number): number {
  const clamped = Math.max(0.05, Math.min(1.0, power));
  const baseTime = 0.78 + clamped * 0.5692;
  return Math.round(baseTime * 10000) / 10000;
}

export function solveShotImpulseX(dx: number, flightTime: number, power: number): number {
  const dragScale = 1.0 + 0.0725 * Math.max(0, Math.min(1, power));
  return (dx / flightTime) * dragScale;
}

export function solveShotImpulseY(dy: number, flightTime: number, gravity: number): number {
  return dy / flightTime + 0.5 * gravity * flightTime;
}

export function solveShotImpulseZ(dz: number, flightTime: number, windDrift: number): number {
  return dz / flightTime + windDrift * 0.125;
}

export function computeShotAwardPoints(streak: number, shotIndex: number, isSwish: boolean): number {
  const basePts = isSwish ? 3 : 2;
  const cappedStreak = Math.min(Math.max(0, streak | 0), 6);
  let total = basePts + cappedStreak * 2;
  if (shotIndex > 0 && shotIndex % 7 === 0) {
    total = total * 2;
  }
  return total | 0;
}

export function signScoreboardState(score: number, streak: number, shots: number): number {
  const secretSalt = "AOT_HOOP_KERNEL_9527_SIG";
  let acc = 0x7f4a7c15;
  acc = mix32(acc, score | 0);
  acc = mix32(acc, streak | 0);
  acc = mix32(acc, shots | 0);
  for (let i = 0; i < secretSalt.length; i += 1) {
    acc = mix32(acc, secretSalt.charCodeAt(i));
  }
  return finalize32(acc, 12 + secretSalt.length);
}
