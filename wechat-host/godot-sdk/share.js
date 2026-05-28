(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createShare(options) {
    var wx = (options && options.wx) || {};

    function callWx(name, params) {
      if (typeof wx[name] !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.' + name + ' is unavailable');
      }

      try {
        return ok(wx[name](params || {}));
      } catch (error) {
        return fail('WX_' + name.toUpperCase() + '_FAILED', error.message || String(error), error);
      }
    }

    return {
      shareAppMessage: function (params) {
        return callWx('shareAppMessage', params);
      },
      showShareMenu: function (params) {
        return callWx('showShareMenu', params);
      },
    };
  }

  var exportsObject = { createShare: createShare };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotShareModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
