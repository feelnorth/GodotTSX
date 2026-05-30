(function (root) {
  'use strict';

  var STATUSES = Object.freeze(['已覆盖', '平台不支持但明确失败', 'Godot 替代实现', '未闭合']);

  function ok(value) { return { ok: true, value: value }; }
  function fail(code, message, detail) { return { ok: false, code: code, message: message, detail: detail }; }

  function createCapabilityRow(row) {
    var value = Object.assign({}, row || {});
    if (STATUSES.indexOf(value.status) < 0) {
      return fail('CAPABILITY_STATUS_INVALID', 'Capability status is invalid', value);
    }
    return ok(value);
  }

  function assertMatrixClosed(rows) {
    var openRows = (rows || []).filter(function (row) { return row && row.status === '未闭合'; });
    if (openRows.length > 0) {
      return fail('CAPABILITY_MATRIX_OPEN', 'Capability matrix still has open rows', openRows);
    }
    return ok(true);
  }

  var exportsObject = {
    STATUSES: STATUSES,
    createCapabilityRow: createCapabilityRow,
    assertMatrixClosed: assertMatrixClosed,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeMiniGameCapabilityMatrix = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
