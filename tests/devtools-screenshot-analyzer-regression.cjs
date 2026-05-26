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
const phoneDirectPath = path.join(tmpDir, "phone-direct.png");
const phoneCommercialBasketballPath = path.join(tmpDir, "phone-commercial-basketball.png");
const decoratedDirectPath = path.join(tmpDir, "decorated-direct.png");
const genericGreenPanelPath = path.join(tmpDir, "generic-green-panel.png");
const godotPlainBasketballPath = path.join(tmpDir, "godot-plain-basketball.png");
const godotUnityImportedBasketballPath = path.join(tmpDir, "godot-unity-imported-basketball.png");
const godotUnityBrightImportedBasketballPath = path.join(tmpDir, "godot-unity-bright-imported-basketball.png");
const godotUnityMutedImportedBasketballPath = path.join(tmpDir, "godot-unity-muted-imported-basketball.png");
const flatNoSeamFallbackPath = path.join(tmpDir, "flat-no-seam-fallback.png");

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

writePhoneGamePng(phoneDirectPath);
writePhoneCommercialBasketballPng(phoneCommercialBasketballPath);
writeDecoratedDirectLikePng(decoratedDirectPath);
writeGenericGreenPanelPng(genericGreenPanelPath);
writeGodotPlainBasketballPng(godotPlainBasketballPath);
writeGodotUnityImportedBasketballPng(godotUnityImportedBasketballPath);
writeGodotUnityBrightImportedBasketballPng(godotUnityBrightImportedBasketballPath);
writeGodotUnityMutedImportedBasketballPng(godotUnityMutedImportedBasketballPath);
writeFlatNoSeamFallbackPng(flatNoSeamFallbackPath);

const markerReport = analyzeScreenshot(markerPath, { visualMode: "markers" });
assert.strictEqual(markerReport.visualMarkerPresent, true);
assert.strictEqual(markerReport.directVisualPresent, false);
assert.strictEqual(markerReport.markerFallbackAccepted, true);

const defaultMarkerReport = analyzeScreenshot(markerPath, { visualMode: "default" });
assert.strictEqual(defaultMarkerReport.visualMarkerPresent, true);
assert.strictEqual(defaultMarkerReport.markerFallbackAccepted, true);

const directReport = analyzeScreenshot(directPath, { visualMode: "godot-direct" });
assert.strictEqual(directReport.yellowMarkerPixels, 0);
assert.strictEqual(directReport.directVisualPresent, true);
assert.strictEqual(directReport.status, "passed");

const strictMarkerAsDirect = analyzeScreenshot(markerPath, { visualMode: "godot-direct" });
assert.strictEqual(strictMarkerAsDirect.markerFallbackAccepted, false);
assert.strictEqual(strictMarkerAsDirect.directVisualPresent, false);
assert.strictEqual(strictMarkerAsDirect.status, "failed");

const phoneDirectDefaultReport = analyzeScreenshot(phoneDirectPath, { visualMode: "godot-direct" });
assert.strictEqual(phoneDirectDefaultReport.looksLikeDevToolsWindow, false);
assert.strictEqual(phoneDirectDefaultReport.directVisualPresent, true);
assert.strictEqual(phoneDirectDefaultReport.status, "failed");

const phoneDirectDeviceEvidenceReport = analyzeScreenshot(phoneDirectPath, {
  visualMode: "godot-direct",
  requireDevToolsWindow: false,
});
assert.strictEqual(phoneDirectDeviceEvidenceReport.requireDevToolsWindow, false);
assert.strictEqual(phoneDirectDeviceEvidenceReport.looksLikeDevToolsWindow, false);
assert.strictEqual(phoneDirectDeviceEvidenceReport.directVisualPresent, true);
assert.strictEqual(phoneDirectDeviceEvidenceReport.status, "passed");

const phoneDirectAsCommercialBasketballReport = analyzeScreenshot(phoneDirectPath, {
  visualMode: "godot-basketball-commercial",
  requireDevToolsWindow: false,
});
assert.strictEqual(
  phoneDirectAsCommercialBasketballReport.godotBasketballScenePresent,
  false,
  "godotBasketballScenePresent should reject old direct screenshots in commercial mode",
);
assert.strictEqual(phoneDirectAsCommercialBasketballReport.status, "failed");

const commercialBasketballReport = analyzeScreenshot(phoneCommercialBasketballPath, {
  visualMode: "godot-basketball-commercial",
  requireDevToolsWindow: false,
});
assert.strictEqual(
  commercialBasketballReport.godotBasketballScenePresent,
  true,
  "godotBasketballScenePresent should be true for commercial basketball screenshots",
);
assert.strictEqual(commercialBasketballReport.directVisualPresent, false);
assert.strictEqual(commercialBasketballReport.markerFallbackAccepted, false);
assert.strictEqual(commercialBasketballReport.status, "passed");

const godotPlainBasketballReport = analyzeScreenshot(godotPlainBasketballPath, {
  visualMode: "godot-basketball-commercial",
  requireDevToolsWindow: false,
});
assert.strictEqual(
  godotPlainBasketballReport.godotBasketballScenePresent,
  true,
  "godotBasketballScenePresent should accept pure orange ball plus white stand/backboard without seams or red hoop",
);
assert.strictEqual(godotPlainBasketballReport.commercialBallSeamRegionPresent, false);
assert.strictEqual(godotPlainBasketballReport.commercialHoopPixels, 0);
assert.strictEqual(godotPlainBasketballReport.markerFallbackAccepted, false);
assert.strictEqual(godotPlainBasketballReport.status, "passed");

const godotUnityImportedBasketballReport = analyzeScreenshot(godotUnityImportedBasketballPath, {
  visualMode: "godot-basketball-commercial",
});
assert.strictEqual(
  godotUnityImportedBasketballReport.godotBasketballScenePresent,
  true,
  "godotBasketballScenePresent should accept the Unity-imported blue-sky dark-court basketball scene",
);
assert.strictEqual(godotUnityImportedBasketballReport.godotUnityImportedScenePresent, true);
assert.strictEqual(godotUnityImportedBasketballReport.markerFallbackAccepted, false);
assert.strictEqual(godotUnityImportedBasketballReport.status, "passed");

const godotUnityBrightImportedBasketballReport = analyzeScreenshot(godotUnityBrightImportedBasketballPath, {
  visualMode: "godot-basketball-commercial",
});
assert.strictEqual(
  godotUnityBrightImportedBasketballReport.godotBasketballScenePresent,
  true,
  "godotBasketballScenePresent should accept the Unity-imported bright skybox basketball scene",
);
assert.strictEqual(godotUnityBrightImportedBasketballReport.godotUnityImportedScenePresent, true);
assert.strictEqual(godotUnityBrightImportedBasketballReport.markerFallbackAccepted, false);
assert.strictEqual(godotUnityBrightImportedBasketballReport.status, "passed");

const godotUnityMutedImportedBasketballReport = analyzeScreenshot(godotUnityMutedImportedBasketballPath, {
  visualMode: "godot-basketball-commercial",
});
assert.strictEqual(
  godotUnityMutedImportedBasketballReport.godotBasketballScenePresent,
  true,
  "godotBasketballScenePresent should accept the Unity-imported muted blue/brown court render from Godot WebGL",
);
assert.strictEqual(godotUnityMutedImportedBasketballReport.godotUnityImportedScenePresent, true);
assert.strictEqual(godotUnityMutedImportedBasketballReport.markerFallbackAccepted, false);
assert.strictEqual(godotUnityMutedImportedBasketballReport.status, "passed");

const markerAsCommercialBasketballReport = analyzeScreenshot(markerPath, {
  visualMode: "godot-basketball-commercial",
});
assert.strictEqual(
  markerAsCommercialBasketballReport.godotBasketballScenePresent,
  false,
  "godotBasketballScenePresent should reject marker fallback screenshots",
);
assert.strictEqual(markerAsCommercialBasketballReport.markerFallbackAccepted, false);
assert.strictEqual(markerAsCommercialBasketballReport.status, "failed");

const decoratedDirectAsCommercialBasketballReport = analyzeScreenshot(decoratedDirectPath, {
  visualMode: "godot-basketball-commercial",
});
assert.strictEqual(
  decoratedDirectAsCommercialBasketballReport.godotBasketballScenePresent,
  false,
  "godotBasketballScenePresent should reject direct-like screenshots with white/red/orange decoration",
);
assert.strictEqual(decoratedDirectAsCommercialBasketballReport.status, "failed");

const genericGreenPanelReport = analyzeScreenshot(genericGreenPanelPath, {
  visualMode: "godot-basketball-commercial",
});
assert.strictEqual(
  genericGreenPanelReport.godotBasketballScenePresent,
  false,
  "godotBasketballScenePresent should reject generic green UI panels with white/red/orange blocks",
);
assert.strictEqual(genericGreenPanelReport.status, "failed");

const flatNoSeamFallbackReport = analyzeScreenshot(flatNoSeamFallbackPath, {
  visualMode: "godot-basketball-commercial",
  requireDevToolsWindow: false,
});
assert.strictEqual(
  flatNoSeamFallbackReport.godotBasketballScenePresent,
  false,
  "godotBasketballScenePresent should reject flat no-seam fallback art without court/backboard/ball spatial geometry",
);
assert.strictEqual(flatNoSeamFallbackReport.status, "failed");

assert.throws(
  () => analyzeScreenshot(markerPath, { visualMode: "surprise-me" }),
  /Invalid WECHAT_DEVTOOLS_VISUAL_MODE/,
);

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

function writePhoneGamePng(filePath) {
  const width = 390;
  const height = 844;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [18, 98, 83, 255]);
  fillRect(png, 90, 145, 38, 18, [220, 235, 238, 255]);
  fillRect(png, 70, 220, 22, 22, [230, 120, 30, 255]);
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function writePhoneCommercialBasketballPng(filePath) {
  const width = 390;
  const height = 844;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [12, 18, 24, 255]);
  fillRect(png, 38, 180, 315, 445, [28, 102, 82, 255]);
  fillRect(png, 72, 118, 54, 58, [218, 228, 232, 255]);
  fillRect(png, 76, 174, 48, 16, [224, 82, 34, 255]);
  fillCircle(png, 95, 447, 27, [222, 90, 32, 255]);
  fillRect(png, 92, 420, 6, 54, [112, 58, 28, 255]);
  fillRect(png, 68, 444, 54, 6, [112, 58, 28, 255]);
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function writeDecoratedDirectLikePng(filePath) {
  writeDevToolsLikePng(filePath, ({ png }) => {
    fillRect(png, 72, 145, 230, 270, [18, 98, 83, 255]);
    fillRect(png, 235, 180, 50, 20, [220, 235, 238, 255]);
    fillRect(png, 178, 260, 28, 28, [230, 120, 30, 255]);
    fillRect(png, 80, 175, 58, 46, [218, 228, 232, 255]);
    fillRect(png, 84, 220, 52, 14, [224, 82, 34, 255]);
    fillRect(png, 82, 350, 42, 42, [222, 90, 32, 255]);
  });
}

function writeGenericGreenPanelPng(filePath) {
  writeDevToolsLikePng(filePath, ({ png }) => {
    fillRect(png, 44, 130, 255, 420, [26, 106, 86, 255]);
    fillRect(png, 70, 150, 66, 54, [218, 228, 232, 255]);
    fillRect(png, 76, 218, 58, 16, [224, 82, 34, 255]);
    fillRect(png, 78, 360, 60, 60, [222, 90, 32, 255]);
    fillRect(png, 105, 360, 6, 60, [112, 58, 28, 255]);
  });
}

function writeGodotPlainBasketballPng(filePath) {
  const width = 390;
  const height = 844;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [13, 19, 25, 255]);
  fillRect(png, 34, 190, 320, 455, [27, 103, 84, 255]);
  fillRect(png, 75, 118, 58, 44, [230, 236, 238, 255]);
  fillRect(png, 98, 158, 10, 95, [226, 232, 235, 255]);
  fillRect(png, 85, 248, 36, 9, [224, 231, 234, 255]);
  fillCircleWithEdge(png, 103, 454, 29, [224, 95, 31, 255], [237, 130, 48, 255]);
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function writeGodotUnityImportedBasketballPng(filePath) {
  writeDevToolsLikePng(filePath, ({ png }) => {
    fillRect(png, 30, 120, 390, 160, [55, 78, 122, 255]);
    fillRect(png, 128, 210, 250, 150, [5, 8, 12, 255]);
    fillRect(png, 190, 185, 42, 120, [8, 10, 14, 255]);
    fillRect(png, 82, 260, 280, 110, [7, 9, 13, 255]);
  });
}

function writeGodotUnityBrightImportedBasketballPng(filePath) {
  writeDevToolsLikePng(filePath, ({ png }) => {
    fillRect(png, 30, 120, 390, 160, [95, 88, 84, 255]);
    fillRect(png, 120, 235, 295, 160, [244, 192, 148, 255]);
    fillRect(png, 108, 210, 285, 56, [76, 147, 184, 255]);
    fillRect(png, 62, 180, 78, 70, [215, 231, 238, 255]);
    fillRect(png, 70, 250, 190, 12, [236, 240, 242, 255]);
  });
}

function writeGodotUnityMutedImportedBasketballPng(filePath) {
  writeDevToolsLikePng(filePath, ({ png }) => {
    fillRect(png, 30, 120, 390, 165, [55, 78, 122, 255]);
    fillRect(png, 96, 230, 305, 145, [35, 76, 118, 255]);
    fillRect(png, 122, 260, 225, 105, [105, 88, 78, 255]);
    fillRect(png, 135, 248, 170, 5, [125, 165, 205, 255]);
    fillRect(png, 185, 282, 5, 76, [125, 165, 205, 255]);
    fillRect(png, 240, 202, 46, 22, [160, 170, 180, 255]);
    fillRect(png, 245, 224, 34, 5, [120, 145, 180, 255]);
  });
}

function writeFlatNoSeamFallbackPng(filePath) {
  writeDevToolsLikePng(filePath, ({ png }) => {
    fillRect(png, 44, 130, 255, 420, [26, 106, 86, 255]);
    fillRect(png, 70, 150, 66, 54, [218, 228, 232, 255]);
    fillRect(png, 78, 360, 60, 60, [222, 90, 32, 255]);
  });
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

function fillCircle(png, centerX, centerY, radius, rgba) {
  const radiusSquared = radius * radius;
  for (let yy = centerY - radius; yy <= centerY + radius; yy += 1) {
    for (let xx = centerX - radius; xx <= centerX + radius; xx += 1) {
      if ((xx - centerX) ** 2 + (yy - centerY) ** 2 > radiusSquared) {
        continue;
      }
      const offset = (yy * png.width + xx) * 4;
      png.data[offset] = rgba[0];
      png.data[offset + 1] = rgba[1];
      png.data[offset + 2] = rgba[2];
      png.data[offset + 3] = rgba[3];
    }
  }
}

function fillCircleWithEdge(png, centerX, centerY, radius, rgba, edgeRgba) {
  const radiusSquared = radius * radius;
  const innerRadiusSquared = (radius - 2) * (radius - 2);
  for (let yy = centerY - radius; yy <= centerY + radius; yy += 1) {
    for (let xx = centerX - radius; xx <= centerX + radius; xx += 1) {
      const distanceSquared = (xx - centerX) ** 2 + (yy - centerY) ** 2;
      if (distanceSquared > radiusSquared) {
        continue;
      }
      const color = distanceSquared >= innerRadiusSquared ? edgeRgba : rgba;
      const offset = (yy * png.width + xx) * 4;
      png.data[offset] = color[0];
      png.data[offset + 1] = color[1];
      png.data[offset + 2] = color[2];
      png.data[offset + 3] = color[3];
    }
  }
}

console.log("DevTools screenshot analyzer regression passed.");
