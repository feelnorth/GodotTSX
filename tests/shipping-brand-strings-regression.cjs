"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const bin = path.join(root, "godot-js-bridge-demo/addons/godottsx_runtime/bin");

// 提取含品牌名的完整可打印串。宽字符按相邻 ASCII 字节之间的零判断，兼容两种字节序和奇数偏移。
function brandStrings(bytes) {
  const raw = bytes.toString("latin1");
  const strings = new Set();
  const printable = i => raw.charCodeAt(i) >= 32 && raw.charCodeAt(i) <= 126;
  for (const hit of raw.matchAll(/godottsx|g\0o\0d\0o\0t\0t\0s\0x/gi)) {
    const wide = hit[0].includes("\0");
    const step = wide ? 2 : 1;
    let first = hit.index;
    let last = first + hit[0].length - 1;
    while (printable(first - step) && (!wide || raw[first - 1] === "\0")) first -= step;
    while (printable(last + step) && (!wide || raw[last + 1] === "\0")) last += step;
    strings.add(raw.slice(first, last + 1).replace(/\0/g, "").toLowerCase());
  }
  return strings;
}

function main() {
  const sample = Buffer.from("__GoDoTtSxProbe", "utf16le");
  for (const bytes of [Buffer.from("__GoDoTtSxProbe"), sample, Buffer.concat([Buffer.from([0]), sample]), Buffer.from(sample).swap16()]) {
    assert.deepEqual([...brandStrings(bytes)], ["__godottsxprobe"]);
  }
  const baseline = require("./fixtures/shipping-brand-strings.json");
  const findings = [];
  let checked = 0;
  function verify(file, allowed) {
    const unexpected = [...brandStrings(fs.readFileSync(file))].filter(text => !allowed.includes(text));
    if (unexpected.length) findings.push(path.relative(root, file) + "：" + unexpected.join(", "));
    checked++;
  }
  for (const profile of ["compact", "speed"]) {
    verify(path.join(bin, "windows/shipping", profile, "godottsx_runtime.dll"), baseline.windows);
    const variant = profile === "compact" ? "release-v8-shipping" : "release-v8-speed-shipping";
    for (const arch of ["arm64", "x86_64"]) {
      const name = path.join(arch, "libgodottsx_runtime.so");
      for (const file of [
        path.join(bin, "android/shipping", profile, name),
        path.join(root, ".generated-checks/native-runtime-shipping/android", variant, name),
      ]) {
        if (fs.existsSync(file)) verify(file, baseline.android[profile]);
      }
    }
  }
  assert.equal(findings.length, 0, findings.join("\n"));
  console.log(`[PASS] ${checked} 份 Windows 和 Android 发版库的明文品牌字符串与基线相符`);
}

if (require.main === module) main();
module.exports = { brandStrings };
