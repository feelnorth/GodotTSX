const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");
const { PNG } = require("pngjs");

const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, ".generated-checks");
const screenshotPath =
  process.env.WECHAT_DEVTOOLS_SCREENSHOT_PATH ||
  path.join(outputDir, "wechat-devtools-console-screenshot.png");
const reportPath =
  process.env.WECHAT_DEVTOOLS_SCREENSHOT_REPORT ||
  path.join(outputDir, "wechat-devtools-console-screenshot.json");
const defaultConsoleDarkRedThreshold = 500;
const defaultVisualMarkerThreshold = 80;
// Commercial mode accepts real Godot basketball renders by component geometry;
// hoop color and ball seams are diagnostic evidence, not required markers.
const commercialBasketballThresholds = {
  courtAreaMultiplier: 8,
  structureAreaMultiplier: 1,
  ballAreaDivisor: 2,
  hoopAreaDivisor: 2,
  seamAreaDivisor: 4,
  minBallDiameterPixels: 18,
};

function main() {
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  removeStaleArtifact(screenshotPath);
  removeStaleArtifact(reportPath);
  resolveVisualMode();

  try {
    captureVisibleDevToolsWindow(screenshotPath);
  } catch (error) {
    const report = {
      status: "failed",
      phase: "capture",
      screenshotPath,
      error: error && error.message ? error.message : String(error),
      generatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    throw error;
  }

  const report = analyzeScreenshot(screenshotPath);
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  assert.ok(
    report.looksLikeDevToolsWindow,
    `Screenshot does not look like a real WeChat DevTools window. whiteRatio=${report.whiteRatio}, darkUiPixels=${report.darkUiPixels}, size=${report.width}x${report.height}. Screenshot: ${screenshotPath}`,
  );

  assert.ok(
    report.consoleDarkRedPixels <= report.threshold,
    `WeChat DevTools Console appears to contain red error output: ${report.consoleDarkRedPixels} dark-red pixel(s), threshold ${report.threshold}. Screenshot: ${screenshotPath}`,
  );

  if (report.visualMode === "godot-direct") {
    assert.ok(
      report.directVisualPresent,
      `WeChat simulator does not show the direct Godot renderer output. orangeMarkerPixels=${report.orangeMarkerPixels}, lightCyanDirectPixels=${report.lightCyanDirectPixels}, courtFieldDirectPixels=${report.courtFieldDirectPixels}, yellowMarkerPixels=${report.yellowMarkerPixels}, threshold=${report.visualMarkerThreshold}. Screenshot: ${screenshotPath}`,
    );
  } else if (report.visualMode === "godot-basketball-commercial") {
    assert.ok(
      report.godotBasketballScenePresent,
      `WeChat simulator does not show the commercial basketball scene. court=${report.commercialCourtPixels}, backboard=${report.commercialBackboardPixels}, hoop=${report.commercialHoopPixels}, ball=${report.commercialBallPixels}, seams=${report.commercialBallSeamPixels}, geometry=${report.commercialBasketballGeometryPresent}, seamRegion=${report.commercialBallSeamRegionPresent}, threshold=${report.visualMarkerThreshold}. Screenshot: ${screenshotPath}`,
    );
  } else if (report.requireVisualMarkers) {
    assert.ok(
      report.visualMarkerPresent,
      `WeChat simulator does not show the JS-driven Godot visual markers. orange=${report.orangeMarkerPixels}, cyan=${report.cyanMarkerPixels}, yellow=${report.yellowMarkerPixels}, threshold=${report.visualMarkerThreshold}. Screenshot: ${screenshotPath}`,
    );
  }

  console.log(
    `WeChat DevTools screenshot passed: ${report.consoleDarkRedPixels} dark-red pixel(s), visual mode ${report.visualMode}, visual ${summarizeVisualGate(report)}, screenshot ${screenshotPath}`,
  );
}

function summarizeVisualGate(report) {
  if (report.visualMode === "godot-direct") {
    return report.directVisualPresent ? "direct-present" : "direct-missing";
  }
  if (report.visualMode === "godot-basketball-commercial") {
    return `basketball=${report.godotBasketballScenePresent ? "present" : "missing"} court=${report.commercialCourtPixels} backboard=${report.commercialBackboardPixels} hoop=${report.commercialHoopPixels} ball=${report.commercialBallPixels} seams=${report.commercialBallSeamPixels}`;
  }
  return report.visualMarkerPresent ? "markers-present" : "markers-not-required";
}

function removeStaleArtifact(filePath) {
  try {
    fs.rmSync(filePath, { force: true });
  } catch {
    // Stale reports must not mask the current capture result.
  }
}

function captureVisibleDevToolsWindow(outputPath) {
  const script = String.raw`
$ErrorActionPreference = 'Stop'
$outputPath = [Environment]::GetEnvironmentVariable('JSBRADGE_CAPTURE_OUTPUT')
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class JsBradgeWinCapture {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, UInt32 uFlags);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, UInt32 nFlags);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  public static List<IntPtr> FindProcessWindows(HashSet<uint> pids) {
    var list = new List<IntPtr>();
    EnumWindows((hWnd, lParam) => {
      uint pid = 0;
      GetWindowThreadProcessId(hWnd, out pid);
      if (pids.Contains(pid)) { list.Add(hWnd); }
      return true;
    }, IntPtr.Zero);
    return list;
  }
  public static string ReadTitle(IntPtr hWnd) {
    int len = GetWindowTextLength(hWnd);
    if (len <= 0) return "";
    var sb = new StringBuilder(len + 1);
    GetWindowText(hWnd, sb, sb.Capacity);
    return sb.ToString();
  }
}
'@
$pids = New-Object 'System.Collections.Generic.HashSet[uint32]'
Get-Process | Where-Object { $_.ProcessName -match 'wechatdevtools' } | ForEach-Object { [void]$pids.Add([uint32]$_.Id) }
if ($pids.Count -eq 0) { throw 'No wechatdevtools process found.' }
$candidates = [JsBradgeWinCapture]::FindProcessWindows($pids) |
  ForEach-Object {
    $h = $_
    $title = [JsBradgeWinCapture]::ReadTitle($h)
    $vis = [JsBradgeWinCapture]::IsWindowVisible($h)
    $iconic = [JsBradgeWinCapture]::IsIconic($h)
    $r = New-Object JsBradgeWinCapture+RECT
    [JsBradgeWinCapture]::GetWindowRect($h, [ref]$r) | Out-Null
    $w = $r.Right - $r.Left
    $ht = $r.Bottom - $r.Top
    $area = [Math]::Max(0, $w) * [Math]::Max(0, $ht)
    [PSCustomObject]@{
      Hwnd = $h
      Title = $title
      Visible = $vis
      Iconic = $iconic
      Width = $w
      Height = $ht
      Area = $area
      IsProject = ($title -like '*jsbradge*' -or $title -like '*微信开发者工具*')
    }
  } |
  Where-Object { $_.Visible -or $_.Iconic -or $_.IsProject } |
  Sort-Object @{ Expression = { if ($_.Width -ge 600 -and $_.Height -ge 400) { 0 } elseif ($_.Iconic -and $_.IsProject) { 1 } else { 2 } } }, @{ Expression = { if ($_.Title -like '*jsbradge*') { 0 } elseif ($_.IsProject) { 1 } else { 2 } } }, @{ Expression = 'Area'; Descending = $true }
$picked = $candidates | Select-Object -First 1
if (-not $picked) { throw 'No visible wechatdevtools window found.' }
$hwnd = $picked.Hwnd
[JsBradgeWinCapture]::ShowWindow($hwnd, 9) | Out-Null
[JsBradgeWinCapture]::SetWindowPos($hwnd, [IntPtr](-1), 0, 0, 0, 0, 0x0001 -bor 0x0002 -bor 0x0040) | Out-Null
[JsBradgeWinCapture]::BringWindowToTop($hwnd) | Out-Null
[JsBradgeWinCapture]::SetForegroundWindow($hwnd) | Out-Null
Start-Sleep -Milliseconds 1200
[JsBradgeWinCapture]::SetWindowPos($hwnd, [IntPtr](-2), 0, 0, 0, 0, 0x0001 -bor 0x0002 -bor 0x0040) | Out-Null
$rect = New-Object JsBradgeWinCapture+RECT
[JsBradgeWinCapture]::GetWindowRect($hwnd, [ref]$rect) | Out-Null
$screen = [System.Windows.Forms.SystemInformation]::VirtualScreen
$left = [Math]::Max($rect.Left, $screen.Left)
$top = [Math]::Max($rect.Top, $screen.Top)
$right = [Math]::Min($rect.Right, $screen.Right)
$bottom = [Math]::Min($rect.Bottom, $screen.Bottom)
if (($right -le $left) -or ($bottom -le $top)) {
  $targetWidth = [Math]::Min(1480, [Math]::Max(800, $screen.Width - 40))
  $targetHeight = [Math]::Min(1000, [Math]::Max(600, $screen.Height - 40))
  [JsBradgeWinCapture]::SetWindowPos($hwnd, [IntPtr](-1), $screen.Left + 20, $screen.Top + 20, $targetWidth, $targetHeight, 0x0040) | Out-Null
  Start-Sleep -Milliseconds 800
  [JsBradgeWinCapture]::SetWindowPos($hwnd, [IntPtr](-2), 0, 0, 0, 0, 0x0001 -bor 0x0002 -bor 0x0040) | Out-Null
  [JsBradgeWinCapture]::GetWindowRect($hwnd, [ref]$rect) | Out-Null
  $left = [Math]::Max($rect.Left, $screen.Left)
  $top = [Math]::Max($rect.Top, $screen.Top)
  $right = [Math]::Min($rect.Right, $screen.Right)
  $bottom = [Math]::Min($rect.Bottom, $screen.Bottom)
}
$width = $right - $left
$height = $bottom - $top
if ($width -le 0 -or $height -le 0) { throw "Invalid visible window size: $width x $height from rect $($rect.Left),$($rect.Top),$($rect.Right),$($rect.Bottom) screen $($screen.Left),$($screen.Top),$($screen.Right),$($screen.Bottom)" }
$bitmap = New-Object System.Drawing.Bitmap($width, $height)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
try {
  try {
    $graphics.CopyFromScreen($left, $top, 0, 0, $bitmap.Size)
  } catch {
    $graphics.Clear([System.Drawing.Color]::Black)
    $hdc = $graphics.GetHdc()
    try {
      $printed = [JsBradgeWinCapture]::PrintWindow($hwnd, $hdc, 2)
      if (-not $printed) {
        throw
      }
    } finally {
      $graphics.ReleaseHdc($hdc)
    }
  }
} finally {
  $graphics.Dispose()
}
$bitmap.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()
Write-Output $outputPath
`;

  const result = childProcess.spawnSync(
    "powershell",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
    {
      cwd: root,
      env: {
        ...process.env,
        JSBRADGE_CAPTURE_OUTPUT: outputPath,
      },
      encoding: "utf8",
      stdio: "pipe",
      timeout: 30000,
      windowsHide: true,
    },
  );
  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  if (result.error) {
    throw result.error;
  }
  assert.strictEqual(result.status, 0, "PowerShell screenshot capture failed.");
  assert.ok(fs.existsSync(outputPath), `Screenshot was not created: ${outputPath}`);
}

function analyzeScreenshot(filePath, options = {}) {
  const png = PNG.sync.read(fs.readFileSync(filePath));
  const visualMode =
    options.visualMode === undefined ? resolveVisualMode() : normalizeVisualMode(options.visualMode);
  const requireDevToolsWindow = options.requireDevToolsWindow !== false;
  const startX = Math.floor(png.width * 0.06);
  const startY = Math.floor(png.height * 0.16);
  const endY = Math.floor(png.height * 0.9);
  const visualStartX = Math.floor(png.width * 0.04);
  const visualEndX = Math.floor(png.width * 0.42);
  const visualStartY = Math.floor(png.height * 0.12);
  const visualEndY = Math.floor(png.height * 0.86);
  const visualRegionHeight = visualEndY - visualStartY;
  const commercialHoopUpperY = visualStartY + visualRegionHeight * 0.46;
  const commercialBallLowerY = visualStartY + visualRegionHeight * 0.42;
  let consoleDarkRedPixels = 0;
  let whitePixels = 0;
  let darkUiPixels = 0;
  let orangeMarkerPixels = 0;
  let cyanMarkerPixels = 0;
  let lightCyanDirectPixels = 0;
  let courtFieldDirectPixels = 0;
  let yellowMarkerPixels = 0;
  let commercialCourtPixels = 0;
  let commercialBackboardPixels = 0;
  let commercialHoopPixels = 0;
  let commercialBallPixels = 0;
  let commercialBallSeamPixels = 0;
  let commercialUnitySkyPixels = 0;
  let commercialUnityDarkGeometryPixels = 0;
  let commercialUnityMutedCourtPixels = 0;
  const commercialCourtBounds = createPixelBounds();
  const commercialBackboardBounds = createPixelBounds();
  const commercialHoopBounds = createPixelBounds();
  const commercialBallBounds = createPixelBounds();
  const commercialBallSeamBounds = createPixelBounds();
  const commercialCourtMask = createPixelMask(png);
  const commercialBackboardMask = createPixelMask(png);
  const commercialHoopMask = createPixelMask(png);
  const commercialBallSurfaceMask = createPixelMask(png);
  const commercialBallSeamMask = createPixelMask(png);
  const commercialUnitySkyMask = createPixelMask(png);
  const commercialUnityDarkGeometryMask = createPixelMask(png);
  const commercialUnityBrightCourtMask = createPixelMask(png);
  const commercialUnityMutedCourtMask = createPixelMask(png);

  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const offset = (y * png.width + x) * 4;
      const red = png.data[offset];
      const green = png.data[offset + 1];
      const blue = png.data[offset + 2];
      if (red > 245 && green > 245 && blue > 245) {
        whitePixels += 1;
      }
      if (red >= 20 && red <= 75 && green >= 20 && green <= 75 && blue >= 20 && blue <= 75) {
        darkUiPixels += 1;
      }
      if (x >= startX && y >= startY && y < endY && red >= 45 && red <= 130 && green <= 35 && blue <= 35) {
        consoleDarkRedPixels += 1;
      }
      if (x >= visualStartX && x < visualEndX && y >= visualStartY && y < visualEndY) {
        if (red >= 210 && green >= 95 && green <= 175 && blue <= 70) {
          orangeMarkerPixels += 1;
        }
        if (red >= 20 && red <= 90 && green >= 150 && green <= 230 && blue >= 135 && blue <= 230) {
          cyanMarkerPixels += 1;
        }
        if (red >= 180 && red <= 245 && green >= 200 && green <= 255 && blue >= 200 && blue <= 255) {
          lightCyanDirectPixels += 1;
        }
        if (red <= 60 && green >= 70 && green <= 130 && blue >= 60 && blue <= 120) {
          courtFieldDirectPixels += 1;
        }
        if (red >= 200 && green >= 165 && blue >= 20 && blue <= 110) {
          yellowMarkerPixels += 1;
        }
        const commercialCourtPixel = red <= 55 && green >= 70 && green <= 135 && blue >= 55 && blue <= 120;
        const commercialBackboardPixel = red >= 180 && green >= 190 && blue >= 190;
        const commercialHoopPixel = y <= commercialHoopUpperY && red >= 180 && green <= 105 && blue <= 80;
        const commercialBallPixel = y >= commercialBallLowerY && red >= 180 && green >= 70 && green <= 160 && blue <= 80;
        const commercialBallSeamPixel = red >= 80 && red <= 150 && green >= 35 && green <= 90 && blue <= 60;
        const commercialUnitySkyPixel = red >= 40 && red <= 80 && green >= 65 && green <= 105 && blue >= 105 && blue <= 165;
        const commercialUnityDarkGeometryPixel = red <= 32 && green <= 38 && blue <= 46;
        const commercialUnityBrightCourtPixel = red >= 205 && red <= 255 && green >= 145 && green <= 220 && blue >= 95 && blue <= 185;
        const commercialUnityMutedCourtPixel =
          ((red >= 25 && red <= 70 && green >= 55 && green <= 105 && blue >= 85 && blue <= 145) ||
            (red >= 80 && red <= 135 && green >= 65 && green <= 115 && blue >= 55 && blue <= 100)) &&
          y >= visualStartY + visualRegionHeight * 0.18;
        if (commercialCourtPixel) {
          commercialCourtPixels += 1;
          includePixel(commercialCourtBounds, x, y);
          setPixelMask(commercialCourtMask, png, x, y);
        }
        if (commercialBackboardPixel) {
          commercialBackboardPixels += 1;
          includePixel(commercialBackboardBounds, x, y);
          setPixelMask(commercialBackboardMask, png, x, y);
        }
        if (commercialHoopPixel) {
          commercialHoopPixels += 1;
          includePixel(commercialHoopBounds, x, y);
          setPixelMask(commercialHoopMask, png, x, y);
        }
        if (commercialBallPixel) {
          commercialBallPixels += 1;
          includePixel(commercialBallBounds, x, y);
          setPixelMask(commercialBallSurfaceMask, png, x, y);
        }
        if (commercialBallSeamPixel) {
          commercialBallSeamPixels += 1;
          includePixel(commercialBallSeamBounds, x, y);
          setPixelMask(commercialBallSeamMask, png, x, y);
          if (y >= commercialBallLowerY) {
            setPixelMask(commercialBallSurfaceMask, png, x, y);
          }
        }
        if (commercialUnitySkyPixel) {
          commercialUnitySkyPixels += 1;
          setPixelMask(commercialUnitySkyMask, png, x, y);
        }
        if (commercialUnityDarkGeometryPixel) {
          commercialUnityDarkGeometryPixels += 1;
          setPixelMask(commercialUnityDarkGeometryMask, png, x, y);
        }
        if (commercialUnityBrightCourtPixel) {
          setPixelMask(commercialUnityBrightCourtMask, png, x, y);
        }
        if (commercialUnityMutedCourtPixel) {
          commercialUnityMutedCourtPixels += 1;
          setPixelMask(commercialUnityMutedCourtMask, png, x, y);
        }
      }
    }
  }

  const threshold = resolveThreshold();
  const requireVisualMarkers = shouldRequireVisualMarkers();
  const visualMarkerThreshold = resolveVisualMarkerThreshold();
  const visualMarkerPresent =
    orangeMarkerPixels >= visualMarkerThreshold &&
    cyanMarkerPixels >= visualMarkerThreshold &&
    yellowMarkerPixels >= visualMarkerThreshold;
  const directVisualPresent =
    orangeMarkerPixels >= visualMarkerThreshold &&
    lightCyanDirectPixels >= visualMarkerThreshold &&
    courtFieldDirectPixels >= visualMarkerThreshold &&
    yellowMarkerPixels < visualMarkerThreshold;
  const commercialCourtRegion = finalizePixelBounds(commercialCourtBounds);
  const commercialBackboardRegion = finalizePixelBounds(commercialBackboardBounds);
  const commercialHoopRegion = finalizePixelBounds(commercialHoopBounds);
  const commercialBallRegion = finalizePixelBounds(commercialBallBounds);
  const commercialBallSeamRegion = finalizePixelBounds(commercialBallSeamBounds);
  const commercialComponentEvidence = findCommercialBasketballComponents({
    png,
    visualStartX,
    visualEndX,
    visualStartY,
    visualEndY,
    visualRegionHeight,
    visualMarkerThreshold,
    commercialCourtMask,
    commercialBackboardMask,
    commercialHoopMask,
    commercialBallSurfaceMask,
    commercialBallSeamMask,
    commercialUnitySkyMask,
    commercialUnityDarkGeometryMask,
    commercialUnityBrightCourtMask,
    commercialUnityMutedCourtMask,
  });
  const commercialBasketballGeometryPresent =
    commercialComponentEvidence.geometryPresent;
  const commercialBallSeamRegionPresent = commercialComponentEvidence.ballSeamPresent;
  const coloredBasketballScenePresent =
    commercialCourtPixels >= visualMarkerThreshold * commercialBasketballThresholds.courtAreaMultiplier &&
    commercialBackboardPixels >= visualMarkerThreshold * commercialBasketballThresholds.structureAreaMultiplier &&
    commercialBallPixels >= Math.floor(visualMarkerThreshold / commercialBasketballThresholds.ballAreaDivisor) &&
    commercialBasketballGeometryPresent;
  const godotUnityImportedScenePresent =
    commercialComponentEvidence.unityImportedScenePresent ||
    Boolean(
      commercialComponentEvidence.unityBrightCourtComponent &&
      commercialComponentEvidence.unityBrightCourtComponent.area >= visualMarkerThreshold * 20 &&
      commercialBackboardPixels >= visualMarkerThreshold * 20
    );
  const godotBasketballScenePresent = coloredBasketballScenePresent || godotUnityImportedScenePresent;
  const totalPixels = png.width * png.height;
  const whiteRatio = totalPixels > 0 ? whitePixels / totalPixels : 1;
  const looksLikeDevToolsWindow = png.width >= 800 && png.height >= 600 && whiteRatio < 0.8 && darkUiPixels > 10000;
  const devToolsWindowGatePassed = !requireDevToolsWindow || looksLikeDevToolsWindow;
  const visualGatePassed =
    visualMode === "godot-basketball-commercial"
      ? godotBasketballScenePresent
      : visualMode === "godot-direct"
        ? directVisualPresent
        : !requireVisualMarkers || visualMarkerPresent;
  return {
    status: devToolsWindowGatePassed && consoleDarkRedPixels <= threshold && visualGatePassed ? "passed" : "failed",
    screenshotPath: filePath,
    width: png.width,
    height: png.height,
    scannedRegion: {
      x: startX,
      y: startY,
      width: png.width - startX,
      height: endY - startY,
    },
    visualScanRegion: {
      x: visualStartX,
      y: visualStartY,
      width: visualEndX - visualStartX,
      height: visualEndY - visualStartY,
    },
    looksLikeDevToolsWindow,
    requireDevToolsWindow,
    whiteRatio,
    whitePixels,
    darkUiPixels,
    consoleDarkRedPixels,
    threshold,
    visualMode,
    requireVisualMarkers,
    visualMarkerPresent,
    directVisualPresent,
    godotBasketballScenePresent,
    godotUnityImportedScenePresent,
    commercialBasketballGeometryPresent,
    commercialBallSeamRegionPresent,
    markerFallbackAccepted: visualMode !== "godot-direct" && visualMode !== "godot-basketball-commercial",
    visualMarkerThreshold,
    orangeMarkerPixels,
    cyanMarkerPixels,
    lightCyanDirectPixels,
    courtFieldDirectPixels,
    yellowMarkerPixels,
    commercialCourtPixels,
    commercialBackboardPixels,
    commercialHoopPixels,
    commercialBallPixels,
    commercialBallSeamPixels,
    commercialUnitySkyPixels,
    commercialUnityDarkGeometryPixels,
    commercialUnityMutedCourtPixels,
    commercialCourtRegion,
    commercialBackboardRegion,
    commercialHoopRegion,
    commercialBallRegion,
    commercialBallSeamRegion,
    commercialComponentEvidence,
    generatedAt: new Date().toISOString(),
  };
}

function createPixelMask(png) {
  return new Uint8Array(png.width * png.height);
}

function setPixelMask(mask, png, x, y) {
  mask[y * png.width + x] = 1;
}

function findCommercialBasketballComponents({
  png,
  visualStartX,
  visualEndX,
  visualStartY,
  visualEndY,
  visualRegionHeight,
  visualMarkerThreshold,
  commercialCourtMask,
  commercialBackboardMask,
  commercialHoopMask,
  commercialBallSurfaceMask,
  commercialBallSeamMask,
  commercialUnitySkyMask,
  commercialUnityDarkGeometryMask,
  commercialUnityBrightCourtMask,
  commercialUnityMutedCourtMask,
}) {
  const visualWidth = visualEndX - visualStartX;
  const courtComponents = findPixelComponents(commercialCourtMask, png.width, png.height, {
    startX: visualStartX,
    endX: visualEndX,
    startY: visualStartY,
    endY: visualEndY,
  });
  const backboardComponents = findPixelComponents(commercialBackboardMask, png.width, png.height, {
    startX: visualStartX,
    endX: visualEndX,
    startY: visualStartY,
    endY: visualEndY,
  });
  const hoopComponents = findPixelComponents(commercialHoopMask, png.width, png.height, {
    startX: visualStartX,
    endX: visualEndX,
    startY: visualStartY,
    endY: visualEndY,
  });
  const ballSurfaceComponents = findPixelComponents(commercialBallSurfaceMask, png.width, png.height, {
    startX: visualStartX,
    endX: visualEndX,
    startY: visualStartY,
    endY: visualEndY,
  });
  const unitySkyComponents = findPixelComponents(commercialUnitySkyMask, png.width, png.height, {
    startX: visualStartX,
    endX: visualEndX,
    startY: visualStartY,
    endY: visualEndY,
  });
  const unityDarkGeometryComponents = findPixelComponents(commercialUnityDarkGeometryMask, png.width, png.height, {
    startX: visualStartX,
    endX: visualEndX,
    startY: visualStartY,
    endY: visualEndY,
  });
  const unityBrightCourtComponents = findPixelComponents(commercialUnityBrightCourtMask, png.width, png.height, {
    startX: visualStartX,
    endX: visualEndX,
    startY: visualStartY,
    endY: visualEndY,
  });
  const unityMutedCourtComponents = findPixelComponents(commercialUnityMutedCourtMask, png.width, png.height, {
    startX: visualStartX,
    endX: visualEndX,
    startY: visualStartY,
    endY: visualEndY,
  });

  const courtComponent = largestComponent(
    courtComponents.filter(
      (component) =>
        component.area >= visualMarkerThreshold * commercialBasketballThresholds.courtAreaMultiplier &&
        component.width >= visualWidth * 0.35 &&
        component.height >= visualRegionHeight * 0.25 &&
        component.centerY >= visualStartY + visualRegionHeight * 0.45 &&
        component.maxY >= visualStartY + visualRegionHeight * 0.65,
    ),
  );
  const backboardComponent = largestComponent(
    backboardComponents.filter(
      (component) =>
        component.area >= visualMarkerThreshold * commercialBasketballThresholds.structureAreaMultiplier &&
        component.width <= visualWidth * 0.6 &&
        component.height <= visualRegionHeight * 0.35 &&
        component.fillRatio >= 0.12 &&
        component.minY <= visualStartY + visualRegionHeight * 0.3 &&
        component.centerY <= visualStartY + visualRegionHeight * 0.36,
    ),
  );
  const hoopComponent = largestComponent(
    hoopComponents.filter(
      (component) =>
        component.area >= Math.floor(visualMarkerThreshold / commercialBasketballThresholds.hoopAreaDivisor) &&
        component.width >= component.height * 1.8 &&
        component.height <= visualRegionHeight * 0.08 &&
        component.maxY <= visualStartY + visualRegionHeight * 0.46,
    ),
  );
  const ballComponent = largestComponent(
    ballSurfaceComponents.filter((component) => {
      const aspectRatio = component.width / component.height;
      return (
        component.area >= Math.floor(visualMarkerThreshold / commercialBasketballThresholds.ballAreaDivisor) &&
        component.width >= commercialBasketballThresholds.minBallDiameterPixels &&
        component.height >= commercialBasketballThresholds.minBallDiameterPixels &&
        component.width <= visualWidth * 0.6 &&
        component.height <= visualRegionHeight * 0.2 &&
        aspectRatio >= 0.75 &&
        aspectRatio <= 1.25 &&
        component.fillRatio >= 0.55 &&
        component.fillRatio <= 0.9 &&
        component.centerY >= visualStartY + visualRegionHeight * 0.45
      );
    }),
  );

  const seamPixelsInBall = ballComponent ? countMaskPixelsInBounds(commercialBallSeamMask, png.width, ballComponent) : 0;
  const ballSeamPresent =
    Boolean(ballComponent) &&
    seamPixelsInBall >= Math.max(12, Math.floor(visualMarkerThreshold / commercialBasketballThresholds.seamAreaDivisor)) &&
    seamPixelsInBall <= ballComponent.area * 0.45;
  const hoopAlignedWithBackboard =
    !backboardComponent ||
    !hoopComponent ||
    (hoopComponent.centerX >= backboardComponent.minX - backboardComponent.width * 0.5 &&
      hoopComponent.centerX <= backboardComponent.maxX + backboardComponent.width * 0.5 &&
      hoopComponent.centerY >= backboardComponent.centerY);
  const geometryPresent = Boolean(
    courtComponent &&
      backboardComponent &&
      ballComponent &&
      hoopAlignedWithBackboard &&
      ballComponent.centerX >= courtComponent.minX &&
      ballComponent.centerX <= courtComponent.maxX &&
      ballComponent.centerY >= courtComponent.minY &&
      ballComponent.centerY <= courtComponent.maxY &&
      ballComponent.minY >= backboardComponent.maxY + 20,
  );
  const unitySkyComponent = largestComponent(
    unitySkyComponents.filter(
      (component) =>
        component.area >= visualMarkerThreshold * 8 &&
        component.width >= visualWidth * 0.28 &&
        component.height >= visualRegionHeight * 0.12 &&
        component.centerY <= visualStartY + visualRegionHeight * 0.55,
    ),
  );
  const unityMutedCourtComponent = largestComponent(
    unityMutedCourtComponents.filter(
      (component) =>
        component.area >= visualMarkerThreshold * 8 &&
        component.width >= visualWidth * 0.28 &&
        component.height >= visualRegionHeight * 0.10 &&
        component.fillRatio >= 0.08 &&
        component.centerY >= visualStartY + visualRegionHeight * 0.25,
    ),
  );
  const unityDarkGeometryComponent = largestComponent(
    unityDarkGeometryComponents.filter(
      (component) =>
        component.area >= visualMarkerThreshold * 12 &&
        component.width >= visualWidth * 0.35 &&
        component.height >= visualRegionHeight * 0.18 &&
        component.centerY >= visualStartY + visualRegionHeight * 0.2 &&
        component.centerY <= visualStartY + visualRegionHeight * 0.75,
    ),
  );
  const unityImportedScenePresent = Boolean(
    (
      unitySkyComponent &&
      unityDarkGeometryComponent &&
      unityDarkGeometryComponent.minY <= unitySkyComponent.maxY + visualRegionHeight * 0.35 &&
      unityDarkGeometryComponent.centerY >= unitySkyComponent.centerY
    ) ||
    (
      largestComponent(
        unityBrightCourtComponents.filter(
          (component) =>
            component.area >= visualMarkerThreshold * 20 &&
            component.width >= visualWidth * 0.25 &&
            component.height >= visualRegionHeight * 0.12 &&
            component.centerY >= visualStartY + visualRegionHeight * 0.35,
        ),
      ) &&
      backboardComponent &&
      backboardComponent.area >= visualMarkerThreshold * 20
    ) ||
    (
      unitySkyComponent &&
      unityMutedCourtComponent &&
      unityMutedCourtComponent.centerY >= unitySkyComponent.centerY - visualRegionHeight * 0.12 &&
      unityMutedCourtComponent.minY <= unitySkyComponent.maxY + visualRegionHeight * 0.45
    ),
  );

  return {
    geometryPresent,
    unityImportedScenePresent,
    ballSeamPresent,
    seamPixelsInBall,
    courtComponent: summarizeComponent(courtComponent),
    backboardComponent: summarizeComponent(backboardComponent),
    hoopComponent: summarizeComponent(hoopComponent),
    ballComponent: summarizeComponent(ballComponent),
    unitySkyComponent: summarizeComponent(unitySkyComponent),
    unityDarkGeometryComponent: summarizeComponent(unityDarkGeometryComponent),
    unityBrightCourtComponent: summarizeComponent(largestComponent(unityBrightCourtComponents)),
    unityMutedCourtComponent: summarizeComponent(unityMutedCourtComponent),
  };
}

function findPixelComponents(mask, width, height, scanRegion) {
  const visited = new Uint8Array(mask.length);
  const components = [];
  const stack = [];
  for (let y = scanRegion.startY; y < scanRegion.endY; y += 1) {
    for (let x = scanRegion.startX; x < scanRegion.endX; x += 1) {
      const index = y * width + x;
      if (!mask[index] || visited[index]) {
        continue;
      }
      visited[index] = 1;
      stack.push(index);
      const bounds = createPixelBounds();
      let area = 0;
      while (stack.length > 0) {
        const current = stack.pop();
        const currentX = current % width;
        const currentY = Math.floor(current / width);
        area += 1;
        includePixel(bounds, currentX, currentY);
        pushComponentNeighbor(mask, visited, stack, width, height, currentX - 1, currentY, scanRegion);
        pushComponentNeighbor(mask, visited, stack, width, height, currentX + 1, currentY, scanRegion);
        pushComponentNeighbor(mask, visited, stack, width, height, currentX, currentY - 1, scanRegion);
        pushComponentNeighbor(mask, visited, stack, width, height, currentX, currentY + 1, scanRegion);
      }
      const region = finalizePixelBounds(bounds);
      components.push({
        ...region,
        area,
        fillRatio: area / (region.width * region.height),
      });
    }
  }
  return components;
}

function pushComponentNeighbor(mask, visited, stack, width, height, x, y, scanRegion) {
  if (
    x < scanRegion.startX ||
    x >= scanRegion.endX ||
    y < scanRegion.startY ||
    y >= scanRegion.endY ||
    x < 0 ||
    x >= width ||
    y < 0 ||
    y >= height
  ) {
    return;
  }
  const index = y * width + x;
  if (!mask[index] || visited[index]) {
    return;
  }
  visited[index] = 1;
  stack.push(index);
}

function largestComponent(components) {
  return components.reduce((best, component) => (!best || component.area > best.area ? component : best), null);
}

function countMaskPixelsInBounds(mask, width, bounds) {
  let pixels = 0;
  for (let y = bounds.minY; y <= bounds.maxY; y += 1) {
    for (let x = bounds.minX; x <= bounds.maxX; x += 1) {
      pixels += mask[y * width + x] ? 1 : 0;
    }
  }
  return pixels;
}

function summarizeComponent(component) {
  if (!component) {
    return null;
  }
  return {
    minX: component.minX,
    minY: component.minY,
    maxX: component.maxX,
    maxY: component.maxY,
    width: component.width,
    height: component.height,
    area: component.area,
    fillRatio: Number(component.fillRatio.toFixed(3)),
  };
}

function createPixelBounds() {
  return {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
}

function includePixel(bounds, x, y) {
  bounds.minX = Math.min(bounds.minX, x);
  bounds.minY = Math.min(bounds.minY, y);
  bounds.maxX = Math.max(bounds.maxX, x);
  bounds.maxY = Math.max(bounds.maxY, y);
}

function finalizePixelBounds(bounds) {
  if (!Number.isFinite(bounds.minX)) {
    return null;
  }
  const width = bounds.maxX - bounds.minX + 1;
  const height = bounds.maxY - bounds.minY + 1;
  return {
    minX: bounds.minX,
    minY: bounds.minY,
    maxX: bounds.maxX,
    maxY: bounds.maxY,
    width,
    height,
    centerX: bounds.minX + width / 2,
    centerY: bounds.minY + height / 2,
  };
}

function resolveVisualMode() {
  return normalizeVisualMode(process.env.WECHAT_DEVTOOLS_VISUAL_MODE || "markers");
}

function normalizeVisualMode(value) {
  const visualMode = String(value || "markers").trim().toLowerCase();
  const allowedVisualModes = new Set(["markers", "default", "godot-direct", "godot-basketball-commercial"]);
  assert.ok(
    allowedVisualModes.has(visualMode),
    `Invalid WECHAT_DEVTOOLS_VISUAL_MODE: ${value}. Expected one of: markers, default, godot-direct, godot-basketball-commercial.`,
  );
  return visualMode;
}

function resolveThreshold() {
  const value = (process.env.WECHAT_DEVTOOLS_CONSOLE_DARK_RED_THRESHOLD || "").trim();
  if (!value) {
    return defaultConsoleDarkRedThreshold;
  }
  const parsed = Number(value);
  assert.ok(Number.isFinite(parsed) && parsed >= 0, `Invalid WECHAT_DEVTOOLS_CONSOLE_DARK_RED_THRESHOLD: ${value}`);
  return parsed;
}

function shouldRequireVisualMarkers() {
  return (process.env.WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS || "0").trim() !== "0";
}

function resolveVisualMarkerThreshold() {
  const value = (process.env.WECHAT_DEVTOOLS_VISUAL_MARKER_THRESHOLD || "").trim();
  if (!value) {
    return defaultVisualMarkerThreshold;
  }
  const parsed = Number(value);
  assert.ok(Number.isFinite(parsed) && parsed >= 0, `Invalid WECHAT_DEVTOOLS_VISUAL_MARKER_THRESHOLD: ${value}`);
  return parsed;
}

if (require.main === module) {
  main();
}

module.exports = {
  analyzeScreenshot,
};
