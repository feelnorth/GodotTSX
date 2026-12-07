(function (root) {
  'use strict';

  function isRawBufferLike(value) {
    if (!value || typeof value !== 'object') {
      return false;
    }
    if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) {
      return true;
    }
    if (typeof SharedArrayBuffer !== 'undefined' && value instanceof SharedArrayBuffer) {
      return true;
    }
    var tag = Object.prototype.toString.call(value);
    return tag === '[object ArrayBuffer]' || tag === '[object SharedArrayBuffer]';
  }

  function isArrayBufferViewLike(value) {
    if (!value || typeof value !== 'object') {
      return false;
    }
    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView && ArrayBuffer.isView(value)) {
      return true;
    }
    return isRawBufferLike(value.buffer) && typeof value.byteLength === 'number';
  }

  function toUint8Array(value, textEncoderRoot) {
    if (!value) {
      return new Uint8Array(0);
    }
    if (value instanceof Uint8Array) {
      return value;
    }
    if (isRawBufferLike(value)) {
      return new Uint8Array(value);
    }
    if (isArrayBufferViewLike(value)) {
      return new Uint8Array(value.buffer, value.byteOffset || 0, value.byteLength);
    }
    if (typeof value === 'string') {
      var encRoot = textEncoderRoot || root;
      if (encRoot && encRoot.TextEncoder) {
        return new encRoot.TextEncoder().encode(value);
      }
      var bytes = new Uint8Array(value.length);
      for (var i = 0; i < value.length; i += 1) {
        bytes[i] = value.charCodeAt(i) & 255;
      }
      return bytes;
    }
    return new Uint8Array(0);
  }

  function toArrayBuffer(value, textEncoderRoot) {
    if (isRawBufferLike(value)) {
      return value;
    }
    var bytes = toUint8Array(value, textEncoderRoot);
    if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
      return bytes.buffer;
    }
    if (typeof bytes.buffer.slice === 'function') {
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    }
    var copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return copy.buffer;
  }

  function concatChunksToArrayBuffer(chunks, textEncoderRoot) {
    if (!chunks || chunks.length === 0) {
      return new ArrayBuffer(0);
    }
    if (chunks.length === 1) {
      return toArrayBuffer(chunks[0], textEncoderRoot);
    }
    var totalLength = 0;
    for (var i = 0; i < chunks.length; i += 1) {
      totalLength += chunks[i].byteLength;
    }
    var bytes = new Uint8Array(totalLength);
    var offset = 0;
    for (var j = 0; j < chunks.length; j += 1) {
      bytes.set(chunks[j], offset);
      offset += chunks[j].byteLength;
    }
    return bytes.buffer;
  }

  function createDeflateDecoder(source, expectedLength) {
    var input = toUint8Array(source);
    var inLen = input.length;
    var bitBuf = 0;
    var bitCount = 0;
    var inPos = 0;
    var out = new Uint8Array(expectedLength > 0 ? expectedLength : Math.max(4096, inLen * 3));
    var outPos = 0;

    function ensureOut(extra) {
      var needed = outPos + extra;
      if (needed <= out.length) {
        return;
      }
      var nextLen = out.length * 2;
      while (nextLen < needed) {
        nextLen *= 2;
      }
      var grown = new Uint8Array(nextLen);
      grown.set(out.subarray(0, outPos));
      out = grown;
    }

    function bits(count) {
      while (bitCount < count) {
        if (inPos >= inLen) {
          throw new Error('Deflate 数据流提前结束。');
        }
        bitBuf |= input[inPos++] << bitCount;
        bitCount += 8;
      }
      var val = bitBuf & ((1 << count) - 1);
      bitBuf >>>= count;
      bitCount -= count;
      return val;
    }

    function buildTable(lengths, count) {
      var maxBits = 0;
      for (var i = 0; i < count; i += 1) {
        if (lengths[i] > maxBits) {
          maxBits = lengths[i];
        }
      }
      if (maxBits === 0) {
        var emptyFast = new Int32Array(2);
        emptyFast.fill(-1);
        return { maxBits: 1, fastBits: 1, fast: emptyFast };
      }
      var counts = new Int32Array(maxBits + 1);
      for (var j = 0; j < count; j += 1) {
        if (lengths[j] > 0) {
          counts[lengths[j]] += 1;
        }
      }
      var nextCode = new Int32Array(maxBits + 1);
      var prefix = 0;
      for (var len = 1; len <= maxBits; len += 1) {
        prefix = (prefix + counts[len - 1]) << 1;
        nextCode[len] = prefix;
      }
      var fastBits = maxBits;
      var fast = new Int32Array(1 << fastBits);
      fast.fill(-1);
      for (var sym = 0; sym < count; sym += 1) {
        var slen = lengths[sym];
        if (slen === 0) {
          continue;
        }
        var c = nextCode[slen]++;
        var rev = 0;
        for (var b = 0; b < slen; b += 1) {
          rev = (rev << 1) | ((c >>> b) & 1);
        }
        var entry = (slen << 16) | sym;
        var step = 1 << slen;
        for (var idx = rev; idx < fast.length; idx += step) {
          fast[idx] = entry;
        }
      }
      return { maxBits: maxBits, fastBits: fastBits, fast: fast };
    }

    function decodeSymbol(table) {
      while (bitCount < 15 && inPos < inLen) {
        bitBuf |= input[inPos++] << bitCount;
        bitCount += 8;
      }
      var fastMask = (1 << table.fastBits) - 1;
      var fastEntry = table.fast[bitBuf & fastMask];
      if (fastEntry >= 0) {
        var used = fastEntry >>> 16;
        if (bitCount >= used) {
          bitBuf >>>= used;
          bitCount -= used;
          return fastEntry & 0xffff;
        }
      }
      throw new Error('Deflate 霍夫曼符号无效。');
    }

    var fixedLitLens = new Uint8Array(288);
    for (var fi = 0; fi <= 143; fi += 1) fixedLitLens[fi] = 8;
    for (var fj = 144; fj <= 255; fj += 1) fixedLitLens[fj] = 9;
    for (var fk = 256; fk <= 279; fk += 1) fixedLitLens[fk] = 7;
    for (var fl = 280; fl <= 287; fl += 1) fixedLitLens[fl] = 8;
    var fixedDistLens = new Uint8Array(32);
    fixedDistLens.fill(5);
    var fixedLitTable = buildTable(fixedLitLens, 288);
    var fixedDistTable = buildTable(fixedDistLens, 32);

    var lenBase = [
      3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
      35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
    ];
    var lenExtra = [
      0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
      3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
    ];
    var distBase = [
      1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
      257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
    ];
    var distExtra = [
      0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
      7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
    ];
    var codeOrder = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

    var bfinal = 0;
    var inHuffmanBlock = false;
    var activeLitTable = fixedLitTable;
    var activeDistTable = fixedDistTable;

    return {
      step: function step(deadlineMs) {
        while (true) {
          if (!inHuffmanBlock) {
            if (bfinal !== 0) {
              return {
                done: true,
                bytes: outPos === out.length ? out : out.subarray(0, outPos),
              };
            }
            bfinal = bits(1);
            var btype = bits(2);
            if (btype === 0) {
              inPos -= bitCount >> 3;
              bitBuf = 0;
              bitCount = 0;
              if (inPos + 4 > inLen) {
                throw new Error('Deflate 非压缩块头不完整。');
              }
              var len = input[inPos] | (input[inPos + 1] << 8);
              var nlen = input[inPos + 2] | (input[inPos + 3] << 8);
              inPos += 4;
              if ((len ^ 0xffff) !== nlen) {
                throw new Error('Deflate 非压缩块长度校验失败。');
              }
              if (inPos + len > inLen) {
                throw new Error('Deflate 非压缩块负载越界。');
              }
              ensureOut(len);
              out.set(input.subarray(inPos, inPos + len), outPos);
              inPos += len;
              outPos += len;
              if (deadlineMs < Infinity && Date.now() >= deadlineMs) {
                return { done: false, bytes: null };
              }
              continue;
            }
            if (btype !== 1 && btype !== 2) {
              throw new Error('Deflate 块类型无效：' + btype);
            }
            activeLitTable = fixedLitTable;
            activeDistTable = fixedDistTable;
            if (btype === 2) {
              var hlit = bits(5) + 257;
              var hdist = bits(5) + 1;
              var hclen = bits(4) + 4;
              var codeLengths = new Uint8Array(19);
              for (var ci = 0; ci < hclen; ci += 1) {
                codeLengths[codeOrder[ci]] = bits(3);
              }
              var codeTable = buildTable(codeLengths, 19);
              var totalCodes = hlit + hdist;
              var allLengths = new Uint8Array(totalCodes);
              var idx = 0;
              while (idx < totalCodes) {
                var csym = decodeSymbol(codeTable);
                if (csym < 16) {
                  allLengths[idx++] = csym;
                } else if (csym === 16) {
                  if (idx === 0) {
                    throw new Error('Deflate 长度重复指令缺少前驱符号。');
                  }
                  var prev = allLengths[idx - 1];
                  var rep16 = bits(2) + 3;
                  while (rep16-- > 0) allLengths[idx++] = prev;
                } else if (csym === 17) {
                  var rep17 = bits(3) + 3;
                  while (rep17-- > 0) allLengths[idx++] = 0;
                } else {
                  var rep18 = bits(7) + 11;
                  while (rep18-- > 0) allLengths[idx++] = 0;
                }
              }
              activeLitTable = buildTable(allLengths.subarray(0, hlit), hlit);
              activeDistTable = buildTable(allLengths.subarray(hlit), hdist);
            }
            inHuffmanBlock = true;
          }

          var iter = 0;
          while (true) {
            var sym = decodeSymbol(activeLitTable);
            if (sym < 256) {
              if (outPos >= out.length) {
                ensureOut(1);
              }
              out[outPos++] = sym;
            } else if (sym === 256) {
              inHuffmanBlock = false;
              if (deadlineMs < Infinity && Date.now() >= deadlineMs) {
                return { done: false, bytes: null };
              }
              break;
            } else {
              var lenIdx = sym - 257;
              var length = lenBase[lenIdx] + (lenExtra[lenIdx] ? bits(lenExtra[lenIdx]) : 0);
              var distSym = decodeSymbol(activeDistTable);
              var dist = distBase[distSym] + (distExtra[distSym] ? bits(distExtra[distSym]) : 0);
              if (dist > outPos) {
                throw new Error('Deflate 回溯距离越界。');
              }
              ensureOut(length);
              var src = outPos - dist;
              if (dist === 1) {
                out.fill(out[src], outPos, outPos + length);
                outPos += length;
              } else if (dist >= length) {
                out.copyWithin(outPos, src, src + length);
                outPos += length;
              } else {
                for (var k = 0; k < length; k += 1) {
                  out[outPos++] = out[src++];
                }
              }
            }
            iter += 1;
            if (deadlineMs < Infinity && (iter & 16383) === 0 && Date.now() >= deadlineMs) {
              return { done: false, bytes: null };
            }
          }
        }
      },
    };
  }

  function inflateRawBytes(source, expectedLength) {
    return createDeflateDecoder(source, expectedLength).step(Infinity).bytes;
  }

  function inflateRawBytesAsync(source, expectedLength, schedulerRoot) {
    var timerRoot = schedulerRoot || root;
    if (!timerRoot || typeof timerRoot.setTimeout !== 'function') {
      return Promise.resolve().then(function syncInflateFallback() {
        return inflateRawBytes(source, expectedLength);
      });
    }
    var runner = createDeflateDecoder(source, expectedLength);
    return new Promise(function runChunkedInflate(resolve, reject) {
      function processSlice() {
        try {
          var outcome = runner.step(Date.now() + 25);
          if (outcome.done) {
            resolve(outcome.bytes);
            return;
          }
          timerRoot.setTimeout(processSlice, 0);
        } catch (error) {
          reject(error);
        }
      }
      processSlice();
    });
  }

  function MiniHeaders(init) {
    this.values = {};
    if (Array.isArray(init)) {
      for (var i = 0; i < init.length; i += 1) {
        var pair = init[i];
        this.set(pair[0], pair[1]);
      }
    } else if (init && typeof init === 'object') {
      var keys = Object.keys(init);
      for (var j = 0; j < keys.length; j += 1) {
        var key = keys[j];
        this.set(key, init[key]);
      }
    }
  }

  MiniHeaders.prototype.get = function get(name) {
    return this.values[String(name).toLowerCase()] || null;
  };

  MiniHeaders.prototype.set = function set(name, value) {
    this.values[String(name).toLowerCase()] = String(value);
  };

  MiniHeaders.prototype.forEach = function forEach(callback, thisArg) {
    var keys = Object.keys(this.values);
    for (var i = 0; i < keys.length; i += 1) {
      var name = keys[i];
      callback.call(thisArg, this.values[name], name, this);
    }
  };

  function createMiniGameBinaryIo(options) {
    var opts = options && typeof options === 'object' ? options : {};
    var ioRoot = opts.root || root;
    var onResponseArrayBuffer = typeof opts.onResponseArrayBuffer === 'function' ? opts.onResponseArrayBuffer : null;
    var onResponseAbort = typeof opts.onResponseAbort === 'function' ? opts.onResponseAbort : null;

    function boundToUint8Array(value) {
      return toUint8Array(value, ioRoot);
    }

    function boundToArrayBuffer(value) {
      return toArrayBuffer(value, ioRoot);
    }

    function boundInflateRawBytesAsync(source, expectedLength) {
      return inflateRawBytesAsync(source, expectedLength, ioRoot);
    }

    function MiniReadableStream(source) {
      this.chunks = [];
      this.closed = false;
      this.error = null;
      this.waiters = [];

      if (source && typeof source.start === 'function') {
        try {
          source.start({
            enqueue: this.enqueue.bind(this),
            close: this.close.bind(this),
            error: this.fail.bind(this),
          });
        } catch (error) {
          this.fail(error);
        }
      }
    }

    MiniReadableStream.from = function from(value) {
      var stream = new MiniReadableStream();
      stream.enqueue(boundToUint8Array(value));
      stream.close();
      return stream;
    };

    MiniReadableStream.prototype.enqueue = function enqueue(chunk) {
      this.chunks.push(boundToUint8Array(chunk));
      this.flushWaiters();
    };

    MiniReadableStream.prototype.close = function close() {
      this.closed = true;
      this.flushWaiters();
    };

    MiniReadableStream.prototype.fail = function fail(error) {
      this.error = error;
      this.closed = true;
      this.flushWaiters();
    };

    MiniReadableStream.prototype.flushWaiters = function flushWaiters() {
      var waiters = this.waiters.splice(0, this.waiters.length);
      for (var i = 0; i < waiters.length; i += 1) {
        waiters[i]();
      }
    };

    MiniReadableStream.prototype.getReader = function getReader() {
      var stream = this;
      var index = 0;
      function readChunk() {
        if (stream.error) {
          return Promise.reject(stream.error);
        }
        if (index < stream.chunks.length) {
          var value = stream.chunks[index];
          index += 1;
          return Promise.resolve({ value: value, done: false });
        }
        if (stream.closed) {
          return Promise.resolve({ value: undefined, done: true });
        }
        return new Promise(function wait(resolve, reject) {
          stream.waiters.push(function retry() {
            readChunk().then(resolve).catch(reject);
          });
        });
      }
      return {
        read: readChunk,
      };
    };

    MiniReadableStream.prototype.arrayBuffer = function arrayBuffer() {
      if (this.error) {
        return Promise.reject(this.error);
      }
      if (this.closed && this.chunks.length === 1) {
        return Promise.resolve(boundToArrayBuffer(this.chunks[0]));
      }
      if (this.closed && this.chunks.length === 0) {
        return Promise.resolve(new ArrayBuffer(0));
      }
      var reader = this.getReader();
      var chunks = [];
      function readNext() {
        return reader.read().then(function handle(result) {
          if (result.done) {
            return Promise.resolve();
          }
          chunks.push(boundToUint8Array(result.value));
          return readNext();
        });
      }
      return readNext().then(function done() {
        return concatChunksToArrayBuffer(chunks, ioRoot);
      });
    };

    function MiniResponse(body, init) {
      var initOptions = init || {};
      this.__godottsxMiniResponse = true;
      this.status = initOptions.status || 200;
      this.ok = this.status >= 200 && this.status < 300;
      this.url = initOptions.url || '';
      this.headers = initOptions.headers instanceof MiniHeaders
        ? initOptions.headers
        : new MiniHeaders(initOptions.headers || {});
      this._arrayBufferFactory = typeof initOptions.arrayBufferFactory === 'function'
        ? initOptions.arrayBufferFactory
        : null;
      this._body = body instanceof MiniReadableStream
        ? body
        : MiniReadableStream.from(body || new ArrayBuffer(0));
      this._cloned = false;
    }

    Object.defineProperty(MiniResponse.prototype, 'body', {
      get: function body() {
        return this._body;
      },
    });

    MiniResponse.prototype.arrayBuffer = function arrayBuffer() {
      var responseUrl = this.url;
      var response = this;
      if (this._arrayBufferFactory) {
        return Promise.resolve()
          .then(this._arrayBufferFactory)
          .then(function tagGeneratedBuffer(buffer) {
            var exact = boundToArrayBuffer(buffer);
            return onResponseArrayBuffer ? onResponseArrayBuffer(exact, responseUrl) : exact;
          });
      }
      return this._body.arrayBuffer().then(function finalizeBuffer(buffer) {
        if (!response._cloned && response._body && Array.isArray(response._body.chunks)) {
          response._body.chunks.length = 0;
        }
        return onResponseArrayBuffer ? onResponseArrayBuffer(buffer, responseUrl) : buffer;
      });
    };

    MiniResponse.prototype.clone = function clone() {
      this._cloned = true;
      var cloned = new MiniResponse(this._body, {
        status: this.status,
        url: this.url,
        headers: this.headers,
        arrayBufferFactory: this._arrayBufferFactory,
      });
      cloned._cloned = true;
      return cloned;
    };

    MiniResponse.prototype.abort = function abort() {
      if (onResponseAbort) {
        onResponseAbort(this.url);
      }
      return undefined;
    };

    return {
      MiniHeaders: MiniHeaders,
      MiniReadableStream: MiniReadableStream,
      MiniResponse: MiniResponse,
      isRawBufferLike: isRawBufferLike,
      isArrayBufferViewLike: isArrayBufferViewLike,
      toUint8Array: boundToUint8Array,
      toArrayBuffer: boundToArrayBuffer,
      createDeflateDecoder: createDeflateDecoder,
      inflateRawBytes: inflateRawBytes,
      inflateRawBytesAsync: boundInflateRawBytesAsync,
    };
  }

  var exportsObject = {
    createMiniGameBinaryIo: createMiniGameBinaryIo,
    MiniHeaders: MiniHeaders,
    isRawBufferLike: isRawBufferLike,
    isArrayBufferViewLike: isArrayBufferViewLike,
    toUint8Array: toUint8Array,
    toArrayBuffer: toArrayBuffer,
    createDeflateDecoder: createDeflateDecoder,
    inflateRawBytes: inflateRawBytes,
    inflateRawBytesAsync: inflateRawBytesAsync,
  };

  if (root && typeof root === 'object') {
    root.__godottsxSharedBinaryIo = exportsObject;
    if (root.GameGlobal && typeof root.GameGlobal === 'object') {
      root.GameGlobal.__godottsxSharedBinaryIo = exportsObject;
    }
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
