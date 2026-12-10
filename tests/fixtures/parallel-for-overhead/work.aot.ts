export function step(data: Float32Array, begin: number, end: number): void {
  for (let i = begin; i < end; i++) data[i] += 1;
}

export function mark(data: Float32Array, begin: number, end: number): void {
  if (begin < end) data[begin] += 1;
}
