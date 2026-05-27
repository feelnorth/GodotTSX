const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const unityCaptureScript = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "projects",
  "2_Basketball",
  "Assets",
  "Source",
  "BasketballDemo",
  "Editor",
  "BasketballReferenceFrameCapture.cs",
);
const unityCaptureMeta = `${unityCaptureScript}.meta`;
const godotCaptureScript = path.join(
  root,
  "godot-js-bridge-demo",
  "tools",
  "capture_basketball_editor_frame.gd",
);

assert.ok(fs.existsSync(unityCaptureScript), "Unity editor frame capture script must exist.");
assert.ok(fs.existsSync(unityCaptureMeta), "Unity editor frame capture script must have a .meta file.");
assert.ok(fs.existsSync(godotCaptureScript), "Godot editor frame capture script must exist.");

const unitySource = fs.readFileSync(unityCaptureScript, "utf8");
assert.match(unitySource, /public\s+static\s+class\s+BasketballReferenceFrameCapture/);
assert.match(unitySource, /MenuItem\("JsBradge\/Capture Basketball Reference Frame"\)/);
assert.match(unitySource, /CaptureBasketballFrame/);
assert.match(unitySource, /Assets\/Scenes\/BasketballDemo\.unity/);
assert.match(unitySource, /Environment\.GetEnvironmentVariable\("JSBRADGE_UNITY_FRAME_OUTPUT"\)/);
assert.match(unitySource, /InitializeOnLoadMethod/);
assert.match(unitySource, /SessionState\.SetBool\(PendingCaptureKey,\s*true\)/);
assert.match(unitySource, /SessionState\.GetBool\(PendingCaptureKey,\s*false\)/);
assert.match(unitySource, /SessionState\.SetString\(PendingOutputPathKey,/);
assert.match(unitySource, /ResumePendingCaptureAfterReload/);
assert.match(unitySource, /FrameWidth\s*=\s*960/);
assert.match(unitySource, /FrameHeight\s*=\s*600/);
assert.match(unitySource, /new\s+RenderTexture\(FrameWidth,\s*FrameHeight,\s*24/);
assert.match(unitySource, /ReadPixels/);
assert.match(unitySource, /WriteRenderingReport/);
assert.match(unitySource, /ExportBasketballRuntimeTexture/);
assert.match(unitySource, /JSBRADGE_UNITY_TEXTURE_OUTPUT/);
assert.match(unitySource, /importer\.isReadable\s*=\s*true/);
assert.match(unitySource, /GetPixels32/);
assert.match(unitySource, /Graphics\.Blit/);
assert.match(unitySource, /RenderSettings\.skybox/);
assert.match(unitySource, /AppendSkyboxMaterial/);
assert.match(unitySource, /"_SkyTint"/);
assert.match(unitySource, /"_GroundColor"/);
assert.match(unitySource, /"_Exposure"/);
assert.match(unitySource, /RenderSettings\.ambientProbe/);
assert.match(unitySource, /SphericalHarmonicsL2/);
assert.match(unitySource, /AppendAmbientProbeSamples/);
assert.match(unitySource, /ambientProbe\.Evaluate/);
assert.match(unitySource, /FindObjectsOfType<Renderer>/);
assert.match(unitySource, /AppendRendererReport/);
assert.match(unitySource, /sharedMaterials/);
assert.match(unitySource, /AssetDatabase\.GetAssetPath/);
assert.match(unitySource, /Path\.ChangeExtension\(framePath,\s*"\.rendering\.json"\)/);
assert.doesNotMatch(unitySource, /ScreenCapture\.CaptureScreenshot/);

const godotSource = fs.readFileSync(godotCaptureScript, "utf8");
assert.match(godotSource, /JSBRADGE_GODOT_FRAME_OUTPUT/);
assert.match(godotSource, /DisplayServer\.window_set_size\(Vector2i\(960,\s*600\)\)/);
assert.match(godotSource, /load\("res:\/\/scenes\/basketball\/basketball_demo\.tscn"\)/);
assert.match(godotSource, /root\.get_texture\(\)\.get_image\(\)/);
assert.match(godotSource, /save_png/);

console.log("Editor frame capture regression passed.");
