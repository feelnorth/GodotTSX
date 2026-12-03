"use strict";

function isRawBufferLike(value) {
  if (!value || typeof value !== "object") {
    return false;
  }
  if (typeof ArrayBuffer !== "undefined" && value instanceof ArrayBuffer) {
    return true;
  }
  if (typeof SharedArrayBuffer !== "undefined" && value instanceof SharedArrayBuffer) {
    return true;
  }
  const tag = Object.prototype.toString.call(value);
  return tag === "[object ArrayBuffer]" || tag === "[object SharedArrayBuffer]";
}

function inflateRawBytes(source, expectedLength) {
  const input = source instanceof Uint8Array
    ? source
    : new Uint8Array(isRawBufferLike(source) ? source : source.buffer, source.byteOffset || 0, source.byteLength);
  const inLen = input.length;
  let bitBuf = 0;
  let bitCount = 0;
  let inPos = 0;
  let out = new Uint8Array(expectedLength > 0 ? expectedLength : Math.max(4096, inLen * 3));
  let outPos = 0;

  function ensureOut(extra) {
    const needed = outPos + extra;
    if (needed <= out.length) {
      return;
    }
    let nextLen = out.length * 2;
    while (nextLen < needed) {
      nextLen *= 2;
    }
    const grown = new Uint8Array(nextLen);
    grown.set(out.subarray(0, outPos));
    out = grown;
  }

  function bits(count) {
    while (bitCount < count) {
      if (inPos >= inLen) {
        throw new Error("Deflate 数据流提前结束。");
      }
      bitBuf |= input[inPos++] << bitCount;
      bitCount += 8;
    }
    const val = bitBuf & ((1 << count) - 1);
    bitBuf >>>= count;
    bitCount -= count;
    return val;
  }

  function buildTable(lengths, count) {
    let maxBits = 0;
    for (let i = 0; i < count; i += 1) {
      if (lengths[i] > maxBits) {
        maxBits = lengths[i];
      }
    }
    if (maxBits === 0) {
      const emptyFast = new Int32Array(2);
      emptyFast.fill(-1);
      return { maxBits: 1, fastBits: 1, fast: emptyFast };
    }
    const counts = new Int32Array(maxBits + 1);
    for (let i = 0; i < count; i += 1) {
      if (lengths[i] > 0) {
        counts[lengths[i]] += 1;
      }
    }
    const nextCode = new Int32Array(maxBits + 1);
    let prefix = 0;
    for (let len = 1; len <= maxBits; len += 1) {
      prefix = (prefix + counts[len - 1]) << 1;
      nextCode[len] = prefix;
    }
    const fastBits = maxBits;
    const fast = new Int32Array(1 << fastBits);
    fast.fill(-1);
    for (let sym = 0; sym < count; sym += 1) {
      const len = lengths[sym];
      if (len === 0) {
        continue;
      }
      const c = nextCode[len]++;
      let rev = 0;
      for (let b = 0; b < len; b += 1) {
        rev = (rev << 1) | ((c >>> b) & 1);
      }
      const entry = (len << 16) | sym;
      const step = 1 << len;
      for (let idx = rev; idx < fast.length; idx += step) {
        fast[idx] = entry;
      }
    }
    return { maxBits, fastBits, fast };
  }

  function decodeSymbol(table) {
    while (bitCount < 15 && inPos < inLen) {
      bitBuf |= input[inPos++] << bitCount;
      bitCount += 8;
    }
    const fastMask = (1 << table.fastBits) - 1;
    const fastEntry = table.fast[bitBuf & fastMask];
    if (fastEntry >= 0) {
      const used = fastEntry >>> 16;
      if (bitCount >= used) {
        bitBuf >>>= used;
        bitCount -= used;
        return fastEntry & 0xffff;
      }
    }
    throw new Error("Deflate 霍夫曼符号无效。");
  }

  const fixedLitLens = new Uint8Array(288);
  for (let i = 0; i <= 143; i += 1) fixedLitLens[i] = 8;
  for (let i = 144; i <= 255; i += 1) fixedLitLens[i] = 9;
  for (let i = 256; i <= 279; i += 1) fixedLitLens[i] = 7;
  for (let i = 280; i <= 287; i += 1) fixedLitLens[i] = 8;
  const fixedDistLens = new Uint8Array(32);
  fixedDistLens.fill(5);
  const fixedLitTable = buildTable(fixedLitLens, 288);
  const fixedDistTable = buildTable(fixedDistLens, 32);

  const lenBase = [
    3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
    35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
  ];
  const lenExtra = [
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
    3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
  ];
  const distBase = [
    1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
    257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
  ];
  const distExtra = [
    0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
    7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
  ];
  const codeOrder = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  let bfinal = 0;
  while (bfinal === 0) {
    bfinal = bits(1);
    const btype = bits(2);
    if (btype === 0) {
      inPos -= bitCount >> 3;
      bitBuf = 0;
      bitCount = 0;
      if (inPos + 4 > inLen) {
        throw new Error("Deflate 非压缩块头不完整。");
      }
      const len = input[inPos] | (input[inPos + 1] << 8);
      const nlen = input[inPos + 2] | (input[inPos + 3] << 8);
      inPos += 4;
      if ((len ^ 0xffff) !== nlen) {
        throw new Error("Deflate 非压缩块长度校验失败。");
      }
      if (inPos + len > inLen) {
        throw new Error("Deflate 非压缩块负载越界。");
      }
      ensureOut(len);
      out.set(input.subarray(inPos, inPos + len), outPos);
      inPos += len;
      outPos += len;
      continue;
    }
    if (btype !== 1 && btype !== 2) {
      throw new Error("Deflate 块类型无效：" + btype);
    }
    let litTable = fixedLitTable;
    let distTable = fixedDistTable;
    if (btype === 2) {
      const hlit = bits(5) + 257;
      const hdist = bits(5) + 1;
      const hclen = bits(4) + 4;
      const codeLengths = new Uint8Array(19);
      for (let i = 0; i < hclen; i += 1) {
        codeLengths[codeOrder[i]] = bits(3);
      }
      const codeTable = buildTable(codeLengths, 19);
      const totalCodes = hlit + hdist;
      const allLengths = new Uint8Array(totalCodes);
      let idx = 0;
      while (idx < totalCodes) {
        const sym = decodeSymbol(codeTable);
        if (sym < 16) {
          allLengths[idx++] = sym;
        } else if (sym === 16) {
          if (idx === 0) {
            throw new Error("Deflate 长度重复指令缺少前驱符号。");
          }
          const prev = allLengths[idx - 1];
          let repeat = bits(2) + 3;
          while (repeat-- > 0) {
            allLengths[idx++] = prev;
          }
        } else if (sym === 17) {
          let repeat = bits(3) + 3;
          while (repeat-- > 0) {
            allLengths[idx++] = 0;
          }
        } else {
          let repeat = bits(7) + 11;
          while (repeat-- > 0) {
            allLengths[idx++] = 0;
          }
        }
      }
      litTable = buildTable(allLengths.subarray(0, hlit), hlit);
      distTable = buildTable(allLengths.subarray(hlit), hdist);
    }
    while (true) {
      const sym = decodeSymbol(litTable);
      if (sym < 256) {
        if (outPos >= out.length) {
          ensureOut(1);
        }
        out[outPos++] = sym;
      } else if (sym === 256) {
        break;
      } else {
        const lenIdx = sym - 257;
        const length = lenBase[lenIdx] + (lenExtra[lenIdx] ? bits(lenExtra[lenIdx]) : 0);
        const distSym = decodeSymbol(distTable);
        const dist = distBase[distSym] + (distExtra[distSym] ? bits(distExtra[distSym]) : 0);
        if (dist > outPos) {
          throw new Error("Deflate 回溯距离越界。");
        }
        ensureOut(length);
        let src = outPos - dist;
        if (dist === 1) {
          out.fill(out[src], outPos, outPos + length);
          outPos += length;
        } else {
          for (let k = 0; k < length; k += 1) {
            out[outPos++] = out[src++];
          }
        }
      }
    }
  }

  if (expectedLength > 0 && outPos === out.length) {
    return out;
  }
  return out.slice(0, outPos);
}

function extractWasmDylinkMetadataBytes(wasmBytes) {
  const bytes = wasmBytes instanceof Uint8Array ? wasmBytes : new Uint8Array(wasmBytes);
  if (
    bytes.length < 8 ||
    bytes[0] !== 0x00 ||
    bytes[1] !== 0x61 ||
    bytes[2] !== 0x73 ||
    bytes[3] !== 0x6d
  ) {
    throw new Error("无法提取 WASM 元数据：文件头不是有效 WASM 模块。");
  }
  if (bytes.length <= 64 || bytes[8] !== 0x00) {
    return bytes.slice(0, Math.min(bytes.length, 64));
  }
  let offset = 9;
  let sectionSize = 0;
  let shift = 0;
  while (offset < bytes.length) {
    const byte = bytes[offset++];
    sectionSize |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      break;
    }
    shift += 7;
    if (shift > 35) {
      throw new Error("无法提取 WASM dylink.0 元数据：段长度编码超出范围。");
    }
  }
  const end = Math.min(bytes.length, offset + sectionSize);
  return bytes.slice(0, end);
}

module.exports = {
  extractWasmDylinkMetadataBytes,
  inflateRawBytes,
};
