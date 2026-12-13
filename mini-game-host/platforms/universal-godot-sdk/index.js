(function (root) {
  "use strict";

  var spec = root.__godottsxActivePlatformSpec || {
    id: "qq",
    apiNamespace: "qq",
    fallbackNamespaces: ["wx"],
  };
  var sdkModule =
    typeof require === "function"
      ? require("./sdk.js")
      : root.__godottsxUniversalGodotSdkModule;

  var api = root[spec.apiNamespace] || null;
  if (!api && Array.isArray(spec.fallbackNamespaces)) {
    for (var i = 0; i < spec.fallbackNamespaces.length; i += 1) {
      var fb = root[spec.fallbackNamespaces[i]];
      if (fb) {
        api = fb;
        break;
      }
    }
  }

  var sdk = sdkModule.createUniversalGodotMiniGameSdk({
    root: root,
    spec: spec,
    api: api,
  });

  root.__godottsxGodotSDK = sdk;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = sdk;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
