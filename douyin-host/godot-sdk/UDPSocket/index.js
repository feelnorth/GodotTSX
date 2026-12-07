(function (root) {
  'use strict';

  var response = loadShared('response.js', '__godottsxMiniGameSharedResponse');

  function loadShared(fileName, globalName) {
    if (root[globalName]) return root[globalName];
    if (typeof require === 'function') {
      var candidates = ['../../../mini-game-host/shared-sdk/' + fileName, '../../mini-game-host/shared-sdk/' + fileName];
      for (var i = 0; i < candidates.length; i += 1) {
        try { return require(candidates[i]); } catch (_) {}
      }
    }
    throw new Error('Shared mini-game module is unavailable: ' + fileName);
  }

  function wrapSocket(socket) {
    return {
      nativeSocket: socket,
      bind: function (port) { return call(socket, 'bind', port); },
      send: function (payload) { return call(socket, 'send', payload || {}); },
      close: function () { return call(socket, 'close'); },
      onMessage: function (handler) { return on(socket, 'onMessage', 'offMessage', handler); },
      offMessage: function (handler) { return call(socket, 'offMessage', handler); },
    };
  }

  function on(socket, onName, offName, handler) {
    if (typeof handler !== 'function') return response.fail('INVALID_EVENT_LISTENER', 'Listener is required');
    if (!socket || typeof socket[onName] !== 'function') return response.unavailable('udpSocket.' + onName);
    try {
      socket[onName](handler);
      return response.ok(function unsubscribe() {
        if (typeof socket[offName] === 'function') socket[offName](handler);
      });
    } catch (error) {
      return response.normalizeError(error, 'UDP_SOCKET_FAILED');
    }
  }

  function call(socket, method, payload) {
    if (!socket || typeof socket[method] !== 'function') return response.unavailable('udpSocket.' + method);
    try { return response.ok(socket[method](payload)); } catch (error) { return response.normalizeError(error, 'UDP_SOCKET_FAILED'); }
  }

  function createUDPSocketModule(options) {
    var tt = (options || {}).tt || {};
    return {
      createUDPSocket: function () {
        if (typeof tt.createUDPSocket !== 'function') return response.unavailable('createUDPSocket');
        try { return response.ok(wrapSocket(tt.createUDPSocket())); } catch (error) { return response.normalizeError(error, 'UDP_SOCKET_CREATE_FAILED'); }
      },
    };
  }

  var exportsObject = { createUDPSocketModule: createUDPSocketModule };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__godottsxGodotDouyinUDPSocketModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
