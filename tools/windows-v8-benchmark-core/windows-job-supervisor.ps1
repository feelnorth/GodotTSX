$ErrorActionPreference = "Stop"

function Write-SupervisorError {
  param([System.Exception]$Exception)

  $rootException = $Exception
  if ($null -ne $rootException.InnerException) {
    $rootException = $rootException.InnerException
  }
  $payload = @{
    message = [string]$rootException.Message
    type = [string]$rootException.GetType().FullName
    hresult = [int]$rootException.HResult
  } | ConvertTo-Json -Compress
  $encodedPayload = [Convert]::ToBase64String(
    [Text.Encoding]::UTF8.GetBytes($payload)
  )
  [Console]::Error.WriteLine(
    "GODOTTSX_JOB_SUPERVISOR_ERROR:" + $encodedPayload
  )
}

try {
  $encodedSpec = $env:GODOTTSX_WINDOWS_JOB_SPEC_BASE64
  $evidencePath = $env:GODOTTSX_WINDOWS_JOB_EVIDENCE_PATH
  $evidenceKey = $env:GODOTTSX_WINDOWS_JOB_EVIDENCE_KEY
  $rawPipeName = $env:GODOTTSX_WINDOWS_RAW_STREAM_PIPE_NAME

  if ([string]::IsNullOrWhiteSpace($encodedSpec)) {
    throw "GODOTTSX_WINDOWS_JOB_SPEC_BASE64 is missing"
  }
  if ([string]::IsNullOrWhiteSpace($evidencePath)) {
    throw "GODOTTSX_WINDOWS_JOB_EVIDENCE_PATH is missing"
  }
  if ([string]::IsNullOrWhiteSpace($evidenceKey)) {
    throw "GODOTTSX_WINDOWS_JOB_EVIDENCE_KEY is missing"
  }
  if ([string]::IsNullOrWhiteSpace($rawPipeName)) {
    throw "GODOTTSX_WINDOWS_RAW_STREAM_PIPE_NAME is missing"
  }

  $specJson = [Text.Encoding]::UTF8.GetString(
    [Convert]::FromBase64String($encodedSpec)
  )
  $spec = ConvertFrom-Json $specJson

  Remove-Item Env:GODOTTSX_WINDOWS_JOB_SPEC_BASE64 -ErrorAction SilentlyContinue
  Remove-Item Env:GODOTTSX_WINDOWS_JOB_EVIDENCE_PATH -ErrorAction SilentlyContinue
  Remove-Item Env:GODOTTSX_WINDOWS_JOB_EVIDENCE_KEY -ErrorAction SilentlyContinue
  $env:GODOTTSX_WINDOWS_JOB_SUPERVISOR_PID = [string]$PID

  $sourcePath = Join-Path $PSScriptRoot "windows-job-supervisor.cs"
  if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
    throw "Windows Job supervisor C# source is missing: $sourcePath"
  }

  Add-Type `
    -Path $sourcePath `
    -ReferencedAssemblies @("System.Web.Extensions")

  $exitCode = [GodotTSX.WindowsBenchmark.WindowsJobSupervisor]::Run(
    [string]$spec.commandLine,
    [string]$spec.workingDirectory,
    [string]$evidencePath,
    [string]$evidenceKey,
    [string]$spec.rawSamplePath,
    [string]$rawPipeName,
    [int]$spec.attestationTimeoutMilliseconds,
    [string]$spec.processObservationFile
  )
  exit $exitCode
} catch {
  Write-SupervisorError -Exception $_.Exception
  exit 253
}
