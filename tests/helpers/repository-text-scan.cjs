"use strict";

const fs = require("node:fs");
const path = require("node:path");

// 同一组文件、同一8192字节文本判别／正则；最多8个读取并发，结果仍按原序。
async function scanRejectedTextFiles({ root, files, isAuditableTextFile, allowedDecisionRecords, rejectedPattern, fileSystem = fs.promises }) {
  const matches = new Array(files.length).fill(false);
  let next = 0, failure = null;
  async function worker() {
    const prefix = Buffer.allocUnsafe(8192);
    while (failure === null) {
      const index = next++;
      if (index >= files.length) return;
      const relativePath = files[index];
      if (!isAuditableTextFile(relativePath)) continue;
      let descriptor = null;
      try {
        descriptor = await fileSystem.open(path.join(root, relativePath), "r");
        // 显式position=0不移动offset，正文仍从文件开头读取。
        const { bytesRead } = await descriptor.read(prefix, 0, prefix.length, 0);
        if (prefix.subarray(0, bytesRead).indexOf(0) !== -1) continue;
        if (allowedDecisionRecords.has(relativePath)) continue;
        matches[index] = rejectedPattern.test(await descriptor.readFile("utf8"));
      } catch (error) {
        if (failure === null) failure = error;
      } finally {
        if (descriptor !== null) {
          try { await descriptor.close(); }
          catch (error) { if (failure === null) failure = error; }
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, files.length) }, worker));
  if (failure !== null) throw failure;
  return files.filter((_, index) => matches[index]);
}

module.exports = { scanRejectedTextFiles };
