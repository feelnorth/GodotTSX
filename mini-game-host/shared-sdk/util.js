(function (root) {
  'use strict';

  function trimSlashes(value) {
    return String(value || '').replace(/^\/+|\/+$/g, '');
  }

  function normalizePath(value) {
    var raw = String(value || '').replace(/\\/g, '/');
    var prefix = '';
    var match = raw.match(/^([a-zA-Z]+:\/\/)(.*)$/);
    if (match) {
      prefix = match[1];
      raw = match[2];
    }
    var parts = [];
    raw.split('/').forEach(function (part) {
      if (!part || part === '.') {
        return;
      }
      if (part === '..') {
        parts.pop();
      } else {
        parts.push(part);
      }
    });
    return prefix + parts.join('/');
  }

  function safeKey(value) {
    return String(value || '').trim().replace(/[^A-Za-z0-9_.:-]+/g, '_').replace(/^_+|_+$/g, '');
  }

  function clonePlain(value) {
    if (value === undefined || value === null) {
      return value;
    }
    return JSON.parse(JSON.stringify(value));
  }

  function toNumber(value, fallback) {
    var number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function isPlainObject(value) {
    return Object.prototype.toString.call(value) === '[object Object]';
  }

  var exportsObject = {
    trimSlashes: trimSlashes,
    normalizePath: normalizePath,
    safeKey: safeKey,
    toNumber: toNumber,
    clonePlain: clonePlain,
    isPlainObject: isPlainObject,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeMiniGameSharedUtil = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
