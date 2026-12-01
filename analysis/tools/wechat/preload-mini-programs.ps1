#requires -Version 7
param(
  [Parameter(Mandatory = $true)]
  [string] $InputJson,

  [int] $WaitSeconds = 10,

  [int] $StartIndex = 0,

  [int] $Count = 0
)

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms

Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class WxBatchNative {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
'@

[WxBatchNative]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null

function Get-VisibleWindows([string[]] $ProcessNames) {
  $result = [System.Collections.Generic.List[object]]::new()
  $callback = [WxBatchNative+EnumWindowsProc] {
    param($handle, $state)
    if (-not [WxBatchNative]::IsWindowVisible($handle)) { return $true }
    $title = [System.Text.StringBuilder]::new(512)
    [WxBatchNative]::GetWindowText($handle, $title, $title.Capacity) | Out-Null
    $processId = [uint32]0
    [WxBatchNative]::GetWindowThreadProcessId($handle, [ref]$processId) | Out-Null
    $process = Get-Process -Id $processId -ErrorAction SilentlyContinue
    if (-not $process -or $ProcessNames -notcontains $process.ProcessName) { return $true }
    $rect = [WxBatchNative+RECT]::new()
    [WxBatchNative]::GetWindowRect($handle, [ref]$rect) | Out-Null
    $result.Add([pscustomobject]@{
      Handle = $handle
      Process = $process.ProcessName
      ProcessId = $processId
      Title = $title.ToString()
      X = $rect.Left
      Y = $rect.Top
      Width = $rect.Right - $rect.Left
      Height = $rect.Bottom - $rect.Top
    })
    return $true
  }
  [WxBatchNative]::EnumWindows($callback, [IntPtr]::Zero) | Out-Null
  return $result
}

function Get-WeChatMainWindow {
  $windows = @(Get-VisibleWindows @('Weixin', 'WeChat') |
    Where-Object { $_.Title -and $_.Title -ne '小程序' } |
    Sort-Object Width -Descending)
  foreach ($window in $windows) {
    if ($window.Width -gt 300 -and $window.Height -gt 300) {
      [WxBatchNative]::ShowWindow($window.Handle, 9) | Out-Null
      [WxBatchNative]::SetForegroundWindow($window.Handle) | Out-Null
      Start-Sleep -Milliseconds 300
      return $window
    }
  }
  throw '没有找到已登录的微信主窗口。'
}

function Invoke-Click([int] $x, [int] $y) {
  [WxBatchNative]::SetCursorPos($x, $y) | Out-Null
  Start-Sleep -Milliseconds 80
  [WxBatchNative]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
  [WxBatchNative]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
}

function Wait-NewMiniProgramWindow([object[]] $existingHandles, [int] $timeoutSeconds = 15) {
  $deadline = (Get-Date).AddSeconds($timeoutSeconds)
  do {
    $windows = Get-VisibleWindows @('WeChatAppEx', 'WeChat')
    foreach ($window in $windows) {
      if ($existingHandles -contains $window.Handle) { continue }
      if (-not $window.Title) { continue }
      if ($window.Title -eq '小程序') { continue }
      if ($window.Width -lt 220 -or $window.Height -lt 260) { continue }
      return $window
    }
    Start-Sleep -Milliseconds 400
  } while ((Get-Date) -lt $deadline)
  return $null
}

function Close-Window($window) {
  if (-not $window) { return }
  [WxBatchNative]::PostMessage($window.Handle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
  Start-Sleep -Milliseconds 1200
}

function Search-and-OpenMiniProgram($window, [string] $name) {
  [WxBatchNative]::SetForegroundWindow($window.Handle) | Out-Null
  [WxBatchNative]::ShowWindow($window.Handle, 9) | Out-Null
  Start-Sleep -Milliseconds 350

  # 小程序面板由用户提前打开；不要重复点击左侧「小程序」，否则微信 4.x 会清空面板。
  $searchX = $window.X + [int]($window.Width * 0.81)
  $searchY = $window.Y + 72
  Invoke-Click $searchX $searchY
  Start-Sleep -Milliseconds 300
  [System.Windows.Forms.SendKeys]::SendWait('^a')
  [System.Windows.Forms.SendKeys]::SendWait('{DEL}')
  Start-Sleep -Milliseconds 100
  Set-Clipboard -Value $name
  [System.Windows.Forms.SendKeys]::SendWait('^v')
  Start-Sleep -Milliseconds 900
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  Start-Sleep -Milliseconds 2600

  $existing = @(Get-VisibleWindows @('WeChatAppEx', 'WeChat') | ForEach-Object { $_.Handle })
  $resultX = $window.X + [int]($window.Width * 0.81)
  $resultY = $window.Y + [int]($window.Height * 0.33)
  Invoke-Click $resultX $resultY
  $miniProgram = Wait-NewMiniProgramWindow $existing 15
  if (-not $miniProgram) {
    Invoke-Click $resultX ($resultY + 90)
    $miniProgram = Wait-NewMiniProgramWindow $existing 10
  }
  return $miniProgram
}

$apps = Get-Content -LiteralPath $InputJson -Raw -Encoding utf8 | ConvertFrom-Json
$apps = @($apps)
if ($Count -gt 0) {
  $apps = @($apps | Select-Object -Skip $StartIndex -First $Count)
} elseif ($StartIndex -gt 0) {
  $apps = @($apps | Select-Object -Skip $StartIndex)
}

$logPath = Join-Path $env:TEMP 'fw-mini-program-preload.log'
"start $(Get-Date -Format o)" | Set-Content -LiteralPath $logPath -Encoding utf8

$success = 0
$failed = 0
$index = 0
foreach ($app in $apps) {
  $index += 1
  $name = [string]$app.name
  $line = "[$index/$($apps.Count)] $name"
  Write-Host $line
  $line | Add-Content -LiteralPath $logPath -Encoding utf8

  try {
    $wechat = Get-WeChatMainWindow
    $miniProgram = Search-and-OpenMiniProgram $wechat $name
    if (-not $miniProgram) {
      throw '没有打开小程序窗口'
    }
    Write-Host "  opened: $($miniProgram.Title)"
    "  opened: $($miniProgram.Title)" | Add-Content -LiteralPath $logPath -Encoding utf8
    Start-Sleep -Seconds $WaitSeconds
    Close-Window $miniProgram
    $success += 1
  } catch {
    $failed += 1
    $message = "  FAILED: $($_.Exception.Message)"
    Write-Host $message
    $message | Add-Content -LiteralPath $logPath -Encoding utf8
        }
  Start-Sleep -Milliseconds 700
}

$summary = "done success=$success failed=$failed"
Write-Host $summary
$summary | Add-Content -LiteralPath $logPath -Encoding utf8
