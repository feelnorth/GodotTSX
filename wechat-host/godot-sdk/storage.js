(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createStorage(options) {
    var settings = options || {};
    var wx = settings.wx || {};

    function setJson(key, value) {
      if (!key) {
        return fail('INVALID_STORAGE_KEY', 'Storage key is required');
      }
      if (typeof wx.setStorageSync !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.setStorageSync is unavailable');
      }

      try {
        wx.setStorageSync(key, JSON.stringify(value));
        return ok(true);
      } catch (error) {
        return fail('STORAGE_SET_FAILED', error.message || String(error), error);
      }
    }

    function getJson(key) {
      if (!key) {
        return fail('INVALID_STORAGE_KEY', 'Storage key is required');
      }
      if (typeof wx.getStorageSync !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.getStorageSync is unavailable');
      }

      try {
        var raw = wx.getStorageSync(key);
        if (raw === undefined || raw === null || raw === '') {
          return ok(undefined);
        }
        return ok(typeof raw === 'string' ? JSON.parse(raw) : raw);
      } catch (error) {
        return fail('STORAGE_GET_FAILED', error.message || String(error), error);
      }
    }

    function remove(key) {
      if (!key) {
        return fail('INVALID_STORAGE_KEY', 'Storage key is required');
      }
      if (typeof wx.removeStorageSync !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.removeStorageSync is unavailable');
      }

      try {
        wx.removeStorageSync(key);
        return ok(true);
      } catch (error) {
        return fail('STORAGE_REMOVE_FAILED', error.message || String(error), error);
      }
    }

    return {
      setJson: setJson,
      getJson: getJson,
      remove: remove,
    };
  }

  var exportsObject = { createStorage: createStorage };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotStorageModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
