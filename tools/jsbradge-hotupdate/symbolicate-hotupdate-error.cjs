"use strict";

const fs = require("node:fs");

const TRAP_TOKEN_REGEX = /JB_TVM_TRAP:fn=(\d+):pc=(\d+)(?::op=(\d+))?(?::code=(-?\d+))?/g;

function lookupPcLocation(fnSym, pc) {
  const pcMap = Array.isArray(fnSym.pcMap) ? fnSym.pcMap : [];
  if (pcMap.length === 0) {
    return {
      line: fnSym.startLine || 1,
      column: fnSym.startColumn || 1,
      snippet: "",
    };
  }
  let lo = 0;
  let hi = pcMap.length - 1;
  let best = pcMap[0];
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (pcMap[mid].pc <= pc) {
      best = pcMap[mid];
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

/**
 * Resolves compact Tier-2 runtime trap tokens (`JB_TVM_TRAP:fn=<id>:pc=<pc>:op=<op>:code=<code>`)
 * against an offline `.jse.sym.json` symbol file without exposing source maps in client `.jse` packages.
 */
function symbolicateHotUpdateCrash({ symMapOrPath, crashText }) {
  const symMap =
    typeof symMapOrPath === "string"
      ? JSON.parse(fs.readFileSync(symMapOrPath, "utf8"))
      : symMapOrPath;
  if (!symMap || !Array.isArray(symMap.functions)) {
    throw new Error("无效的 .jse.sym.json 符号映射文件");
  }

  const fnById = new Map();
  for (const f of symMap.functions) {
    fnById.set(Number(f.funcId), f);
  }

  const raw = String(crashText || "");
  const frames = [];
  TRAP_TOKEN_REGEX.lastIndex = 0;
  let m;
  while ((m = TRAP_TOKEN_REGEX.exec(raw)) !== null) {
    const funcId = Number(m[1]);
    const pc = Number(m[2]);
    const opcode = m[3] !== undefined ? Number(m[3]) : null;
    const trapCode = m[4] !== undefined ? Number(m[4]) : null;
    const fnSym = fnById.get(funcId);
    if (!fnSym) {
      frames.push({
        matched: false,
        token: m[0],
        funcId,
        pc,
        opcode,
        trapCode,
      });
      continue;
    }
    const loc = lookupPcLocation(fnSym, pc);
    frames.push({
      matched: true,
      token: m[0],
      funcId,
      pc,
      opcode,
      trapCode,
      symbol: fnSym.symbol,
      file: fnSym.file,
      line: loc.line,
      column: loc.column,
      snippet: loc.snippet || "",
      formatted: `${fnSym.file}:${loc.line}:${loc.column} in ${fnSym.symbol}${loc.snippet ? ` -> \`${loc.snippet}\`` : ""}`,
    });
  }

  const rewrittenText = raw.replace(TRAP_TOKEN_REGEX, (tok, fnStr, pcStr) => {
    const fnSym = fnById.get(Number(fnStr));
    if (!fnSym) return tok;
    const loc = lookupPcLocation(fnSym, Number(pcStr));
    return `${tok} [${fnSym.symbol} (${fnSym.file}:${loc.line}:${loc.column})${loc.snippet ? ` "${loc.snippet}"` : ""}]`;
  });

  return {
    ok: true,
    version: symMap.version || "unknown",
    frames,
    rewrittenText,
  };
}

module.exports = {
  symbolicateHotUpdateCrash,
};
