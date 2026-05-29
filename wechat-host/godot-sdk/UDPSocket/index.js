(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function callNative(nativeObject, methodName, payload) {
    if (!nativeObject || typeof nativeObject[methodName] !== 'function') {
      return fail('NATIVE_SOCKET_API_UNAVAILABLE', 'Native UDP socket API is unavailable: ' + methodName);
    }
    try {
      return ok(nativeObject[methodName](payload));
    } catch (error) {
      return fail('NATIVE_SOCKET_API_FAILED', error && error.message ? error.message : String(error), error);
    }
  }

  function wrapSocket(nativeSocket) {
    return {
      nativeObject: nativeSocket,
      bind: function (payload) { return callNative(nativeSocket, 'bind', payload); },
      send: function (payload) { return callNative(nativeSocket, 'send', payload); },
      close: function (payload) { return callNative(nativeSocket, 'close', payload); },
      onListening: function (listener) { return callNative(nativeSocket, 'onListening', listener); },
      offListening: function (listener) { return callNative(nativeSocket, 'offListening', listener); },
      onError: function (listener) { return callNative(nativeSocket, 'onError', listener); },
      offError: function (listener) { return callNative(nativeSocket, 'offError', listener); },
      onMessage: function (listener) { return callNative(nativeSocket, 'onMessage', listener); },
      offMessage: function (listener) { return callNative(nativeSocket, 'offMessage', listener); },
      onClose: function (listener) { return callNative(nativeSocket, 'onClose', listener); },
      offClose: function (listener) { return callNative(nativeSocket, 'offClose', listener); },
    };
  }

  function createUDPSocketModule(options) {
    var settings = options || {};
    var wx = settings.wx || {};

    return {
      isSupported: function () {
        return ok({ udpSocket: typeof wx.createUDPSocket === 'function' });
      },
      createUDPSocket: function () {
        if (typeof wx.createUDPSocket !== 'function') {
          return fail('WX_API_UNAVAILABLE', 'wx API is unavailable: createUDPSocket');
        }
        try {
          return ok(wrapSocket(wx.createUDPSocket()));
        } catch (error) {
          return fail('WX_UDP_SOCKET_CREATE_FAILED', error && error.message ? error.message : String(error), error);
        }
      },
    };
  }

  var exportsObject = { createUDPSocketModule: createUDPSocketModule };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotUDPSocketModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
