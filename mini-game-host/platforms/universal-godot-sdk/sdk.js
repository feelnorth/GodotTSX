(function (root) {
  "use strict";

  function loadShared(fileName, globalName) {
    if (root[globalName]) {
      return root[globalName];
    }
    if (typeof require === "function") {
      var candidates = [
        "../mini-game-host/shared-sdk/" + fileName,
        "../../mini-game-host/shared-sdk/" + fileName,
        "../shared-sdk/" + fileName,
      ];
      for (var i = 0; i < candidates.length; i += 1) {
        try {
          return require(candidates[i]);
        } catch (_err) {
          // 尝试下一候选路径
        }
      }
    }
    throw new Error("缺少小游戏共享模块：" + fileName);
  }

  var response = loadShared("response.js", "__godottsxMiniGameSharedResponse");
  var contract = loadShared("platform-contract.js", "__godottsxMiniGamePlatformContract");

  function detectCapabilities(api) {
    return {
      lifecycle: Boolean(api && api.onShow && api.onHide),
      storage: Boolean(
        (api && api.setStorageSync && api.getStorageSync) ||
          (root && root.localStorage),
      ),
      touch: Boolean(api && api.onTouchStart),
      canvas: Boolean(api && api.createCanvas),
      audio: Boolean(api && (api.createInnerAudioContext || api.createWebAudioContext)),
      network: Boolean(api && (api.request || api.httpRequest)),
      downloadFile: Boolean(api && api.downloadFile),
      fileSystem: Boolean(api && api.getFileSystemManager),
      system: Boolean(api && api.getSystemInfoSync),
      subpackage: Boolean(api && api.loadSubpackage),
      ad: Boolean(api && api.createRewardedVideoAd),
      share: Boolean(api && api.shareAppMessage),
    };
  }

  function createPlatformStorage(api, spec) {
    var useObjectArgs = Boolean(spec && spec.objectStorageArgs);
    return {
      setJson: function (key, value) {
        try {
          var serialized = JSON.stringify(value);
          if (api && typeof api.setStorageSync === "function") {
            if (useObjectArgs) {
              api.setStorageSync({ key: String(key), data: serialized });
            } else {
              api.setStorageSync(String(key), serialized);
            }
            return response.ok(true);
          }
          if (root.localStorage && typeof root.localStorage.setItem === "function") {
            root.localStorage.setItem(String(key), serialized);
            return response.ok(true);
          }
          return response.fail("STORAGE_UNAVAILABLE", "当前小游戏宿主未提供同步存储接口");
        } catch (error) {
          return response.normalizeError(error, "STORAGE_SET_FAILED");
        }
      },
      getJson: function (key) {
        try {
          var raw = null;
          if (api && typeof api.getStorageSync === "function") {
            if (useObjectArgs) {
              var res = api.getStorageSync({ key: String(key) });
              raw = res && typeof res === "object" && "data" in res ? res.data : res;
            } else {
              raw = api.getStorageSync(String(key));
            }
          } else if (root.localStorage && typeof root.localStorage.getItem === "function") {
            raw = root.localStorage.getItem(String(key));
          } else {
            return response.fail("STORAGE_UNAVAILABLE", "当前小游戏宿主未提供同步存储接口");
          }
          return response.ok(typeof raw === "string" && raw.length > 0 ? JSON.parse(raw) : raw);
        } catch (error) {
          return response.normalizeError(error, "STORAGE_GET_FAILED");
        }
      },
      remove: function (key) {
        try {
          if (api && typeof api.removeStorageSync === "function") {
            if (useObjectArgs) {
              api.removeStorageSync({ key: String(key) });
            } else {
              api.removeStorageSync(String(key));
            }
            return response.ok(true);
          }
          if (root.localStorage && typeof root.localStorage.removeItem === "function") {
            root.localStorage.removeItem(String(key));
            return response.ok(true);
          }
          return response.fail("STORAGE_UNAVAILABLE", "当前小游戏宿主未提供同步存储删除接口");
        } catch (error) {
          return response.normalizeError(error, "STORAGE_REMOVE_FAILED");
        }
      },
    };
  }

  function createSubpackageLoader(api, spec) {
    return {
      load: function (subpackageName) {
        if (!api || typeof api.loadSubpackage !== "function") {
          return Promise.resolve(response.ok({ name: subpackageName, skipped: true }));
        }
        return new Promise(function (resolve, reject) {
          api.loadSubpackage({
            name: subpackageName,
            subpackage: subpackageName,
            success: function (res) {
              resolve(
                response.ok({
                  name: subpackageName,
                  errMsg: res && res.errMsg ? String(res.errMsg) : "ok",
                }),
              );
            },
            fail: function (err) {
              var msg =
                (err && (err.errMsg || err.errorMessage || err.message)) ||
                String(err || "未知分包加载错误");
              reject(new Error((spec && spec.displayName ? spec.displayName : "小游戏") + "加载分包失败（" + subpackageName + "）：" + msg));
            },
          });
        });
      },
    };
  }

  function createUniversalGodotMiniGameSdk(options) {
    var opts = options || {};
    var spec = opts.spec || root.__godottsxActivePlatformSpec || { id: "qq", apiNamespace: "qq", displayName: "QQ 小游戏" };
    var api = opts.api || root[spec.apiNamespace] || null;
    var capabilities = detectCapabilities(api);
    var snapshotRes = contract.createPlatformSnapshot({
      platformId: spec.id,
      apiNamespace: spec.apiNamespace,
      capabilities: capabilities,
    });
    return {
      version: "0.1.0",
      platformId: spec.id,
      family: spec.family || "minigame",
      apiNamespace: spec.apiNamespace,
      capabilities: capabilities,
      platformSnapshot: snapshotRes.value,
      validateContract: function () {
        return contract.validatePlatformSnapshot(snapshotRes.value);
      },
      storage: createPlatformStorage(api, spec),
      subpackages: createSubpackageLoader(api, spec),
      system: {
        getInfoSync: function () {
          if (api && typeof api.getSystemInfoSync === "function") {
            try {
              return response.ok(api.getSystemInfoSync() || {});
            } catch (err) {
              return response.normalizeError(err, "SYSTEM_INFO_FAILED");
            }
          }
          return response.ok({});
        },
      },
      fs: {
        getManager: function () {
          return api && typeof api.getFileSystemManager === "function"
            ? api.getFileSystemManager()
            : null;
        },
      },
    };
  }

  var exportsObject = {
    createUniversalGodotMiniGameSdk: createUniversalGodotMiniGameSdk,
    detectCapabilities: detectCapabilities,
    createPlatformStorage: createPlatformStorage,
    createSubpackageLoader: createSubpackageLoader,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxUniversalGodotSdkModule = exportsObject;
})(typeof globalThis !== "undefined" ? globalThis : this);
