"use strict";
// Bounded state model only; does not claim native-thread or Godot callback coverage.
const assert = require("node:assert/strict");
class LeaseRecord {
  constructor() { this.active = true; this.generation = 7; this.leases = 0; this.destroyed = false; this.recycleRequested = false; this.recycled = false; }
  acquire(generation) {
    if (!this.active || this.destroyed || generation !== this.generation || this.leases === 0xffffffff) return false;
    this.leases += 1; return true;
  }
  nativeFree() { this.destroyed = true; this.recycleRequested = true; this.tryRecycle(); }
  valid(generation) { return this.active && !this.destroyed && generation === this.generation && this.leases > 0; }
  release() {
    if (this.leases === 0) return false;
    this.leases -= 1; this.tryRecycle(); return true;
  }
  tryRecycle() {
    if (this.recycleRequested && this.leases === 0) { this.active = false; this.recycled = true; }
  }
}
const record = new LeaseRecord();
assert.equal(record.acquire(7), true);
assert.equal(record.valid(7), true);
record.nativeFree();
assert.equal(record.recycled, false, "native free cannot recycle while lease is held");
assert.equal(record.valid(7), false, "native free must invalidate the lease immediately");
assert.equal(record.release(), true);
assert.equal(record.recycled, true);
assert.equal(record.release(), false, "double release must fail closed");
const wrong = new LeaseRecord();
assert.equal(wrong.acquire(8), false, "wrong generation must not acquire");
wrong.leases = 0xffffffff;
assert.equal(wrong.acquire(7), false, "lease overflow must fail closed");
const unwind = new LeaseRecord();
assert.equal(unwind.acquire(7), true);
try { throw new Error("synthetic callback exception"); } catch {}
assert.equal(unwind.release(), true);
assert.equal(unwind.recycled, false);
console.log("V8 invocation lease bounded state model passed; no timing/concurrency claim.");
