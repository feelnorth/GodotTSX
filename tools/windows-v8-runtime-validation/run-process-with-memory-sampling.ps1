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
  [int]$TimeoutMs = 600000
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

$samples = New-Object System.Collections.Generic.List[object]
$stopwatch = [System.Diagnostics.Stopwatch]::StartNew()
$startedAt = [DateTimeOffset]::UtcNow
$timedOut = $false
$process = $null
$exitCode = 255

try {
  $process = Start-Process `
    -FilePath $Executable `
    -ArgumentList $argumentList `
    -WorkingDirectory $WorkingDirectory `
    -RedirectStandardOutput $StdoutPath `
    -RedirectStandardError $StderrPath `
    -WindowStyle Hidden `
    -PassThru

  while (-not $process.HasExited) {
    if ($stopwatch.ElapsedMilliseconds -ge $TimeoutMs) {
      $timedOut = $true
      Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
      break
    }

    try {
      $process.Refresh()
      $samples.Add([ordered]@{
        timestampUnixMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        elapsedMs = [int64]$stopwatch.ElapsedMilliseconds
        workingSetBytes = [int64]$process.WorkingSet64
        privateBytes = [int64]$process.PrivateMemorySize64
        pagedMemoryBytes = [int64]$process.PagedMemorySize64
        virtualMemoryBytes = [int64]$process.VirtualMemorySize64
        peakWorkingSetBytes = [int64]$process.PeakWorkingSet64
        peakPagedMemoryBytes = [int64]$process.PeakPagedMemorySize64
        handleCount = [int]$process.HandleCount
        threadCount = [int]$process.Threads.Count
        totalProcessorMs = [double]$process.TotalProcessorTime.TotalMilliseconds
      })
    }
    catch [System.InvalidOperationException] {
      if (-not $process.HasExited) {
        throw
      }
    }

    Start-Sleep -Milliseconds $SampleIntervalMs
  }

  $process.WaitForExit()
  if ($timedOut) {
    $exitCode = 124
  }
  else {
    $exitCode = [int]$process.ExitCode
  }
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
    exitCode = $exitCode
    sampleCount = $samples.Count
    samples = $samples
  }
  Write-Utf8Json -Path $SamplesPath -Value $report
  if ($null -ne $process) {
    $process.Dispose()
  }
}

exit $exitCode
