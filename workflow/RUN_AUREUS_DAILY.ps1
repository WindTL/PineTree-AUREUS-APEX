param(
  [ValidateSet('new-day','preflight','daily','status','validate')]
  [string]$Action = 'status',
  [string]$Date,
  [string]$CycleStart,
  [string]$Run,
  [switch]$ConfirmNoOpenOrders,
  [switch]$AllowLocalMarketFallback,
  [switch]$Offline,
  [switch]$SkipMarket
)

$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot 'aureus-workflow.mjs'
$node = Get-Command node -ErrorAction Stop
$arguments = @($scriptPath, $Action)
if ($Date) { $arguments += @('--date', $Date) }
if ($CycleStart) { $arguments += @('--cycle-start', $CycleStart) }
if ($Run) { $arguments += @('--run', $Run) }
if ($ConfirmNoOpenOrders) { $arguments += '--confirm-no-open-orders' }
if ($AllowLocalMarketFallback) { $arguments += '--allow-local-market' }
if ($Offline) { $arguments += '--offline' }
if ($SkipMarket) { $arguments += '--skip-market' }

& $node.Source @arguments
exit $LASTEXITCODE
