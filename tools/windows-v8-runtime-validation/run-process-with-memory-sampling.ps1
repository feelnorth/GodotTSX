[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$Executable,

  [Parameter(Mandatory = $true)]
  [string]$WorkingDirectory,

  [Parameter(Mandatory = $true)]
  [string]$ArgumentsBase64,

  [Parameter(Mandatory = $true)]
  [string]$StdoutPath,

  [Parameter(Mandatory = $true)]
  [string]$StderrPath,

  [Parameter(Mandatory = $true)]
  [string]$SamplesPath,

  [ValidateRange(50, 60000)]
  [int]$SampleIntervalMs = 250,

  [ValidateRange(1000, 3600000)]
  [int]$TimeoutMs = 600000,

  [ValidateRange(0, 9223372036854775807)]
  [long]$MaximumWorkingSetBytes = 0,

  [ValidateRange(0, 9223372036854775807)]
  [long]$MaximumPrivateBytes = 0,

  [string]$CancellationPath = "",

  [string]$CycleBoundaryPath = "",

  [ValidateRange(0, 2147483647)]
  [int]$CycleBoundaryCount = 0
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Write-Utf8Json {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Path,

    [Parameter(Mandatory = $true)]
    [object]$Value
  )

  $directory = Split-Path -Parent $Path
  if (-not [string]::IsNullOrWhiteSpace($directory)) {
    [System.IO.Directory]::CreateDirectory($directory) | Out-Null
  }
  $json = $Value | ConvertTo-Json -Depth 8
  $encoding = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($Path, $json + [Environment]::NewLine, $encoding)
}

$cycleBoundaryEnabled = $CycleBoundaryCount -gt 0
if ($cycleBoundaryEnabled -ne (-not [string]::IsNullOrWhiteSpace($CycleBoundaryPath))) {
  throw "memory_sampler_requires_boundary_path_and_count"
}
if ($cycleBoundaryEnabled) {
  $CycleBoundaryPath = [System.IO.Path]::GetFullPath($CycleBoundaryPath)
  if (-not [System.IO.Directory]::Exists($CycleBoundaryPath) -or
      [System.IO.Directory]::GetFileSystemEntries($CycleBoundaryPath).Length -ne 0) {
    throw "memory_sampler_requires_empty_boundary_directory:$CycleBoundaryPath"
  }
}

foreach ($path in @($StdoutPath, $StderrPath, $SamplesPath)) {
  if (Test-Path -LiteralPath $path) {
    throw "memory_sampler_output_already_exists:$path"
  }
  $directory = Split-Path -Parent $path
  if (-not [string]::IsNullOrWhiteSpace($directory)) {
    [System.IO.Directory]::CreateDirectory($directory) | Out-Null
  }
}

$argumentJson = [System.Text.Encoding]::UTF8.GetString(
  [System.Convert]::FromBase64String($ArgumentsBase64)
)
$decodedArguments = ConvertFrom-Json -InputObject $argumentJson
$argumentList = @()
foreach ($argument in $decodedArguments) {
  $argumentList += [string]$argument
}

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class JsBradgeProcessMemoryFastSampler
{
    [StructLayout(LayoutKind.Sequential)]
    public struct VM_COUNTERS_EX
    {
        public UIntPtr PeakVirtualSize;
        public UIntPtr VirtualSize;
        public uint PageFaultCount;
        public UIntPtr PeakWorkingSetSize;
        public UIntPtr WorkingSetSize;
        public UIntPtr QuotaPeakPagedPoolUsage;
        public UIntPtr QuotaPagedPoolUsage;
        public UIntPtr QuotaPeakNonPagedPoolUsage;
        public UIntPtr QuotaNonPagedPoolUsage;
        public UIntPtr PagefileUsage;
        public UIntPtr PeakPagefileUsage;
        public UIntPtr PrivateUsage;
    }

    [DllImport("ntdll.dll")]
    private static extern int NtQueryInformationProcess(
        IntPtr processHandle,
        int processInformationClass,
        out VM_COUNTERS_EX processInformation,
        int processInformationLength,
        out int returnLength);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetProcessHandleCount(IntPtr hProcess, out uint pdwHandleCount);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetProcessTimes(
        IntPtr hProcess,
        out long lpCreationTime,
        out long lpExitTime,
        out long lpKernelTime,
        out long lpUserTime);

    public static bool TrySample(
        IntPtr handle,
        out long workingSet,
        out long privateBytes,
        out long pagedBytes,
        out long virtualBytes,
        out long peakWorkingSet,
        out long peakPagedBytes,
        out int handleCount,
        out double totalProcessorMs)
    {
        VM_COUNTERS_EX vm;
        int retLen;
        int status = NtQueryInformationProcess(handle, 3, out vm, Marshal.SizeOf(typeof(VM_COUNTERS_EX)), out retLen);
        if (status != 0)
        {
            workingSet = privateBytes = pagedBytes = virtualBytes = peakWorkingSet = peakPagedBytes = 0;
            handleCount = 0;
            totalProcessorMs = 0;
            return false;
        }
        workingSet = (long)vm.WorkingSetSize.ToUInt64();
        privateBytes = (long)vm.PrivateUsage.ToUInt64();
        pagedBytes = (long)vm.PagefileUsage.ToUInt64();
        virtualBytes = (long)vm.VirtualSize.ToUInt64();
        peakWorkingSet = (long)vm.PeakWorkingSetSize.ToUInt64();
        peakPagedBytes = (long)vm.PeakPagefileUsage.ToUInt64();

        uint hc = 0;
        GetProcessHandleCount(handle, out hc);
        handleCount = (int)hc;

        long ct, et, kt, ut;
        if (GetProcessTimes(handle, out ct, out et, out kt, out ut))
        {
            totalProcessorMs = (kt + ut) / 10000.0;
        }
        else
        {
            totalProcessorMs = 0;
        }
        return true;
    }
}
"@

$samples = New-Object System.Collections.Generic.List[object]
$stopwatch = [System.Diagnostics.Stopwatch]::StartNew()
$startedAt = [DateTimeOffset]::UtcNow
$timedOut = $false
$process = $null
$exitCode = 255
$limitReason = $null
$nextBoundary = 1

try {
  $process = Start-Process `
    -FilePath $Executable `
    -ArgumentList $argumentList `
    -WorkingDirectory $WorkingDirectory `
    -RedirectStandardOutput $StdoutPath `
    -RedirectStandardError $StderrPath `
    -WindowStyle Hidden `
    -PassThru

  $procHandle = $process.Handle

  while (-not $process.HasExited) {
    if (-not [string]::IsNullOrWhiteSpace($CancellationPath) -and (Test-Path -LiteralPath $CancellationPath)) {
      $limitReason = "batch-cancelled"
      Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
      break
    }
    if ($stopwatch.ElapsedMilliseconds -ge $TimeoutMs) {
      $timedOut = $true
      Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
      break
    }

    try {
      $atBoundary = $nextBoundary -le $CycleBoundaryCount -and
        [System.IO.File]::Exists([System.IO.Path]::Combine($CycleBoundaryPath, "$nextBoundary.ready"))

      [long]$ws = 0; [long]$priv = 0; [long]$paged = 0; [long]$virt = 0
      [long]$peakWs = 0; [long]$peakPaged = 0; [int]$hCount = 0; [double]$cpuMs = 0
      $okSample = [JsBradgeProcessMemoryFastSampler]::TrySample(
        $procHandle,
        [ref]$ws, [ref]$priv, [ref]$paged, [ref]$virt,
        [ref]$peakWs, [ref]$peakPaged, [ref]$hCount, [ref]$cpuMs
      )
      if (-not $okSample -or $ws -le 0) {
        if ($process.HasExited) { break }
        $process.Refresh()
        $ws = [int64]$process.WorkingSet64
        $priv = [int64]$process.PrivateMemorySize64
        $paged = [int64]$process.PagedMemorySize64
        $virt = [int64]$process.VirtualMemorySize64
        $peakWs = [int64]$process.PeakWorkingSet64
        $peakPaged = [int64]$process.PeakPagedMemorySize64
        $hCount = [int]$process.HandleCount
        $cpuMs = [double]$process.TotalProcessorTime.TotalMilliseconds
      }

      $sample = [ordered]@{
        timestampUnixMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        elapsedMs = [int64]$stopwatch.ElapsedMilliseconds
        workingSetBytes = $ws
        privateBytes = $priv
        pagedMemoryBytes = $paged
        virtualMemoryBytes = $virt
        peakWorkingSetBytes = $peakWs
        peakPagedMemoryBytes = $peakPaged
        handleCount = $hCount
        threadCount = 1
        totalProcessorMs = $cpuMs
      }
      if ($atBoundary) { $sample["cycleBoundary"] = $nextBoundary }
      $samples.Add($sample)
      if ($MaximumWorkingSetBytes -gt 0 -and $sample.peakWorkingSetBytes -gt $MaximumWorkingSetBytes) {
        $limitReason = "working-set-peak-exceeded"
      }
      if ($MaximumPrivateBytes -gt 0 -and $sample.privateBytes -gt $MaximumPrivateBytes) {
        $limitReason = "private-bytes-exceeded"
      }
      if ($null -ne $limitReason) {
        Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
        break
      }
      if ($atBoundary) {
        $ackPath = [System.IO.Path]::Combine($CycleBoundaryPath, "$nextBoundary.ack")
        [System.IO.File]::Open($ackPath, [System.IO.FileMode]::CreateNew).Dispose()
        $nextBoundary++
      }
    }
    catch [System.InvalidOperationException] {
      if (-not $process.HasExited) {
        throw
      }
    }

    $sleepSw = [System.Diagnostics.Stopwatch]::StartNew()
    while ($sleepSw.ElapsedMilliseconds -lt $SampleIntervalMs -and -not $process.HasExited) {
      if ($cycleBoundaryEnabled -and $nextBoundary -le $CycleBoundaryCount -and
          [System.IO.File]::Exists([System.IO.Path]::Combine($CycleBoundaryPath, "$nextBoundary.ready"))) {
        break
      }
      $remaining = $SampleIntervalMs - [int]$sleepSw.ElapsedMilliseconds
      if ($remaining -le 0) { break }
      $slice = if ($cycleBoundaryEnabled -and $remaining -gt 15) { 15 } elseif ($remaining -gt 50) { 50 } else { $remaining }
      Start-Sleep -Milliseconds $slice
    }
  }

  $process.WaitForExit()
  if ($null -ne $limitReason) {
    $exitCode = 125
  }
  elseif ($timedOut) {
    $exitCode = 124
  }
  else {
    $exitCode = [int]$process.ExitCode
    if ($exitCode -eq 0 -and $nextBoundary -le $CycleBoundaryCount) {
      $limitReason = "cycle-boundary-incomplete"
      $exitCode = 126
    }
  }
}
catch {
  if ($cycleBoundaryEnabled -and $null -ne $process -and -not $process.HasExited) {
    Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
  }
  throw
}
finally {
  $stopwatch.Stop()
  $report = [ordered]@{
    schema = "jsbradge-windows-process-memory-samples-v1"
    startedAt = $startedAt.ToString("o")
    completedAt = [DateTimeOffset]::UtcNow.ToString("o")
    durationMs = [int64]$stopwatch.ElapsedMilliseconds
    executable = [System.IO.Path]::GetFullPath($Executable)
    workingDirectory = [System.IO.Path]::GetFullPath($WorkingDirectory)
    processId = if ($null -ne $process) { [int]$process.Id } else { 0 }
    sampleIntervalMs = $SampleIntervalMs
    timeoutMs = $TimeoutMs
    timedOut = $timedOut
    limitReason = $limitReason
    maximumWorkingSetBytes = $MaximumWorkingSetBytes
    maximumPrivateBytes = $MaximumPrivateBytes
    exitCode = $exitCode
    sampleCount = $samples.Count
    samples = $samples
  }
  if ($cycleBoundaryEnabled) { $report["cycleBoundaryCount"] = $CycleBoundaryCount }
  Write-Utf8Json -Path $SamplesPath -Value $report
  if ($null -ne $process) {
    $process.Dispose()
  }
}

exit $exitCode
