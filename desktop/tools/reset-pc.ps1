<#
.SYNOPSIS
  Removes Space Lab from this PC as if it had never been installed - to try installing it again.

.DESCRIPTION
  What it removes (each only if it is there):
    - the Space Lab app (its own uninstaller first, then whatever is left), its settings, caches and
      downloaded updates (%APPDATA%\Space Lab, %LOCALAPPDATA%\Programs\Space Lab), shortcuts, the
      start-with-Windows entry and its "Apps & features" entry;
    - the laboratory server: the SpaceLabServer service, its processes (the bundled node.exe and
      mongod.exe, the WhatsApp gateway), C:\Program Files\SpaceLab and C:\ProgramData\SpaceLab -
      and the data folder on another drive, <X>:\SpaceLab, when the server kept it there (D39) -
      THE LABORATORY'S DATABASE, PICTURES, BACKUPS, LICENCE AND SECRETS;
    - the firewall rules Space Lab made ("Space Lab Server (LAN)", "Space Lab Analyser (TCP n)");
    - the installer's temporary files.

  Before anything is deleted, every log it finds (the installer's, the server's, the app's error
  reports) is copied to a folder on the Desktop, so the errors of an installation can still be read.

  The Node.js and MongoDB that the laboratory server runs are its OWN copies, inside
  C:\Program Files\SpaceLab, and go with it. A Node.js and a MongoDB installed for the whole PC
  go too (their uninstallers, the MongoDB service, C:\Program Files\nodejs and \MongoDB, the npm
  folders, C:\data\db), so the PC is as it was before anything was installed for Space Lab - keep
  them with -KeepSystemNode / -KeepSystemMongoDB. The Visual C++ runtime stays unless asked
  (-IncludeVcRedist): other programs use it. None of the three is EVER removed on the developer's
  PC, where they are the development tools.

.PARAMETER DryRun
  Only list what would be removed. Changes nothing, and needs no administrator rights.

.PARAMETER Yes
  Do not ask to type YES (for a test PC you reset often).

.PARAMETER KeepSystemMongoDB
  Leave a MongoDB installed for the whole PC where it is.

.PARAMETER KeepSystemNode
  Leave a Node.js installed for the whole PC where it is.

.EXAMPLE
  reset-pc.cmd -DryRun
  reset-pc.cmd
  reset-pc.cmd -KeepSystemNode
  reset-pc.cmd -IncludeVcRedist
#>
[CmdletBinding()]
param(
  [switch]$DryRun,
  [switch]$Yes,
  [switch]$KeepSystemMongoDB,
  [switch]$KeepSystemNode,
  # Accepted from before they were the default; they change nothing now.
  [switch]$IncludeSystemMongoDB,
  [switch]$IncludeSystemNode,
  [switch]$IncludeVcRedist,
  # Passed by the script to itself when it asks for administrator rights: the user who RAN it,
  # whose profile holds the app (an elevated window may belong to another account).
  [string]$UserSid,
  [string]$UserAppData,
  [string]$UserLocalAppData,
  [string]$UserDesktop,
  [string]$UserTemp
)

$ErrorActionPreference = 'Continue'

# ---------------------------------------------------------------- who and where
if (-not $UserSid) { $UserSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value }
if (-not $UserAppData) { $UserAppData = $env:APPDATA }
if (-not $UserLocalAppData) { $UserLocalAppData = $env:LOCALAPPDATA }
if (-not $UserDesktop) { $UserDesktop = [Environment]::GetFolderPath('Desktop') }
if (-not $UserTemp) { $UserTemp = $env:TEMP }

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin -and -not $DryRun) {
  Write-Host 'Asking Windows for administrator rights...'
  $pass = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"",
    '-UserSid', $UserSid, '-UserAppData', "`"$UserAppData`"", '-UserLocalAppData', "`"$UserLocalAppData`"",
    '-UserDesktop', "`"$UserDesktop`"", '-UserTemp', "`"$UserTemp`"")
  if ($Yes) { $pass += '-Yes' }
  if ($KeepSystemMongoDB) { $pass += '-KeepSystemMongoDB' }
  if ($KeepSystemNode) { $pass += '-KeepSystemNode' }
  if ($IncludeVcRedist) { $pass += '-IncludeVcRedist' }
  try {
    $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $pass -PassThru -Wait
    exit $p.ExitCode
  } catch {
    Write-Host 'Administrator rights were refused: nothing was changed.' -ForegroundColor Yellow
    exit 1
  }
}

$programFiles = $env:ProgramFiles
$programData = $env:ProgramData
$serverRoot = Join-Path $programFiles 'SpaceLab'
$dataRoot = Join-Path $programData 'SpaceLab'
# D39: the server keeps its data on ANOTHER drive when the PC has one - `<X>:\SpaceLab\server`, the
# folder install.js records in data-location.json. It goes too (this script leaves the PC as if
# nothing was installed): the recorded one, and any `<X>:\SpaceLab` holding a server's folder - a
# Windows reinstalled since has no record of it.
$script:dataElsewhere = @()
$recorded = Join-Path $dataRoot 'data-location.json'
if (Test-Path $recorded) {
  try {
    $dir = [string](Get-Content -Raw -Encoding UTF8 $recorded | ConvertFrom-Json).dataDir
    if ($dir -and -not $dir.ToLowerInvariant().StartsWith($dataRoot.ToLowerInvariant() + '\')) {
      $parent = Split-Path $dir -Parent
      $atRoot = (Split-Path $parent -Parent) -eq [IO.Path]::GetPathRoot($parent)
      $script:dataElsewhere += $(if ((Split-Path $parent -Leaf) -ieq 'SpaceLab' -and $atRoot) { $parent } else { $dir })
    }
  } catch {}
}
foreach ($drive in @(Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue)) {
  $candidate = Join-Path $drive.Root 'SpaceLab'
  if (Test-Path (Join-Path $candidate 'server\server.json')) { $script:dataElsewhere += $candidate }
}
$script:dataElsewhere = @($script:dataElsewhere | Where-Object { $_ } | Sort-Object -Unique)
# The app's folder: electron-builder names it after the package (space-lab-desktop); the uninstall
# entry's own path is added below, so a folder of another name is found too.
$appDirs = @((Join-Path $UserLocalAppData 'Programs\space-lab-desktop'), (Join-Path $UserLocalAppData 'Programs\Space Lab'))
$userData = Join-Path $UserAppData 'Space Lab'
$userHive = "Registry::HKEY_USERS\$UserSid"
$serviceName = 'SpaceLabServer'

# The developer's PC: its Node.js and MongoDB are the development tools - never removed from here.
$developerPc = (Test-Path 'D:\Back-End\space-sass') -or (Test-Path 'D:\Front-End\Front Apps\desktop')

# What the whole PC has besides Space Lab: Node.js and MongoDB go unless kept, Visual C++ only when asked.
$removeSystemMongo = -not $KeepSystemMongoDB
$removeSystemNode = -not $KeepSystemNode
$removeVcRedist = [bool]$IncludeVcRedist
$systemMongoFolders = @((Join-Path $programFiles 'MongoDB'), 'C:\data\db', 'C:\data\log', (Join-Path $UserLocalAppData 'Programs\mongosh'))
$systemNodeFolders = @((Join-Path $programFiles 'nodejs'), (Join-Path $UserAppData 'npm'), (Join-Path $UserLocalAppData 'npm-cache'))

# ---------------------------------------------------------------- what is here
function Get-UninstallEntries([string]$pattern) {
  $roots = @(
    "$userHive\Software\Microsoft\Windows\CurrentVersion\Uninstall",
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'
  )
  foreach ($root in $roots) {
    if (-not (Test-Path $root)) { continue }
    foreach ($key in Get-ChildItem $root -ErrorAction SilentlyContinue) {
      $p = Get-ItemProperty $key.PSPath -ErrorAction SilentlyContinue
      if ($p -and $p.DisplayName -and ($p.DisplayName -like $pattern)) {
        [pscustomobject]@{ Name = $p.DisplayName; Key = $key.PSPath; Uninstall = $p.UninstallString; Quiet = $p.QuietUninstallString }
      }
    }
  }
}

function Get-FirewallRules {
  # Read through the firewall's own COM object: Get-NetFirewallRule run without administrator
  # rights returns no rule at all.
  try {
    $policy = New-Object -ComObject HNetCfg.FwPolicy2
    @($policy.Rules | Where-Object { $_.Name -like 'Space Lab*' } | ForEach-Object { $_.Name }) | Sort-Object -Unique
  } catch { @() }
}

function Get-OurProcesses {
  $roots = @($serverRoot, $dataRoot) + $script:dataElsewhere + $script:appDirs | ForEach-Object { $_.ToLowerInvariant() + '\' }
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $path = [string]$_.ExecutablePath
    $path -and ($roots | Where-Object { $path.ToLowerInvariant().StartsWith($_) })
  }
}

function Get-RunEntries {
  $key = "$userHive\Software\Microsoft\Windows\CurrentVersion\Run"
  if (-not (Test-Path $key)) { return @() }
  $props = Get-ItemProperty $key -ErrorAction SilentlyContinue
  @($props.PSObject.Properties | Where-Object { $_.Value -is [string] -and $_.Value -like '*Space Lab.exe*' } | ForEach-Object { $_.Name })
}

function Get-InstallLocationKeys {
  # electron-builder keeps the app's folder under HKCU\Software\<its id>.
  $software = "$userHive\Software"
  @(Get-ChildItem $software -ErrorAction SilentlyContinue | Where-Object {
      $loc = [string](Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue).InstallLocation
      $loc -and ($script:appDirs | Where-Object { $loc.TrimEnd('\') -ieq $_.TrimEnd('\') })
    } | ForEach-Object { $_.PSPath })
}

# Where the uninstaller of each "Space Lab" entry sits is the app's folder, whatever its name.
foreach ($entry in @(Get-UninstallEntries 'Space Lab*')) {
  $match = [regex]::Match([string]$entry.Uninstall, '^\s*"([^"]+)"')
  if ($match.Success) { $script:appDirs += (Split-Path $match.Groups[1].Value -Parent) }
}
$script:appDirs = @($script:appDirs | Sort-Object -Unique)

function Get-Inventory {
  $folders = @($serverRoot, $dataRoot, $userData) + $script:dataElsewhere + $script:appDirs + @(
    Get-ChildItem $UserLocalAppData -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'space-lab*' } | ForEach-Object { $_.FullName }
  )
  $shortcuts = @(
    (Join-Path $UserDesktop 'Space Lab.lnk'),
    (Join-Path $env:PUBLIC 'Desktop\Space Lab.lnk'),
    (Join-Path $UserAppData 'Microsoft\Windows\Start Menu\Programs\Space Lab.lnk'),
    (Join-Path $programData 'Microsoft\Windows\Start Menu\Programs\Space Lab.lnk')
  )
  $inv = [ordered]@{
    Service      = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
    Processes    = $(
      $ours = @(Get-OurProcesses)
      $known = @($ours | ForEach-Object { $_.ProcessId })
      # The app by name too, should it run from a folder not listed - once each.
      $ours + @(Get-Process -Name 'Space Lab' -ErrorAction SilentlyContinue | Where-Object { $known -notcontains $_.Id })
    )
    Folders      = @($folders | Where-Object { $_ -and (Test-Path $_) } | Sort-Object -Unique)
    Shortcuts    = @($shortcuts | Where-Object { Test-Path $_ })
    TempFiles    = @(Get-ChildItem $UserTemp -Filter 'space-lab-install-*' -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
    Uninstall    = @(Get-UninstallEntries 'Space Lab*')
    InstallKeys  = @(Get-InstallLocationKeys)
    RunEntries   = @(Get-RunEntries)
    Firewall     = @(Get-FirewallRules)
    SystemMongo  = @()
    SystemNode   = @()
    VcRedist     = @()
  }
  if ($removeSystemMongo) {
    $inv.SystemMongo = @(Get-UninstallEntries 'MongoDB*') + @(Get-UninstallEntries 'mongosh*') +
      @(Get-Service -Name 'MongoDB' -ErrorAction SilentlyContinue | ForEach-Object { "service $($_.Name)" }) +
      @($systemMongoFolders | Where-Object { Test-Path $_ })
  }
  if ($removeSystemNode) {
    $inv.SystemNode = @(Get-UninstallEntries 'Node.js*') + @($systemNodeFolders | Where-Object { Test-Path $_ })
  }
  if ($removeVcRedist) {
    $inv.VcRedist = @(Get-UninstallEntries 'Microsoft Visual C++ 20*Redistributable (x64)*')
  }
  $inv
}

function Show-Inventory($inv) {
  $any = $false
  Write-Host ''
  Write-Host 'Space Lab on this PC:' -ForegroundColor Cyan
  if ($inv.Service) { Write-Host "  - service $serviceName ($($inv.Service.Status))"; $any = $true }
  foreach ($p in $inv.Processes) {
    $name = if ($p.ExecutablePath) { $p.ExecutablePath } else { "$($p.ProcessName).exe" }
    $id = if ($p.ProcessId) { $p.ProcessId } else { $p.Id }
    Write-Host "  - running: $name (pid $id)"; $any = $true
  }
  foreach ($f in $inv.Folders) {
    $mb = [math]::Round(((Get-ChildItem $f -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum / 1MB), 1)
    Write-Host "  - folder: $f ($mb MB)"; $any = $true
  }
  foreach ($s in $inv.Shortcuts) { Write-Host "  - shortcut: $s"; $any = $true }
  foreach ($t in $inv.TempFiles) { Write-Host "  - installer temp file: $t"; $any = $true }
  foreach ($u in $inv.Uninstall) { Write-Host "  - Apps & features: $($u.Name)"; $any = $true }
  foreach ($k in $inv.InstallKeys) { Write-Host "  - registry: $k"; $any = $true }
  foreach ($r in $inv.RunEntries) { Write-Host "  - starts with Windows: $r"; $any = $true }
  foreach ($r in $inv.Firewall) { Write-Host "  - firewall rule: $r"; $any = $true }
  foreach ($m in $inv.SystemMongo) { $n = if ($m.Name) { $m.Name } else { $m }; Write-Host "  - SYSTEM MongoDB: $n" -ForegroundColor Yellow; $any = $true }
  foreach ($m in $inv.SystemNode) { $n = if ($m.Name) { $m.Name } else { $m }; Write-Host "  - SYSTEM Node.js: $n" -ForegroundColor Yellow; $any = $true }
  foreach ($m in $inv.VcRedist) { Write-Host "  - Visual C++ runtime: $($m.Name)" -ForegroundColor Yellow; $any = $true }
  if (-not $any) { Write-Host '  (nothing - Space Lab is not on this PC)' -ForegroundColor Green }
  return $any
}

# ---------------------------------------------------------------- removing
function Remove-Tree([string]$path) {
  for ($try = 1; $try -le 4 -and (Test-Path $path); $try++) {
    Remove-Item -LiteralPath $path -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path $path) {
      # Paths past 260 characters (node_modules): robocopy an empty folder over it, then remove it.
      $empty = Join-Path $env:TEMP ('space-lab-empty-' + [guid]::NewGuid().ToString('N'))
      New-Item -ItemType Directory -Path $empty -Force | Out-Null
      & robocopy.exe $empty $path /MIR /NJH /NJS /NFL /NDL /NP /R:1 /W:1 | Out-Null
      Remove-Item -LiteralPath $empty -Recurse -Force -ErrorAction SilentlyContinue
      Remove-Item -LiteralPath $path -Recurse -Force -ErrorAction SilentlyContinue
    }
    if (Test-Path $path) { Start-Sleep -Seconds 2 }
  }
  if (Test-Path $path) {
    Write-Host "  ! could not remove $path (a file is still in use - restart the PC and run this again)" -ForegroundColor Red
    return $false
  }
  Write-Host "  removed $path"
  return $true
}

function Invoke-Uninstall($entry, [string]$extra) {
  $cmd = if ($entry.Quiet) { $entry.Quiet } else { $entry.Uninstall }
  if (-not $cmd) { return }
  if ($cmd -match '(?i)msiexec') {
    $code = [regex]::Match($cmd, '\{[0-9A-Fa-f-]+\}').Value
    if ($code) {
      Start-Process msiexec.exe -ArgumentList "/x $code /qn /norestart" -Wait
      Write-Host "  uninstalled $($entry.Name)"
    }
    return
  }
  $exe = $null
  $rest = ''
  $quoted = [regex]::Match($cmd, '^\s*"([^"]+)"\s*(.*)$')
  if ($quoted.Success) {
    $exe = $quoted.Groups[1].Value; $rest = $quoted.Groups[2].Value
  } else {
    $plain = [regex]::Match($cmd, '^\s*(\S+)\s*(.*)$')
    if ($plain.Success) { $exe = $plain.Groups[1].Value; $rest = $plain.Groups[2].Value }
  }
  if ($exe -and (Test-Path $exe)) {
    $arguments = ($rest + ' ' + $extra).Trim()
    if ($arguments) { Start-Process -FilePath $exe -ArgumentList $arguments -Wait -ErrorAction SilentlyContinue }
    else { Start-Process -FilePath $exe -Wait -ErrorAction SilentlyContinue }
    Write-Host "  uninstalled $($entry.Name)"
  }
}

function Save-Logs {
  $stamp = Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'
  $out = Join-Path $UserDesktop "SpaceLab-logs-$stamp"
  $sources = @(
    @{ From = (Join-Path $dataRoot 'server\logs'); To = 'server-logs' },
    @{ From = (Join-Path $dataRoot 'server\status.json'); To = 'server-status.json' },
    @{ From = (Join-Path $userData 'errors'); To = 'app-errors' },
    @{ From = (Join-Path $userData 'logs'); To = 'app-logs' }
  )
  # A data folder on another drive (D39) keeps its server's logs there.
  $n = 0
  foreach ($elsewhere in $script:dataElsewhere) {
    $n++
    $sources += @{ From = (Join-Path $elsewhere 'server\logs'); To = "server-logs-$n" }
    $sources += @{ From = (Join-Path $elsewhere 'server\status.json'); To = "server-status-$n.json" }
  }
  $found = 0
  New-Item -ItemType Directory -Path $out -Force | Out-Null
  foreach ($s in $sources) {
    if (Test-Path $s.From) { Copy-Item -LiteralPath $s.From -Destination (Join-Path $out $s.To) -Recurse -Force -ErrorAction SilentlyContinue; $found++ }
  }
  $installerLogs = @(Get-ChildItem $UserTemp -Filter 'space-lab-install-*.log' -ErrorAction SilentlyContinue) + @(Get-ChildItem $UserTemp -Filter 'space-lab-install-*.out.json' -ErrorAction SilentlyContinue)
  foreach ($log in $installerLogs) { Copy-Item -LiteralPath $log.FullName -Destination $out -Force -ErrorAction SilentlyContinue; $found++ }
  if (Test-Path $serverRoot) {
    $programLogs = Get-ChildItem $serverRoot -Recurse -Filter '*.log' -File -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notlike '*\node_modules\*' } | Select-Object -First 50
    foreach ($log in $programLogs) { Copy-Item -LiteralPath $log.FullName -Destination (Join-Path $out ('program-' + $log.Name)) -Force -ErrorAction SilentlyContinue; $found++ }
  }
  if ($found -eq 0) { Remove-Item -LiteralPath $out -Recurse -Force -ErrorAction SilentlyContinue; Write-Host '  no logs to keep'; return }
  # Never the secrets: they are not logs, and they open the laboratory's data.
  Get-ChildItem $out -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '(?i)secret|\.pem$|passphrase' } | Remove-Item -Force -ErrorAction SilentlyContinue
  Write-Host "  logs kept in $out" -ForegroundColor Green
}

# ---------------------------------------------------------------- run
if ($developerPc -and ($removeSystemMongo -or $removeSystemNode -or $removeVcRedist)) {
  Write-Host ''
  Write-Host 'This is the developer PC: its Node.js, MongoDB and Visual C++ are the development tools, and are left alone.' -ForegroundColor Yellow
  $removeSystemMongo = $false; $removeSystemNode = $false; $removeVcRedist = $false
}

$inventory = Get-Inventory
$anything = Show-Inventory $inventory
if (-not $anything) { exit 0 }
if ($DryRun) { Write-Host ''; Write-Host 'Dry run: nothing was changed.' -ForegroundColor Cyan; exit 0 }

Write-Host ''
Write-Host 'This deletes the laboratory on this PC - its database, pictures, backups and licence - for good.' -ForegroundColor Red
$backupFolders = @((Join-Path $dataRoot 'server\backups')) + @($script:dataElsewhere | ForEach-Object { Join-Path $_ 'server\backups' })
Write-Host "Copy the backups ($($backupFolders -join ', ')) somewhere else first if the data matters." -ForegroundColor Red
if (-not $Yes) {
  $typed = Read-Host 'Type YES to remove everything listed above'
  if ($typed -ne 'YES') { Write-Host 'Nothing was changed.'; exit 1 }
}

Write-Host ''
Write-Host 'Keeping the logs...' -ForegroundColor Cyan
Save-Logs

Write-Host 'Stopping Space Lab...' -ForegroundColor Cyan
Get-Process -Name 'Space Lab' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
if ($inventory.Service) {
  Stop-Service -Name $serviceName -Force -ErrorAction SilentlyContinue
  for ($i = 0; $i -lt 30 -and (Get-Service -Name $serviceName -ErrorAction SilentlyContinue).Status -ne 'Stopped'; $i++) { Start-Sleep -Seconds 1 }
}
Get-OurProcesses | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2

if ($inventory.Service) {
  $winsw = Join-Path $serverRoot 'Server\SpaceLabServer.exe'
  if (Test-Path $winsw) { & $winsw uninstall | Out-Null }
  if (Get-Service -Name $serviceName -ErrorAction SilentlyContinue) { & sc.exe delete $serviceName | Out-Null }
  Write-Host "  service $serviceName removed"
}

Write-Host 'Removing the app...' -ForegroundColor Cyan
foreach ($entry in $inventory.Uninstall) { Invoke-Uninstall $entry '/S' }
# The app's uninstaller hands over to a copy of itself and returns at once: wait for it to finish.
for ($i = 0; $i -lt 60 -and ($script:appDirs | Where-Object { Test-Path (Join-Path $_ 'Uninstall Space Lab.exe') }); $i++) { Start-Sleep -Seconds 1 }
foreach ($key in $inventory.InstallKeys) { Remove-Item -LiteralPath $key -Recurse -Force -ErrorAction SilentlyContinue; Write-Host "  removed $key" }
foreach ($entry in $inventory.Uninstall) { if (Test-Path $entry.Key) { Remove-Item -LiteralPath $entry.Key -Recurse -Force -ErrorAction SilentlyContinue } }
foreach ($name in $inventory.RunEntries) {
  Remove-ItemProperty -Path "$userHive\Software\Microsoft\Windows\CurrentVersion\Run" -Name $name -ErrorAction SilentlyContinue
  Write-Host "  no longer starts with Windows ($name)"
}
foreach ($s in $inventory.Shortcuts) { Remove-Item -LiteralPath $s -Force -ErrorAction SilentlyContinue; Write-Host "  removed $s" }

Write-Host 'Removing the folders...' -ForegroundColor Cyan
$failed = 0
foreach ($f in $inventory.Folders) { if (-not (Remove-Tree $f)) { $failed++ } }
foreach ($t in $inventory.TempFiles) { Remove-Item -LiteralPath $t -Force -ErrorAction SilentlyContinue }

Write-Host 'Removing the firewall rules...' -ForegroundColor Cyan
try {
  $policy = New-Object -ComObject HNetCfg.FwPolicy2
  foreach ($name in $inventory.Firewall) {
    # One rule name may be there several times (one per profile): remove until none is left.
    for ($i = 0; $i -lt 10 -and ($policy.Rules | Where-Object { $_.Name -eq $name }); $i++) { $policy.Rules.Remove($name) }
    Write-Host "  removed rule $name"
  }
} catch { Write-Host "  ! could not change the firewall: $($_.Exception.Message)" -ForegroundColor Red }
if ($inventory.Firewall | Where-Object { $_ -like 'Space Lab Analyser*' }) {
  Write-Host '  note: "Set up this PC" for an analyser may have added an IP address to the network adapter.' -ForegroundColor Yellow
  Write-Host '        See them with:  Get-NetIPAddress -AddressFamily IPv4 | ft InterfaceAlias,IPAddress,PrefixOrigin' -ForegroundColor Yellow
}

if ($inventory.SystemMongo.Count) {
  Write-Host 'Removing the system MongoDB...' -ForegroundColor Cyan
  if (Get-Service -Name 'MongoDB' -ErrorAction SilentlyContinue) { Stop-Service -Name 'MongoDB' -Force -ErrorAction SilentlyContinue; & sc.exe delete MongoDB | Out-Null }
  # Whatever the MongoDB installer was, its processes go first: a running mongod holds C:\data\db.
  Get-Process -Name 'mongod', 'mongos', 'mongosh' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  foreach ($entry in @($inventory.SystemMongo | Where-Object { $_.Name })) { Invoke-Uninstall $entry '' }
  foreach ($f in $systemMongoFolders) { if (Test-Path $f) { if (-not (Remove-Tree $f)) { $failed++ } } }
  # C:\data held nothing but MongoDB's folders: gone with them when it is empty.
  if ((Test-Path 'C:\data') -and -not (Get-ChildItem 'C:\data' -Force -ErrorAction SilentlyContinue)) { Remove-Item 'C:\data' -Force -ErrorAction SilentlyContinue }
}
if ($inventory.SystemNode.Count) {
  Write-Host 'Removing the system Node.js...' -ForegroundColor Cyan
  Get-Process -Name 'node' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  foreach ($entry in @($inventory.SystemNode | Where-Object { $_.Name })) { Invoke-Uninstall $entry '' }
  foreach ($f in $systemNodeFolders) { if (Test-Path $f) { if (-not (Remove-Tree $f)) { $failed++ } } }
}
if ($inventory.VcRedist.Count) {
  Write-Host 'Removing the Visual C++ runtime...' -ForegroundColor Cyan
  foreach ($entry in $inventory.VcRedist) { Invoke-Uninstall $entry '/uninstall /quiet /norestart' }
}

Write-Host ''
Write-Host 'Checking again...' -ForegroundColor Cyan
$left = Show-Inventory (Get-Inventory)
Write-Host ''
if ($left -or $failed) {
  Write-Host 'Something is left (above). Restart the PC and run this again.' -ForegroundColor Yellow
  Read-Host 'Press Enter to close' | Out-Null
  exit 2
}
Write-Host 'Done: Space Lab is no longer on this PC. You can install it again.' -ForegroundColor Green
Read-Host 'Press Enter to close' | Out-Null
exit 0
