@echo off
rem Space Lab - starts the laboratory server's WhatsApp again when it stays "connecting".
rem For the laboratory: double-click it on the PC where the laboratory server is installed.
rem It asks for administrator rights, then ends the WhatsApp process ONLY - the laboratory
rem keeps working, and the server starts WhatsApp again within seconds (server/whatsapp.js).
rem Only when WhatsApp does not come back is the whole server restarted.
rem ONE file on purpose, to send to a laboratory: everything after the #POWERSHELL# line is
rem the PowerShell it runs. Keep the file in CRLF, and no line of that part starting with ":".

set "SPACELAB_SELF=%~f0"
fltmc >nul 2>&1
if not errorlevel 1 goto elevated
powershell.exe -NoProfile -Command "Start-Process -FilePath $env:SPACELAB_SELF -Verb RunAs"
exit /b

:elevated
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$t = [IO.File]::ReadAllText($env:SPACELAB_SELF, [Text.Encoding]::UTF8); $i = $t.IndexOf([char]10 + '#POWERSHELL#'); Invoke-Expression $t.Substring($i + 13)"
exit /b

#POWERSHELL#
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework
$Host.UI.RawUI.WindowTitle = 'Space Lab - WhatsApp'
$serviceName = 'SpaceLabServer'

function Show-Box([string]$text, [string]$icon) {
  [void][System.Windows.MessageBox]::Show($text, 'Space Lab',
    [System.Windows.MessageBoxButton]::OK,
    [System.Windows.MessageBoxImage]$icon,
    [System.Windows.MessageBoxResult]::OK,
    [System.Windows.MessageBoxOptions]::RtlReading)
}

# The gateway the server runs: node.exe on <current>\dist\apps\whatsapp\...\main.js (server/config.js).
function Get-WhatsAppProcesses {
  @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.CommandLine -like '*\dist\apps\whatsapp\*' })
}

function Restart-LabServer {
  Write-Host 'Restarting the laboratory server (about a minute)...' -ForegroundColor Cyan
  Restart-Service -Name $serviceName -Force
  (Get-Service -Name $serviceName).WaitForStatus('Running', [TimeSpan]::FromSeconds(60))
}

$service = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
if (-not $service) {
  Show-Box "سيرفر المعمل غير مثبت على هذا الجهاز.`nشغّل هذا الملف على الجهاز المثبت عليه السيرفر." 'Error'
  exit 1
}

try {
  if ($service.Status -ne 'Running') {
    Write-Host 'The laboratory server was not running - starting it...' -ForegroundColor Cyan
    if ($service.Status -ne 'StartPending') { Start-Service -Name $serviceName }
    $service.WaitForStatus('Running', [TimeSpan]::FromSeconds(60))
    Show-Box "سيرفر المعمل كان متوقفًا، وتم تشغيله الآن.`nسيعود الواتساب للاتصال خلال دقيقة أو دقيقتين." 'Information'
    exit 0
  }

  $old = Get-WhatsAppProcesses
  if ($old.Count -gt 0) {
    Write-Host 'Restarting WhatsApp - the laboratory keeps working...' -ForegroundColor Cyan
    $oldIds = @($old | ForEach-Object { $_.ProcessId })
    foreach ($id in $oldIds) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }

    # The server starts it again by itself, a second or two after it ends.
    $until = (Get-Date).AddSeconds(60)
    while ((Get-Date) -lt $until) {
      Start-Sleep -Seconds 2
      $back = Get-WhatsAppProcesses | Where-Object { $oldIds -notcontains $_.ProcessId }
      if ($back) {
        Show-Box "تمت إعادة تشغيل الواتساب.`nسيعود الاتصال خلال دقيقة أو دقيقتين، افتح صفحة الواتساب في البرنامج وتأكد أنه «متصل»." 'Information'
        exit 0
      }
    }
    Write-Host 'WhatsApp did not come back by itself.' -ForegroundColor Yellow
  }
  else {
    Write-Host 'WhatsApp is not running.' -ForegroundColor Yellow
  }

  Restart-LabServer
  Show-Box "تمت إعادة تشغيل سيرفر المعمل.`nسيعود الواتساب للاتصال خلال دقيقة أو دقيقتين، افتح صفحة الواتساب في البرنامج وتأكد أنه «متصل»." 'Information'
  exit 0
}
catch {
  Show-Box "تعذّرت إعادة التشغيل:`n$($_.Exception.Message)`n`nتواصل مع الدعم الفني وأرسل لهم صورة من هذه الرسالة." 'Error'
  exit 1
}
