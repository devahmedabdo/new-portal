#Requires -Version 5.1
<#
  Space Lab — analyser capture.

  Records EXACTLY what a laboratory analyser sends, byte for byte, so the format
  it speaks (ASTM, HL7, or a format of its own) can be identified and the
  analyser connected. Nothing is installed: Windows PowerShell 5.1 and .NET are
  on every Windows 10/11 PC.

  It listens on a serial cable, waits for the analyser on the network, or
  connects to it — and, unless told not to, ANSWERS the handshake an ASTM or HL7
  analyser waits for, because many send nothing until someone does.

  Every session writes two files beside each other in the "captures" folder:
    capture-<time>.bin   the bytes as received (what we analyse)
    capture-<time>.txt   the same, readable, with what was answered

  A window by default (Arabic). For scripts and tests:
    analyser-capture.ps1 -Headless -Mode tcp-server -TcpPort 5100 -Seconds 60
    analyser-capture.ps1 -Headless -Mode serial -Port COM3 -Baud 9600
    analyser-capture.ps1 -Headless -Mode tcp-client -Address 192.168.1.50 -TcpPort 5100
#>
param(
  [switch]$Headless,
  [ValidateSet('serial', 'tcp-server', 'tcp-client')][string]$Mode = 'serial',
  [string]$Port = '',
  [int]$Baud = 9600,
  [ValidateSet(7, 8)][int]$DataBits = 8,
  [ValidateSet('None', 'Even', 'Odd', 'Mark', 'Space')][string]$Parity = 'None',
  [ValidateSet('One', 'Two')][string]$StopBits = 'One',
  [int]$TcpPort = 5100,
  [string]$Address = '',
  [switch]$NoReply,
  [int]$Seconds = 0,
  [string]$OutDir = '',
  # Tests only: draw the window into this PNG and close.
  [string]$Snapshot = ''
)

Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'
$script:Version = '1.0'

# ─── bytes ────────────────────────────────────────────────────────────────────

$script:ControlNames = @{
  0x00 = 'NUL'; 0x01 = 'SOH'; 0x02 = 'STX'; 0x03 = 'ETX'; 0x04 = 'EOT'; 0x05 = 'ENQ'; 0x06 = 'ACK'; 0x07 = 'BEL'
  0x08 = 'BS'; 0x09 = 'TAB'; 0x0A = 'LF'; 0x0B = 'VT'; 0x0C = 'FF'; 0x0D = 'CR'; 0x0E = 'SO'; 0x0F = 'SI'
  0x10 = 'DLE'; 0x11 = 'DC1'; 0x12 = 'DC2'; 0x13 = 'DC3'; 0x14 = 'DC4'; 0x15 = 'NAK'; 0x16 = 'SYN'; 0x17 = 'ETB'
  0x18 = 'CAN'; 0x19 = 'EM'; 0x1A = 'SUB'; 0x1B = 'ESC'; 0x1C = 'FS'; 0x1D = 'GS'; 0x1E = 'RS'; 0x1F = 'US'; 0x7F = 'DEL'
}

<# Bytes as readable lines: control bytes named, a new line after each line end, anything else as hex. #>
function Format-Bytes([byte[]]$Bytes) {
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.Append('    ')
  for ($i = 0; $i -lt $Bytes.Length; $i++) {
    $b = [int]$Bytes[$i]
    if ($script:ControlNames.ContainsKey($b)) {
      [void]$sb.Append('<' + $script:ControlNames[$b] + '>')
      $next = if ($i + 1 -lt $Bytes.Length) { [int]$Bytes[$i + 1] } else { -1 }
      if (($b -eq 0x0A) -or ($b -eq 0x0D -and $next -ne 0x0A)) {
        if ($i + 1 -lt $Bytes.Length) { [void]$sb.Append("`r`n    ") }
      }
    }
    elseif ($b -ge 0x20 -and $b -le 0x7E) { [void]$sb.Append([char]$b) }
    else { [void]$sb.Append('<' + $b.ToString('X2') + '>') }
  }
  return $sb.ToString()
}

function Get-PcAddresses {
  try {
    $list = [System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName()) |
      Where-Object { $_.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and -not $_.ToString().StartsWith('127.') } |
      ForEach-Object { $_.ToString() }
    return @($list)
  }
  catch { return @() }
}

# ─── a session ────────────────────────────────────────────────────────────────

function New-Session([hashtable]$Settings) {
  $dir = $Settings.OutDir
  if (-not $dir) { $dir = Join-Path $PSScriptRoot 'captures' }
  try { [void](New-Item -ItemType Directory -Force -Path $dir) }
  catch {
    $dir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'SpaceLab-captures'
    [void](New-Item -ItemType Directory -Force -Path $dir)
  }
  $stamp = (Get-Date).ToString('yyyyMMdd-HHmmss')
  $base = Join-Path $dir "capture-$stamp"

  $S = @{
    Settings = $Settings; Dir = $dir; BinPath = "$base.bin"; TxtPath = "$base.txt"
    Bin = $null; Txt = $null
    Serial = $null; Listener = $null; Client = $null; Stream = $null; Remote = ''
    NextConnectAt = [DateTime]::MinValue
    Received = 0; Replies = 0; Connected = $false
    # handshake state
    AstmInFrame = $false; AstmAfterEnd = $false
    Hl7 = $null; Hl7FsSeen = $false
    # what was seen, for the guess
    SawEnq = $false; SawStx = $false; SawVt = $false; Text = New-Object System.Text.StringBuilder
    Status = ''
  }
  $S.Bin = [System.IO.File]::Open($S.BinPath, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::Read)
  $S.Txt = New-Object System.IO.StreamWriter($S.TxtPath, $false, (New-Object System.Text.UTF8Encoding($true)))
  $S.Txt.AutoFlush = $true

  $link = switch ($Settings.Mode) {
    'serial' { "serial $($Settings.Port), $($Settings.Baud) baud, $($Settings.DataBits)-$($Settings.Parity)-$($Settings.StopBits), no flow control, DTR+RTS on" }
    'tcp-server' { "TCP: this PC listens on port $($Settings.TcpPort) (the analyser connects to it)" }
    'tcp-client' { "TCP: this PC connects to $($Settings.Address):$($Settings.TcpPort)" }
  }
  $replies = if ($Settings.Reply) { 'on (ASTM: ACK to ENQ and to each frame; HL7 MLLP: ACK message)' } else { 'off (listening only)' }
  $header = @(
    "Space Lab analyser capture $script:Version",
    "Started : $((Get-Date).ToString('yyyy-MM-dd HH:mm:ss'))",
    "PC      : $env:COMPUTERNAME   addresses: $((Get-PcAddresses) -join ', ')",
    "Link    : $link",
    "Replies : $replies",
    "Raw     : $(Split-Path $S.BinPath -Leaf)",
    ''
  ) -join "`r`n"
  $S.Txt.Write($header + "`r`n")
  # Kept for the window to show: reading the .txt back fails while $S.Txt holds
  # it open for writing ("used by another process" — the process being us).
  $S.Header = $header + "`r`n"
  return $S
}

function Write-Entry($S, [string]$Text) {
  $line = '[' + (Get-Date).ToString('HH:mm:ss.fff') + '] ' + $Text + "`r`n"
  $S.Txt.Write($line)
  return $line
}

function Open-Link($S) {
  $set = $S.Settings
  switch ($set.Mode) {
    'serial' {
      $sp = New-Object System.IO.Ports.SerialPort($set.Port, $set.Baud, [System.IO.Ports.Parity]$set.Parity, $set.DataBits, [System.IO.Ports.StopBits]$set.StopBits)
      $sp.Handshake = [System.IO.Ports.Handshake]::None
      $sp.DtrEnable = $true
      $sp.RtsEnable = $true
      $sp.ReadTimeout = 500
      $sp.WriteTimeout = 2000
      try { $sp.Open() }
      catch [System.UnauthorizedAccessException] { throw "PORT_BUSY" }
      catch [System.IO.IOException] { throw "PORT_MISSING" }
      $S.Serial = $sp
      $S.Connected = $true
      $S.Status = 'listening'
      return (Write-Entry $S "-- $($set.Port) open, waiting for the analyser")
    }
    'tcp-server' {
      $l = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Any, $set.TcpPort)
      try { $l.Start() }
      catch {
        # Name the program that holds it: "another program" alone sends people
        # hunting, or changing the port on the analyser for nothing.
        $holder = ''
        try {
          $owner = Get-NetTCPConnection -LocalPort $set.TcpPort -State Listen -ErrorAction Stop | Select-Object -First 1 -ExpandProperty OwningProcess
          if ($owner) { $holder = "$((Get-Process -Id $owner -ErrorAction Stop).ProcessName) ($owner)" }
        } catch {}
        throw "PORT_IN_USE|$holder"
      }
      $S.Listener = $l
      $S.Status = 'waiting'
      return (Write-Entry $S "-- listening on port $($set.TcpPort)")
    }
    'tcp-client' {
      $S.Status = 'connecting'
      return (Write-Entry $S "-- will connect to $($set.Address):$($set.TcpPort)")
    }
  }
}

function Reset-Handshake($S) {
  $S.AstmInFrame = $false; $S.AstmAfterEnd = $false; $S.Hl7 = $null; $S.Hl7FsSeen = $false
}

function Close-Client($S, [string]$Why) {
  if ($S.Stream) { try { $S.Stream.Dispose() } catch {} }
  if ($S.Client) { try { $S.Client.Close() } catch {} }
  $S.Stream = $null; $S.Client = $null; $S.Connected = $false
  Reset-Handshake $S
  return (Write-Entry $S "-- $Why")
}

function Close-Session($S) {
  if (-not $S) { return }
  if ($S.Serial) { try { $S.Serial.Close() } catch {} ; $S.Serial = $null }
  if ($S.Client -or $S.Stream) { [void](Close-Client $S 'stopped') }
  if ($S.Listener) { try { $S.Listener.Stop() } catch {} ; $S.Listener = $null }
  if ($S.Txt) {
    try {
      $S.Txt.Write("`r`n-- stopped. $($S.Received) bytes received, $($S.Replies) replies sent. Looks like: $(Get-Guess $S 'en')`r`n")
      $S.Txt.Dispose()
    } catch {}
    $S.Txt = $null
  }
  if ($S.Bin) { try { $S.Bin.Dispose() } catch {} ; $S.Bin = $null }
}

function Send-Bytes($S, [byte[]]$Bytes, [string]$What) {
  if ($S.Serial) { $S.Serial.Write($Bytes, 0, $Bytes.Length) }
  elseif ($S.Stream) { $S.Stream.Write($Bytes, 0, $Bytes.Length); $S.Stream.Flush() }
  else { return '' }
  $S.Replies++
  return (Write-Entry $S ("REPLY  $What`r`n" + (Format-Bytes $Bytes)))
}

<# The HL7 acknowledgement for one MLLP message: MSA|AA with its control id and version. #>
function New-Hl7Ack([byte[]]$Message) {
  $text = [System.Text.Encoding]::ASCII.GetString($Message)
  $msh = ($text -split "[`r`n]+") | Where-Object { $_.StartsWith('MSH') } | Select-Object -First 1
  $control = ''; $version = '2.3.1'; $trigger = 'R01'
  if ($msh -and $msh.Length -gt 4) {
    $sep = $msh.Substring(3, 1)
    $f = $msh.Split([char]$sep)
    if ($f.Length -gt 9) { $control = $f[9] }
    if ($f.Length -gt 11 -and $f[11]) { $version = $f[11] }
    if ($f.Length -gt 8 -and $f[8] -match '\^(\w+)') { $trigger = $Matches[1] }
  }
  $now = (Get-Date).ToString('yyyyMMddHHmmss')
  $ack = "MSH|^~\&|SPACELAB|CAPTURE|||$now||ACK^$trigger|$control|P|$version`rMSA|AA|$control`r"
  $bytes = New-Object System.Collections.Generic.List[byte]
  $bytes.Add(0x0B)
  $bytes.AddRange([System.Text.Encoding]::ASCII.GetBytes($ack))
  $bytes.Add(0x1C); $bytes.Add(0x0D)
  return , $bytes.ToArray()
}

<# Answer what an ASTM or HL7 analyser waits for, as the bytes arrive. Returns the log text. #>
function Invoke-Handshake($S, [byte[]]$Bytes) {
  $out = ''
  foreach ($byte in $Bytes) {
    $b = [int]$byte
    if ($null -ne $S.Hl7) {
      $S.Hl7.Add([byte]$b)
      if ($S.Hl7FsSeen -and $b -eq 0x0D) {
        $message = $S.Hl7.ToArray()
        $S.Hl7 = $null; $S.Hl7FsSeen = $false
        if ($S.Settings.Reply) { $out += Send-Bytes $S (New-Hl7Ack $message) 'HL7 ACK' }
        continue
      }
      $S.Hl7FsSeen = ($b -eq 0x1C)
      continue
    }
    switch ($b) {
      0x0B { $S.SawVt = $true; $S.Hl7 = New-Object System.Collections.Generic.List[byte]; $S.Hl7FsSeen = $false }
      0x05 { $S.SawEnq = $true; if ($S.Settings.Reply) { $out += Send-Bytes $S ([byte[]](0x06)) 'ACK to ENQ' } }
      0x02 { $S.SawStx = $true; $S.AstmInFrame = $true; $S.AstmAfterEnd = $false }
      0x03 { if ($S.AstmInFrame) { $S.AstmAfterEnd = $true } }
      0x17 { if ($S.AstmInFrame) { $S.AstmAfterEnd = $true } }
      0x0A {
        if ($S.AstmAfterEnd) {
          $S.AstmInFrame = $false; $S.AstmAfterEnd = $false
          if ($S.Settings.Reply) { $out += Send-Bytes $S ([byte[]](0x06)) 'ACK to frame' }
        }
      }
      0x04 { $S.AstmInFrame = $false; $S.AstmAfterEnd = $false }
    }
  }
  return $out
}

<# What the bytes so far look like. #>
function Get-Guess($S, [string]$Lang = 'ar') {
  $t = $S.Text.ToString()
  $hasMsh = $t.Contains('MSH|')
  $hasAstmHeader = $t -match '(^|[\r\n\x02]|\d)H\|\\\^&'
  if ($S.Received -eq 0) { if ($Lang -eq 'en') { return 'nothing received' } else { return 'لسه ما وصلش حاجة' } }
  if ($hasMsh -and $S.SawVt) { if ($Lang -eq 'en') { return 'HL7 over MLLP' } else { return 'HL7 (MLLP)' } }
  if ($hasMsh) { if ($Lang -eq 'en') { return 'HL7 without MLLP framing' } else { return 'HL7 من غير إطار MLLP' } }
  if ($hasAstmHeader -and ($S.SawEnq -or $S.SawStx)) { if ($Lang -eq 'en') { return 'ASTM with E1381 framing' } else { return 'ASTM (E1381)' } }
  if ($hasAstmHeader) { if ($Lang -eq 'en') { return 'ASTM records without framing' } else { return 'ASTM من غير إطارات' } }
  if ($Lang -eq 'en') { return "the analyser's own format" } else { return 'صيغة خاصة بالجهاز' }
}

<# One step: accept, connect, read, answer. Returns what to show. #>
function Step-Session($S) {
  $set = $S.Settings
  $out = ''

  if ($set.Mode -eq 'tcp-server' -and -not $S.Client -and $S.Listener -and $S.Listener.Pending()) {
    $S.Client = $S.Listener.AcceptTcpClient()
    $S.Stream = $S.Client.GetStream()
    $S.Remote = $S.Client.Client.RemoteEndPoint.ToString()
    $S.Connected = $true; $S.Status = 'connected'
    Reset-Handshake $S
    $out += Write-Entry $S "-- the analyser connected from $($S.Remote)"
  }
  if ($set.Mode -eq 'tcp-client' -and -not $S.Client -and (Get-Date) -ge $S.NextConnectAt) {
    $S.NextConnectAt = (Get-Date).AddSeconds(5)
    $c = New-Object System.Net.Sockets.TcpClient
    try {
      $ar = $c.BeginConnect($set.Address, $set.TcpPort, $null, $null)
      if ($ar.AsyncWaitHandle.WaitOne(1500)) {
        $c.EndConnect($ar)
        $S.Client = $c; $S.Stream = $c.GetStream(); $S.Connected = $true; $S.Status = 'connected'
        Reset-Handshake $S
        $out += Write-Entry $S "-- connected to $($set.Address):$($set.TcpPort)"
      }
      else { $c.Close(); $S.Status = 'connecting' }
    }
    catch { try { $c.Close() } catch {} ; $S.Status = 'connecting' }
  }

  $bytes = $null
  if ($S.Serial) {
    $n = $S.Serial.BytesToRead
    if ($n -gt 0) { $bytes = New-Object byte[] $n; $n = $S.Serial.Read($bytes, 0, $n); if ($n -lt $bytes.Length) { $bytes = $bytes[0..($n - 1)] } }
  }
  elseif ($S.Client) {
    $sock = $S.Client.Client
    if ($sock.Poll(0, [System.Net.Sockets.SelectMode]::SelectRead) -and $sock.Available -eq 0) {
      $out += Close-Client $S 'the analyser disconnected'
      if ($set.Mode -eq 'tcp-server') { $S.Status = 'waiting' } else { $S.Status = 'connecting' }
    }
    elseif ($sock.Available -gt 0) {
      $n = $sock.Available
      $bytes = New-Object byte[] $n
      $n = $S.Stream.Read($bytes, 0, $n)
      if ($n -lt $bytes.Length) { $bytes = $bytes[0..($n - 1)] }
    }
  }

  if ($bytes -and $bytes.Length -gt 0) {
    $S.Bin.Write($bytes, 0, $bytes.Length); $S.Bin.Flush()
    $S.Received += $bytes.Length
    if ($S.Text.Length -lt 262144) { [void]$S.Text.Append([System.Text.Encoding]::ASCII.GetString($bytes)) }
    $out += Write-Entry $S ("DEVICE $($bytes.Length) bytes`r`n" + (Format-Bytes $bytes))
    $out += Invoke-Handshake $S $bytes
    $S.Status = 'receiving'
  }
  return $out
}

function Get-ErrorText([string]$Code, $Settings) {
  # A code may carry a detail after '|' — PORT_IN_USE the program holding the port.
  $parts = $Code -split '\|', 2
  $detail = if ($parts.Count -gt 1) { $parts[1] } else { '' }
  switch ($parts[0]) {
    'PORT_BUSY' { return "المنفذ $($Settings.Port) مفتوح في برنامج تاني (زي برنامج الربط في سبيس لاب أو برنامج الشركة). اقفله وجرّب تاني." }
    'PORT_MISSING' { return "المنفذ $($Settings.Port) مش موجود. اتأكد إن الكابل متوصل واضغط تحديث." }
    'PORT_IN_USE' {
      $who = if ($detail) { " — ماسكه «$detail»" } else { '' }
      return "البورت $($Settings.TcpPort) مستخدم من برنامج تاني على الكمبيوتر ده$who. اقفل البرنامج ده وجرّب تاني، أو اختار رقم تاني (وغيّره في الجهاز كمان)."
    }
    default { return $Code }
  }
}

# ─── headless ─────────────────────────────────────────────────────────────────

if ($Headless) {
  if ($Mode -eq 'serial' -and -not $Port) { throw 'Give -Port, e.g. -Port COM3. Ports here: ' + (([System.IO.Ports.SerialPort]::GetPortNames()) -join ', ') }
  if ($Mode -eq 'tcp-client' -and -not $Address) { throw 'Give -Address, the analyser''s IP.' }
  $settings = @{ Mode = $Mode; Port = $Port; Baud = $Baud; DataBits = $DataBits; Parity = $Parity; StopBits = $StopBits
                 TcpPort = $TcpPort; Address = $Address; Reply = (-not $NoReply); OutDir = $OutDir }
  $S = New-Session $settings
  try {
    try { [Console]::Out.Write((Open-Link $S)) }
    catch { throw (Get-ErrorText $_.Exception.Message $settings) }
    $until = if ($Seconds -gt 0) { (Get-Date).AddSeconds($Seconds) } else { [DateTime]::MaxValue }
    while ((Get-Date) -lt $until) {
      $text = Step-Session $S
      if ($text) { [Console]::Out.Write($text) }
      Start-Sleep -Milliseconds 40
    }
  }
  finally {
    $guess = Get-Guess $S 'en'
    $received = $S.Received; $replies = $S.Replies
    Close-Session $S
    [Console]::Out.WriteLine("-- $received bytes, $replies replies. Looks like: $guess")
    [Console]::Out.WriteLine("-- files: $($S.BinPath) | $($S.TxtPath)")
  }
  return
}

# ─── the window ───────────────────────────────────────────────────────────────

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$font = New-Object System.Drawing.Font('Segoe UI', 10)
$bold = New-Object System.Drawing.Font('Segoe UI', 10, [System.Drawing.FontStyle]::Bold)

function New-Lbl([string]$Text) {
  $l = New-Object System.Windows.Forms.Label
  $l.Text = $Text; $l.AutoSize = $true; $l.Anchor = [System.Windows.Forms.AnchorStyles]::Left
  $l.Margin = New-Object System.Windows.Forms.Padding(6, 8, 6, 4)
  return $l
}
function New-Combo([object[]]$Items, $Selected, [int]$Width = 130) {
  $c = New-Object System.Windows.Forms.ComboBox
  $c.DropDownStyle = [System.Windows.Forms.ComboBoxStyle]::DropDownList
  $c.Width = $Width
  foreach ($i in $Items) { [void]$c.Items.Add($i) }
  if ($null -ne $Selected -and $c.Items.Contains($Selected)) { $c.SelectedItem = $Selected } elseif ($c.Items.Count) { $c.SelectedIndex = 0 }
  return $c
}

$form = New-Object System.Windows.Forms.Form
$form.Text = 'Space Lab — تسجيل اللي الجهاز بيبعته'
$form.RightToLeft = [System.Windows.Forms.RightToLeft]::Yes
$form.RightToLeftLayout = $true
$form.Font = $font
$form.StartPosition = 'CenterScreen'
$form.Size = New-Object System.Drawing.Size(900, 700)
$form.MinimumSize = New-Object System.Drawing.Size(760, 600)

$root = New-Object System.Windows.Forms.TableLayoutPanel
$root.Dock = 'Fill'; $root.ColumnCount = 1; $root.RowCount = 7
$root.Padding = New-Object System.Windows.Forms.Padding(12)
for ($i = 0; $i -lt 5; $i++) { [void]$root.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize))) }
[void]$root.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::Percent, 100)))
[void]$root.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize)))
$form.Controls.Add($root)

# how the analyser is connected
$modeBox = New-Object System.Windows.Forms.GroupBox
$modeBox.Text = 'الجهاز متوصل إزاي؟'; $modeBox.AutoSize = $true; $modeBox.Dock = 'Fill'
$modeFlow = New-Object System.Windows.Forms.FlowLayoutPanel
$modeFlow.Dock = 'Fill'; $modeFlow.AutoSize = $true; $modeFlow.FlowDirection = 'TopDown'
$rbSerial = New-Object System.Windows.Forms.RadioButton; $rbSerial.Text = 'كابل سيريال — RS-232 أو USB'; $rbSerial.AutoSize = $true; $rbSerial.Checked = $true
$rbServer = New-Object System.Windows.Forms.RadioButton; $rbServer.Text = 'شبكة: الجهاز هو اللي بيتصل بالكمبيوتر ده'; $rbServer.AutoSize = $true
$rbClient = New-Object System.Windows.Forms.RadioButton; $rbClient.Text = 'شبكة: الكمبيوتر ده هو اللي بيتصل بالجهاز'; $rbClient.AutoSize = $true
$modeFlow.Controls.AddRange(@($rbSerial, $rbServer, $rbClient))
$modeBox.Controls.Add($modeFlow)
$root.Controls.Add($modeBox, 0, 0)

# settings
$grid = New-Object System.Windows.Forms.TableLayoutPanel
$grid.AutoSize = $true; $grid.Dock = 'Fill'; $grid.ColumnCount = 4; $grid.RowCount = 4
$portRow = New-Object System.Windows.Forms.FlowLayoutPanel; $portRow.AutoSize = $true; $portRow.WrapContents = $false; $portRow.Margin = New-Object System.Windows.Forms.Padding(0)
$cbPort = New-Combo @() $null 110
$btnRefresh = New-Object System.Windows.Forms.Button; $btnRefresh.Text = 'تحديث'; $btnRefresh.AutoSize = $true
$portRow.Controls.AddRange(@($cbPort, $btnRefresh))
$cbBaud = New-Combo @(1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200) $Baud
$cbData = New-Combo @(8, 7) $DataBits 70
$cbParity = New-Combo @('None', 'Even', 'Odd') $Parity 90
$cbStop = New-Combo @('One', 'Two') $StopBits 90
$numPort = New-Object System.Windows.Forms.NumericUpDown; $numPort.Minimum = 1; $numPort.Maximum = 65535; $numPort.Value = $TcpPort; $numPort.Width = 100
$txtAddr = New-Object System.Windows.Forms.TextBox; $txtAddr.Width = 160; $txtAddr.Text = $Address; $txtAddr.RightToLeft = 'No'
$lblIps = New-Lbl ((Get-PcAddresses) -join '   ')
$lblIps.RightToLeft = 'No'

$grid.Controls.Add((New-Lbl 'المنفذ'), 0, 0); $grid.Controls.Add($portRow, 1, 0)
$grid.Controls.Add((New-Lbl 'السرعة (Baud)'), 2, 0); $grid.Controls.Add($cbBaud, 3, 0)
$grid.Controls.Add((New-Lbl 'Data bits'), 0, 1); $grid.Controls.Add($cbData, 1, 1)
$grid.Controls.Add((New-Lbl 'Parity'), 2, 1); $grid.Controls.Add($cbParity, 3, 1)
$grid.Controls.Add((New-Lbl 'Stop bits'), 0, 2); $grid.Controls.Add($cbStop, 1, 2)
$grid.Controls.Add((New-Lbl 'البورت (Port)'), 0, 3); $grid.Controls.Add($numPort, 1, 3)
$grid.Controls.Add((New-Lbl 'عنوان الجهاز (IP)'), 2, 3); $grid.Controls.Add($txtAddr, 3, 3)
$root.Controls.Add($grid, 0, 1)

$ipRow = New-Object System.Windows.Forms.FlowLayoutPanel; $ipRow.AutoSize = $true; $ipRow.Dock = 'Fill'
$ipRow.Controls.AddRange(@((New-Lbl 'عنوان الكمبيوتر ده على الشبكة:'), $lblIps))
$root.Controls.Add($ipRow, 0, 2)

# actions
$actions = New-Object System.Windows.Forms.FlowLayoutPanel; $actions.AutoSize = $true; $actions.Dock = 'Fill'
$chkReply = New-Object System.Windows.Forms.CheckBox; $chkReply.Text = 'الرد على الجهاز تلقائياً (ACK) — سيبها متعلّمة'; $chkReply.AutoSize = $true; $chkReply.Checked = (-not $NoReply)
$chkReply.Margin = New-Object System.Windows.Forms.Padding(6, 8, 18, 4)
$btnStart = New-Object System.Windows.Forms.Button; $btnStart.Text = 'ابدأ التسجيل'; $btnStart.AutoSize = $true; $btnStart.Font = $bold
$btnStop = New-Object System.Windows.Forms.Button; $btnStop.Text = 'إيقاف'; $btnStop.AutoSize = $true; $btnStop.Enabled = $false
$btnFolder = New-Object System.Windows.Forms.Button; $btnFolder.Text = 'افتح مجلد التسجيلات'; $btnFolder.AutoSize = $true
$actions.Controls.AddRange(@($chkReply, $btnStart, $btnStop, $btnFolder))
$root.Controls.Add($actions, 0, 3)

$statusRow = New-Object System.Windows.Forms.FlowLayoutPanel; $statusRow.AutoSize = $true; $statusRow.Dock = 'Fill'
$lblStatus = New-Lbl 'جاهز — اختار طريقة التوصيل واضغط ابدأ التسجيل.'; $lblStatus.Font = $bold
$lblGuess = New-Lbl ''
$statusRow.Controls.AddRange(@($lblStatus, $lblGuess))
$root.Controls.Add($statusRow, 0, 4)

$log = New-Object System.Windows.Forms.TextBox
$log.Multiline = $true; $log.ReadOnly = $true; $log.ScrollBars = 'Both'; $log.WordWrap = $false
$log.Dock = 'Fill'; $log.RightToLeft = 'No'; $log.BackColor = [System.Drawing.Color]::White
$log.Font = New-Object System.Drawing.Font('Consolas', 9.5)
$root.Controls.Add($log, 0, 5)

$hint = New-Lbl ('ابعت نتيجة عينة واحدة من الجهاز. لما تظهر هنا اضغط إيقاف، وابعت الملفين اللي في مجلد التسجيلات. ' +
  'لو ما وصلش حاجة خلال دقيقة: جرّب سرعة تانية، أو اتأكد من إعدادات الـ LIS في الجهاز.')
$hint.MaximumSize = New-Object System.Drawing.Size(840, 0)
$root.Controls.Add($hint, 0, 6)

function Update-Ports {
  $current = $cbPort.SelectedItem
  $cbPort.Items.Clear()
  foreach ($p in ([System.IO.Ports.SerialPort]::GetPortNames() | Sort-Object -Unique)) { [void]$cbPort.Items.Add($p) }
  if ($current -and $cbPort.Items.Contains($current)) { $cbPort.SelectedItem = $current }
  elseif ($Port -and $cbPort.Items.Contains($Port)) { $cbPort.SelectedItem = $Port }
  elseif ($cbPort.Items.Count) { $cbPort.SelectedIndex = 0 }
}

function Update-Mode {
  $serial = $rbSerial.Checked
  foreach ($c in @($cbPort, $btnRefresh, $cbBaud, $cbData, $cbParity, $cbStop)) { $c.Enabled = $serial -and -not $script:S }
  $numPort.Enabled = (-not $serial) -and -not $script:S
  $txtAddr.Enabled = $rbClient.Checked -and -not $script:S
  foreach ($c in @($rbSerial, $rbServer, $rbClient, $chkReply)) { $c.Enabled = -not $script:S }
}

$script:S = $null
$script:StatusText = @{
  listening = 'المنفذ مفتوح — في انتظار الجهاز. ابعت نتيجة عينة.'
  waiting = 'في انتظار الجهاز يتصل بالكمبيوتر ده…'
  connecting = 'بيحاول يتصل بالجهاز…'
  connected = 'الجهاز متصل — ابعت نتيجة عينة.'
  receiving = 'بيستلم من الجهاز…'
}

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 60
$timer.Add_Tick({
  if (-not $script:S) { return }
  try {
    $text = Step-Session $script:S
    if ($text) {
      if ($log.TextLength -gt 400000) { $log.Text = $log.Text.Substring($log.TextLength - 200000) }
      $log.AppendText($text)
    }
    $st = $script:StatusText[$script:S.Status]
    if ($st) { $lblStatus.Text = $st + "   (استلمنا $($script:S.Received) بايت)" }
    $lblGuess.Text = 'النوع المتوقع: ' + (Get-Guess $script:S 'ar')
  }
  catch {
    $timer.Stop()
    $msg = $_.Exception.Message
    Close-Session $script:S; $script:S = $null
    $btnStart.Enabled = $true; $btnStop.Enabled = $false; Update-Mode
    $lblStatus.Text = 'وقف بسبب خطأ: ' + $msg
  }
})

$btnStart.Add_Click({
  $mode = if ($rbSerial.Checked) { 'serial' } elseif ($rbServer.Checked) { 'tcp-server' } else { 'tcp-client' }
  if ($mode -eq 'serial' -and -not $cbPort.SelectedItem) { $lblStatus.Text = 'مفيش منفذ سيريال ظاهر. وصّل الكابل واضغط تحديث.'; return }
  if ($mode -eq 'tcp-client' -and -not $txtAddr.Text.Trim()) { $lblStatus.Text = 'اكتب عنوان الجهاز (IP).'; return }
  $settings = @{ Mode = $mode; Port = [string]$cbPort.SelectedItem; Baud = [int]$cbBaud.SelectedItem; DataBits = [int]$cbData.SelectedItem
                 Parity = [string]$cbParity.SelectedItem; StopBits = [string]$cbStop.SelectedItem; TcpPort = [int]$numPort.Value
                 Address = $txtAddr.Text.Trim(); Reply = $chkReply.Checked; OutDir = $OutDir }
  $S = $null
  try {
    $S = New-Session $settings
    $log.Clear()
    $log.AppendText($S.Header)
    $log.AppendText((Open-Link $S))
    $script:S = $S
    $btnStart.Enabled = $false; $btnStop.Enabled = $true; Update-Mode
    $lblStatus.Text = $script:StatusText[$S.Status]
    $timer.Start()
  }
  catch {
    if ($S) { Close-Session $S }
    $lblStatus.Text = Get-ErrorText $_.Exception.Message $settings
  }
})

$btnStop.Add_Click({
  $timer.Stop()
  if ($script:S) {
    $n = $script:S.Received; $g = Get-Guess $script:S 'ar'
    Close-Session $script:S
    $script:S = $null
    $lblStatus.Text = "اتوقف. استلمنا $n بايت — النوع المتوقع: $g. ابعت الملفين اللي في مجلد التسجيلات."
  }
  $btnStart.Enabled = $true; $btnStop.Enabled = $false; Update-Mode
})

$btnFolder.Add_Click({
  $dir = if ($OutDir) { $OutDir } else { Join-Path $PSScriptRoot 'captures' }
  [void](New-Item -ItemType Directory -Force -Path $dir)
  Start-Process explorer.exe $dir
})

$btnRefresh.Add_Click({ Update-Ports })
foreach ($rb in @($rbSerial, $rbServer, $rbClient)) { $rb.Add_CheckedChanged({ Update-Mode }) }
if ($Mode -eq 'tcp-server') { $rbServer.Checked = $true } elseif ($Mode -eq 'tcp-client') { $rbClient.Checked = $true }

$form.Add_FormClosing({ $timer.Stop(); if ($script:S) { Close-Session $script:S; $script:S = $null } })

Update-Ports
Update-Mode

if ($Snapshot) {
  # Script scope: an event handler does not see the locals of the one that added it.
  $script:SnapTimer = New-Object System.Windows.Forms.Timer
  $script:SnapTimer.Interval = 700
  $script:SnapTimer.Add_Tick({
    $script:SnapTimer.Stop()
    $bmp = New-Object System.Drawing.Bitmap($form.Width, $form.Height)
    $form.DrawToBitmap($bmp, (New-Object System.Drawing.Rectangle(0, 0, $form.Width, $form.Height)))
    $bmp.Save($Snapshot, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    $form.Close()
  })
  $form.Add_Shown({ $script:SnapTimer.Start() })
}

[void]$form.ShowDialog()
