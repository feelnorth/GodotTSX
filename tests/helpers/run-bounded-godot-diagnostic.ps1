param(
  [Parameter(Mandatory=$true)][string]$GodotExecutable,
  [Parameter(Mandatory=$true)][string]$ProjectDirectory,
  [Parameter(Mandatory=$true)][string]$OutputDirectory,
  [switch]$PackedValidation
)
$ErrorActionPreference = 'Stop'
$diagnosticProcess = $null
$reason = 'normal-exit'
$maximumPrivate = 0L
$maximumWorkingSet = 0L
$diagnosticExitCode = $null
try {
  # Arguments are fixed except the validated absolute project directory.
  $diagnosticArguments = @('--headless', '--path', ('"' + $ProjectDirectory + '"'),
    '--script', 'res://tests/ref_gc.gd', '--quit-after', '600')
  if ($PackedValidation) { $diagnosticArguments = @('--headless', '--main-loop', 'JsBradgeValidationMainLoop', '--quit-after', '600') }
  $diagnosticProcess = Start-Process -FilePath $GodotExecutable -ArgumentList $diagnosticArguments `
    -WorkingDirectory $ProjectDirectory -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $OutputDirectory 'stdout.log') `
    -RedirectStandardError (Join-Path $OutputDirectory 'stderr.log')
  # Materialize the handle before a short-lived process exits.
  $null = $diagnosticProcess.Handle
  $watchdog = [System.Diagnostics.Stopwatch]::StartNew()
  while (-not $diagnosticProcess.WaitForExit(200)) {
    $diagnosticProcess.Refresh()
    if ($diagnosticProcess.HasExited) { break }
    $maximumPrivate = [Math]::Max($maximumPrivate, $diagnosticProcess.PrivateMemorySize64)
    $maximumWorkingSet = [Math]::Max($maximumWorkingSet, $diagnosticProcess.WorkingSet64)
    if ($maximumPrivate -gt 1073741824 -or $maximumWorkingSet -gt 1073741824) {
      $reason = 'memory-limit'
    } elseif ($watchdog.ElapsedMilliseconds -ge 60000) {
      $reason = 'timeout'
    }
    if ($reason -ne 'normal-exit') {
      # Only the process object created above is eligible for termination.
      $diagnosticProcess.Kill()
      if (-not $diagnosticProcess.WaitForExit(5000)) { throw 'Child failed to exit after termination' }
      break
    }
  }
  $diagnosticProcess.WaitForExit()
  $diagnosticExitCode = $diagnosticProcess.ExitCode
} catch {
  $reason = 'controller-error: ' + $_.Exception.Message
} finally {
  if ($null -ne $diagnosticProcess -and -not $diagnosticProcess.HasExited) {
    $diagnosticProcess.Kill()
    $null = $diagnosticProcess.WaitForExit(5000)
  }
}
@{
  reason = $reason
  pid = $(if ($null -ne $diagnosticProcess) { $diagnosticProcess.Id } else { $null })
  exitCode = $diagnosticExitCode
  maximumObservedPrivateBytes = $maximumPrivate
  maximumObservedWorkingSetBytes = $maximumWorkingSet
  processMemoryTerminationThresholdBytes = 1073741824
  memoryPollMilliseconds = 200
  timeoutMilliseconds = 60000
  processExited = ($null -eq $diagnosticProcess -or $diagnosticProcess.HasExited)
} | ConvertTo-Json -Compress
if ($reason -ne 'normal-exit') { exit 2 }
exit 0
