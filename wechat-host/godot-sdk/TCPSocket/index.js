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
      return fail('NATIVE_SOCKET_API_UNAVAILABLE', 'Native TCP socket API is unavailable: ' + methodName);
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
      connect: function (payload) { return callNative(nativeSocket, 'connect', payload); },
      write: function (payload) { return callNative(nativeSocket, 'write', payload); },
      close: function (payload) { return callNative(nativeSocket, 'close', payload); },
      onConnect: function (listener) { return callNative(nativeSocket, 'onConnect', listener); },
      offConnect: function (listener) { return callNative(nativeSocket, 'offConnect', listener); },
      onError: function (listener) { return callNative(nativeSocket, 'onError', listener); },
      offError: function (listener) { return callNative(nativeSocket, 'offError', listener); },
      onMessage: function (listener) { return callNative(nativeSocket, 'onMessage', listener); },
      offMessage: function (listener) { return callNative(nativeSocket, 'offMessage', listener); },
      onClose: function (listener) { return callNative(nativeSocket, 'onClose', listener); },
      offClose: function (listener) { return callNative(nativeSocket, 'offClose', listener); },
    };
  }

  function createTCPSocketModule(options) {
    var settings = options || {};
    var wx = settings.wx || {};

    return {
      isSupported: function () {
        return ok({ tcpSocket: typeof wx.createTCPSocket === 'function' });
      },
      createTCPSocket: function () {
        if (typeof wx.createTCPSocket !== 'function') {
          return fail('WX_API_UNAVAILABLE', 'wx API is unavailable: createTCPSocket');
        }
        try {
          return ok(wrapSocket(wx.createTCPSocket()));
        } catch (error) {
          return fail('WX_TCP_SOCKET_CREATE_FAILED', error && error.message ? error.message : String(error), error);
        }
      },
    };
  }

  var exportsObject = { createTCPSocketModule: createTCPSocketModule };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotTCPSocketModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
