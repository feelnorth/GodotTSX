const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { PNG } = require("pngjs");
const {
  analyzeScreenshot,
} = require("./check-wechat-devtools-console-screenshot.cjs");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-shot-"));
const markerPath = path.join(tmpDir, "markers.png");
const directPath = path.join(tmpDir, "direct.png");

writeDevToolsLikePng(markerPath, ({ png }) => {
  fillRect(png, 50, 120, 260, 300, [14, 95, 85, 255]);
  fillRect(png, 226, 154, 54, 14, [38, 198, 188, 255]);
  fillRect(png, 44, 250, 34, 34, [242, 140, 24, 255]);
  fillRect(png, 44, 438, 120, 13, [244, 209, 61, 255]);
});

writeDevToolsLikePng(directPath, ({ png }) => {
  fillRect(png, 72, 145, 230, 270, [18, 98, 83, 255]);
  fillRect(png, 235, 180, 50, 20, [220, 235, 238, 255]);
  fillRect(png, 178, 260, 28, 28, [230, 120, 30, 255]);
});

const markerReport = analyzeScreenshot(markerPath, { visualMode: "markers" });
assert.strictEqual(markerReport.visualMarkerPresent, true);
assert.strictEqual(markerReport.directVisualPresent, false);

const directReport = analyzeScreenshot(directPath, { visualMode: "godot-direct" });
assert.strictEqual(directReport.yellowMarkerPixels, 0);
assert.strictEqual(directReport.directVisualPresent, true);
assert.strictEqual(directReport.status, "passed");

const strictMarkerAsDirect = analyzeScreenshot(markerPath, { visualMode: "godot-direct" });
assert.strictEqual(strictMarkerAsDirect.markerFallbackAccepted, false);
assert.strictEqual(strictMarkerAsDirect.directVisualPresent, false);
assert.strictEqual(strictMarkerAsDirect.status, "failed");

function writeDevToolsLikePng(filePath, draw) {
  const width = 1000;
  const height = 720;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [42, 42, 42, 255]);
  fillRect(png, 0, 0, width, 60, [32, 32, 32, 255]);
  fillRect(png, 360, 90, 560, 560, [245, 245, 245, 255]);
  draw({ png, width, height });
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function fillRect(png, x, y, width, height, rgba) {
  for (let yy = y; yy < y + height; yy += 1) {
    for (let xx = x; xx < x + width; xx += 1) {
      const offset = (yy * png.width + xx) * 4;
      png.data[offset] = rgba[0];
      png.data[offset + 1] = rgba[1];
      png.data[offset + 2] = rgba[2];
      png.data[offset + 3] = rgba[3];
    }
  }
}

console.log("DevTools screenshot analyzer regression passed.");
