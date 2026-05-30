(function (root) {
  'use strict';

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

  var exportsObject = { normalizePath: normalizePath, safeKey: safeKey, clonePlain: clonePlain };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeMiniGameSharedUtil = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
