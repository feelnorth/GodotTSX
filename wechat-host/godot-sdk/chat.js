(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function callWx(wx, apiName, payload) {
    if (!wx || typeof wx[apiName] !== 'function') {
      return fail('WX_API_UNAVAILABLE', 'wx API is unavailable: ' + apiName, { apiName: apiName });
    }
    try {
      return ok(wx[apiName](payload || {}));
    } catch (error) {
      return fail('WX_CHAT_API_FAILED', error && error.message ? error.message : String(error), error);
    }
  }

  function createChat(options) {
    var settings = options || {};
    var wx = settings.wx || {};

    return {
      isSupported: function () {
        return ok({
          joinVoIPChat: typeof wx.joinVoIPChat === 'function',
          exitVoIPChat: typeof wx.exitVoIPChat === 'function',
        });
      },
      joinVoIPChat: function (payload) {
        return callWx(wx, 'joinVoIPChat', payload);
      },
      exitVoIPChat: function (payload) {
        return callWx(wx, 'exitVoIPChat', payload);
      },
      updateVoIPChatMuteConfig: function (payload) {
        return callWx(wx, 'updateVoIPChatMuteConfig', payload);
      },
      onVoIPChatMembersChanged: function (listener) {
        return callWx(wx, 'onVoIPChatMembersChanged', listener);
      },
      offVoIPChatMembersChanged: function (listener) {
        return callWx(wx, 'offVoIPChatMembersChanged', listener);
      },
      onVoIPChatSpeakersChanged: function (listener) {
        return callWx(wx, 'onVoIPChatSpeakersChanged', listener);
      },
      offVoIPChatSpeakersChanged: function (listener) {
        return callWx(wx, 'offVoIPChatSpeakersChanged', listener);
      },
      onVoIPChatInterrupted: function (listener) {
        return callWx(wx, 'onVoIPChatInterrupted', listener);
      },
      offVoIPChatInterrupted: function (listener) {
        return callWx(wx, 'offVoIPChatInterrupted', listener);
      },
    };
  }

  var exportsObject = { createChat: createChat };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotChatModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
