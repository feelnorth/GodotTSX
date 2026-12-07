(function (root) {
  'use strict';

  var STATUSES = Object.freeze(['真实实现', 'Godot 替代', '平台不支持明确失败', '方法表覆盖', '待实现']);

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
    var openRows = (rows || []).filter(function (row) { return row && row.status === '待实现'; });
    if (openRows.length > 0) {
      return fail('CAPABILITY_MATRIX_OPEN', 'Capability matrix still has open rows', openRows);
    }
    return ok(true);
  }

  function assertCommercialClosed(rows) {
    var openRows = (rows || []).filter(function (row) {
      return row && (row.status === '待实现' || row.status === '方法表覆盖');
    });
    if (openRows.length > 0) {
      var hasMissingImplementation = openRows.some(function (row) { return row.status === '待实现'; });
      return fail(
        hasMissingImplementation ? 'CAPABILITY_MATRIX_OPEN' : 'CAPABILITY_MATRIX_NOT_COMMERCIAL',
        'Capability matrix is not commercially closed',
        openRows
      );
    }
    return ok(true);
  }

  var exportsObject = {
    STATUSES: STATUSES,
    createCapabilityRow: createCapabilityRow,
    assertMatrixClosed: assertMatrixClosed,
    assertCommercialClosed: assertCommercialClosed,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxMiniGameCapabilityMatrix = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
