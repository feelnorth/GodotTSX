(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createFileInfoStore() {
    var entries = {};

    function normalizePath(path) {
      return String(path || '').replace(/\\/g, '/').trim();
    }

    function normalizeInfo(info) {
      var source = info || {};
      var path = normalizePath(source.path || source.localPath || source.url);
      if (!path) {
        return fail('INVALID_FILE_INFO_PATH', 'File info path is required');
      }

      var normalized = Object.assign({}, source, {
        path: path,
        cacheKey: source.cacheKey || createCacheKey(source),
      });

      if (source.size !== undefined && source.size !== null) {
        normalized.size = Number(source.size);
      }
      if (source.sha256) {
        normalized.sha256 = String(source.sha256).toLowerCase();
      }

      return ok(normalized);
    }

    function add(info) {
      var normalized = normalizeInfo(info);
      if (!normalized.ok) {
        return normalized;
      }
      entries[normalized.value.path] = normalized.value;
      return ok(Object.assign({}, normalized.value));
    }

    function modify(path, patch) {
      var current = entries[normalizePath(path)];
      if (!current) {
        return fail('FILE_INFO_MISSING', 'File info does not exist', { path: path });
      }
      return add(Object.assign({}, current, patch || {}, { path: current.path }));
    }

    function remove(path) {
      delete entries[normalizePath(path)];
      return ok(undefined);
    }

    function get(path) {
      var entry = entries[normalizePath(path)];
      if (!entry) {
        return fail('FILE_INFO_MISSING', 'File info does not exist', { path: path });
      }
      return ok(Object.assign({}, entry));
    }

    function list() {
      return ok(Object.keys(entries).sort().map(function (path) {
        return Object.assign({}, entries[path]);
      }));
    }

    function createCacheKey(info) {
      var source = info || {};
      var path = normalizePath(source.path || source.localPath || source.url || 'resource');
      var basename = path.split('/').filter(Boolean).pop() || 'resource';
      var hashPart = source.sha256 ? String(source.sha256).slice(0, 16) : stableHash(path).slice(0, 16);
      return sanitizeKey(basename + ':' + hashPart);
    }

    function verifyFileInfo(pathOrInfo, data) {
      var info = typeof pathOrInfo === 'string' ? get(pathOrInfo) : normalizeInfo(pathOrInfo);
      if (!info.ok) {
        return info;
      }

      var bytes = toBytes(data);
      var expectedSize = info.value.size;
      if (Number.isFinite(expectedSize) && bytes.length !== expectedSize) {
        return fail('FILE_INFO_SIZE_MISMATCH', 'File size mismatch', {
          path: info.value.path,
          expected: expectedSize,
          actual: bytes.length,
        });
      }

      var actualSha256 = sha256(bytes);
      if (info.value.sha256 && actualSha256 !== info.value.sha256) {
        return fail('FILE_INFO_HASH_MISMATCH', 'File sha256 mismatch', {
          path: info.value.path,
          expected: info.value.sha256,
          actual: actualSha256,
        });
      }

      var verified = Object.assign({}, info.value, {
        size: bytes.length,
        sha256: actualSha256,
        verified: true,
      });
      entries[verified.path] = verified;
      return ok(Object.assign({}, verified));
    }

    return {
      add: add,
      modify: modify,
      remove: remove,
      get: get,
      list: list,
      createCacheKey: createCacheKey,
      verifyFileInfo: verifyFileInfo,
    };
  }

  function sanitizeKey(value) {
    return String(value || '').replace(/[^a-zA-Z0-9._:-]/g, '_');
  }

  function stableHash(value) {
    return sha256(stringToBytes(String(value || '')));
  }

  function toBytes(data) {
    if (data === undefined || data === null) {
      return [];
    }
    if (typeof data === 'string') {
      return stringToBytes(data);
    }
    var rawTag = typeof data === 'object' ? Object.prototype.toString.call(data) : '';
    if (
      (typeof ArrayBuffer !== 'undefined' && data instanceof ArrayBuffer) ||
      rawTag === '[object ArrayBuffer]' ||
      rawTag === '[object SharedArrayBuffer]'
    ) {
      return Array.prototype.slice.call(new Uint8Array(data));
    }
    if (
      (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView && ArrayBuffer.isView(data)) ||
      (data && typeof data === 'object' && data.buffer && typeof data.byteLength === 'number')
    ) {
      return Array.prototype.slice.call(new Uint8Array(data.buffer, data.byteOffset || 0, data.byteLength));
    }
    if (typeof data.length === 'number') {
      return Array.prototype.slice.call(data).map(function (value) {
        return value & 255;
      });
    }
    return stringToBytes(String(data));
  }

  function stringToBytes(value) {
    var text = String(value || '');
    var bytes = [];
    for (var i = 0; i < text.length; i += 1) {
      var code = text.charCodeAt(i);
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
        var next = text.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          var point = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
          bytes.push(
            0xf0 | (point >> 18),
            0x80 | ((point >> 12) & 0x3f),
            0x80 | ((point >> 6) & 0x3f),
            0x80 | (point & 0x3f),
          );
          i += 1;
        }
      } else {
        bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    }
    return bytes;
  }

  function sha256(input) {
    var bytes = toBytes(input);
    var h0 = 0x6a09e667;
    var h1 = 0xbb67ae85;
    var h2 = 0x3c6ef372;
    var h3 = 0xa54ff53a;
    var h4 = 0x510e527f;
    var h5 = 0x9b05688c;
    var h6 = 0x1f83d9ab;
    var h7 = 0x5be0cd19;
    var k = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];

    var bitLength = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) {
      bytes.push(0);
    }
    var high = Math.floor(bitLength / 0x100000000);
    var low = bitLength >>> 0;
    bytes.push((high >>> 24) & 255, (high >>> 16) & 255, (high >>> 8) & 255, high & 255);
    bytes.push((low >>> 24) & 255, (low >>> 16) & 255, (low >>> 8) & 255, low & 255);

    for (var chunk = 0; chunk < bytes.length; chunk += 64) {
      var w = new Array(64);
      for (var i = 0; i < 16; i += 1) {
        var offset = chunk + i * 4;
        w[i] = ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
      }
      for (var j = 16; j < 64; j += 1) {
        var s0 = rotateRight(w[j - 15], 7) ^ rotateRight(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        var s1 = rotateRight(w[j - 2], 17) ^ rotateRight(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w[j] = add32(w[j - 16], s0, w[j - 7], s1);
      }

      var a = h0;
      var b = h1;
      var c = h2;
      var d = h3;
      var e = h4;
      var f = h5;
      var g = h6;
      var h = h7;

      for (var round = 0; round < 64; round += 1) {
        var s1Round = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
        var ch = (e & f) ^ ((~e) & g);
        var temp1 = add32(h, s1Round, ch, k[round], w[round]);
        var s0Round = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = add32(s0Round, maj);
        h = g;
        g = f;
        f = e;
        e = add32(d, temp1);
        d = c;
        c = b;
        b = a;
        a = add32(temp1, temp2);
      }

      h0 = add32(h0, a);
      h1 = add32(h1, b);
      h2 = add32(h2, c);
      h3 = add32(h3, d);
      h4 = add32(h4, e);
      h5 = add32(h5, f);
      h6 = add32(h6, g);
      h7 = add32(h7, h);
    }

    return [h0, h1, h2, h3, h4, h5, h6, h7].map(hex32).join('');
  }

  function rotateRight(value, bits) {
    return (value >>> bits) | (value << (32 - bits));
  }

  function add32() {
    var result = 0;
    for (var i = 0; i < arguments.length; i += 1) {
      result = (result + (arguments[i] >>> 0)) >>> 0;
    }
    return result;
  }

  function hex32(value) {
    return ('00000000' + (value >>> 0).toString(16)).slice(-8);
  }

  var exportsObject = {
    createFileInfoStore: createFileInfoStore,
    sha256: sha256,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__godottsxGodotFileInfoModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
