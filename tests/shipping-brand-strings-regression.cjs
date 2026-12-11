"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const bin = path.join(root, "godot-js-bridge-demo/addons/godottsx_runtime/bin");

// latin1 字符串中的索引与文件字节偏移一一对应，宽字符也可以从奇数地址开始。
function unexpectedBrandOccurrences(bytes, baseline) {
  const raw = bytes.toString("latin1");
  const hits = [];
  const ranges = [];
  for (const [encoding, brand] of [
    ["ascii", /godottsx/gi],
    ["utf16le", /g\0o\0d\0o\0t\0t\0s\0x\0/gi],
    ["utf16be", /\0g\0o\0d\0o\0t\0t\0s\0x/gi],
  ]) {
    const candidates = [];
    for (const name of baseline) {
      const data = Buffer.from(name.toLowerCase(), encoding === "ascii" ? "ascii" : "utf16le");
      if (encoding === "utf16be") data.swap16();
      const full = data.toString("latin1");
      for (const match of full.matchAll(brand)) candidates.push({ full, offset: match.index });
    }
    for (const hit of raw.matchAll(brand)) {
      hits.push({ start: hit.index, end: hit.index + hit[0].length, encoding });
      for (const { full, offset } of candidates) {
        const start = hit.index - offset;
        const end = start + full.length;
        if (start >= 0 && end <= bytes.length && raw.slice(start, end).toLowerCase() === full) {
          ranges.push({ start, end });
        }
      }
    }
  }
  // 每个命中都必须被某一个完整区间覆盖。相邻或部分重合的区间不能拼接。
  ranges.sort((a, b) => a.start - b.start);
  hits.sort((a, b) => a.start - b.start);
  let next = 0;
  let coveredEnd = 0;
  return hits.filter(hit => {
    while (next < ranges.length && ranges[next].start <= hit.start) {
      coveredEnd = Math.max(coveredEnd, ranges[next++].end);
    }
    return hit.end > coveredEnd;
  });
}

function main() {
  const known = ["godottsx_runtime.dll", "prefix_godottsx_suffix"];
  for (const encode of [s => Buffer.from(s), s => Buffer.from(s, "utf16le"), s => Buffer.from(s, "utf16le").swap16()]) {
    const check = text => unexpectedBrandOccurrences(Buffer.concat([Buffer.from([0xff]), encode(text)]), known);
    assert.deepEqual(check("4OGoDotTSX_Runtime.DLL@prefix_GODOTTSX_suffix!"), []);
    assert.deepEqual(check(""), []);
    for (const invalid of ["gOdOtTsX", "gOdOtTsXGodotTSX_runtime.dll", "godottsx_runtime.dllGODOTTSX",
      "godottsx_runtime.dl", "prefix_godottsx_suffi", "godottsx_runtime.dll--godottsx--godottsx_runtime.dll"]) {
      assert.ok(check(invalid).length > 0, invalid);
    }
  }
  const baseline = require("./fixtures/shipping-brand-strings.json");
  const findings = [];
  let checked = 0;
  function verify(file, allowed) {
    const unexpected = unexpectedBrandOccurrences(fs.readFileSync(file), allowed);
    for (const hit of unexpected) findings.push(path.relative(root, file) + " " + hit.encoding + " @0x" + hit.start.toString(16));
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
module.exports = { unexpectedBrandOccurrences };
