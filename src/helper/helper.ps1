# Island - script compagnon Windows
# Un seul process PowerShell qui reste ouvert :
#  - suit la musique (controles media de Windows / SMTC)
#  - lit et regle le volume, detecte la sortie audio active
#  - detecte les applis en plein ecran
#  - remet une appli au premier plan
# Sortie : une ligne JSON par message sur stdout.
# Entree (stdin), une commande par ligne :
#   toggle | next | prev | seek <ms> | shuffle | repeat | select <id> | focus <id>
#   vol <0-100> | volstep <+/-n> | mute | hwnd <handle de la fenetre de l'ile>

$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

# ---------------------------------------------------------------- Natif (C#)
Add-Type -Language CSharp -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;

[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float level, Guid ctx);
  int j();
  int GetMasterVolumeLevelScalar(out float level);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, Guid ctx);
  int GetMute(out bool mute);
}
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  int Activate(ref Guid id, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object obj);
  int OpenPropertyStore(int access, out IntPtr store);
  int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
}
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int f();
  int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject { }

// Sessions audio : quelles applis ont un flux micro (ou son) ouvert en ce moment
[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2 {
  int f(); int g();
  int GetSessionEnumerator(out IAudioSessionEnumerator e);
}
[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator {
  int GetCount(out int n);
  int GetSession(int i, out IAudioSessionControl2 s);
}
[ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2 {
  int GetState(out int state);
  int a(); int b(); int c(); int d(); int e(); int f2(); int g2(); int h2();
  int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
  int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
  int GetProcessId(out uint pid);
}

public static class IslandNative {
  // flow : 0 = sortie (haut-parleurs), 1 = entree (micro) ; role : 0 = console, 1 = multimedia, 2 = communications
  static IMMDevice Device(int flow = 0, int role = 1) {
    var en = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
    IMMDevice dev;
    Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(flow, role, out dev));
    return dev;
  }
  // Les objets audio sont gardes 2 s en cache (avant : recrees 3 fois toutes les 200 ms)
  static IAudioEndpointVolume[] cache = new IAudioEndpointVolume[6];
  static DateTime[] cacheAt = new DateTime[6];
  static IAudioEndpointVolume Vol(int flow = 0, int role = 1) {
    int k = flow * 3 + role;
    if (cache[k] != null && (DateTime.UtcNow - cacheAt[k]).TotalMilliseconds < 2000) return cache[k];
    object o;
    var id = typeof(IAudioEndpointVolume).GUID;
    Marshal.ThrowExceptionForHR(Device(flow, role).Activate(ref id, 23, IntPtr.Zero, out o));
    var v = (IAudioEndpointVolume)o;
    cache[k] = v; cacheAt[k] = DateTime.UtcNow;
    return v;
  }
  // Micro : on coupe/reactive le micro par defaut ET celui des communications (Discord, Teams...)
  public static bool GetMicMute() { bool m; Vol(1, 2).GetMute(out m); return m; }
  public static void SetMicMute(bool m) {
    try { Vol(1, 0).SetMute(m, Guid.Empty); } catch { }
    try { Vol(1, 2).SetMute(m, Guid.Empty); } catch { }
  }
  [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();

  // Noms des processus qui ont une session audio ACTIVE sur le peripherique par defaut
  // flow 1 = micro (role 0 console, 2 communications), flow 0 = haut-parleurs
  public static string ActiveSessions(int flow, int role) {
    var names = new System.Collections.Generic.List<string>();
    IMMDevice dev = Device(flow, role);
    object o;
    var iid = typeof(IAudioSessionManager2).GUID;
    Marshal.ThrowExceptionForHR(dev.Activate(ref iid, 23, IntPtr.Zero, out o));
    var mgr = (IAudioSessionManager2)o;
    IAudioSessionEnumerator en;
    Marshal.ThrowExceptionForHR(mgr.GetSessionEnumerator(out en));
    int n; en.GetCount(out n);
    for (int i = 0; i < n; i++) {
      IAudioSessionControl2 sc;
      if (en.GetSession(i, out sc) != 0 || sc == null) continue;
      int state; sc.GetState(out state);
      uint pid; sc.GetProcessId(out pid);
      if (state == 1 && pid != 0) {
        try {
          string name = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName;
          if (!names.Contains(name)) names.Add(name);
        } catch { }
      }
    }
    return string.Join(",", names.ToArray());
  }
  public static float GetVolume() { float v; Vol().GetMasterVolumeLevelScalar(out v); return v; }
  public static void SetVolume(float v) {
    if (v < 0) v = 0; if (v > 1) v = 1;
    var vol = Vol(); vol.SetMute(false, Guid.Empty); vol.SetMasterVolumeLevelScalar(v, Guid.Empty);
  }
  public static bool GetMute() { bool m; Vol().GetMute(out m); return m; }
  public static void SetMute(bool m) { Vol().SetMute(m, Guid.Empty); }
  public static string DeviceId() { string id; Device().GetId(out id); return id; }

  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
  [DllImport("user32.dll")] static extern IntPtr GetDesktopWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int idx);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

  // Vrai si la fenetre au premier plan est en plein ecran sur le meme ecran que l'ile
  public static bool IsFullscreen(long islandHwnd) {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero || h == GetShellWindow() || h == GetDesktopWindow()) return false;
    var cls = new StringBuilder(256); GetClassName(h, cls, 256);
    string c = cls.ToString();
    if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd" ||
        c == "XamlExplorerHostIslandWindow" || c == "Windows.UI.Core.CoreWindow") return false;
    // Fenetre simplement agrandie (avec barre de titre) : pas du plein ecran
    const int WS_CAPTION = 0x00C00000;
    if (IsZoomed(h) && (GetWindowLong(h, -16) & WS_CAPTION) == WS_CAPTION) return false;
    IntPtr mon = MonitorFromWindow(h, 2);
    if (islandHwnd != 0 && mon != MonitorFromWindow(new IntPtr(islandHwnd), 2)) return false;
    var mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
    RECT r;
    if (!GetMonitorInfo(mon, ref mi) || !GetWindowRect(h, out r)) return false;
    return r.Left <= mi.rcMonitor.Left && r.Top <= mi.rcMonitor.Top &&
           r.Right >= mi.rcMonitor.Right && r.Bottom >= mi.rcMonitor.Bottom;
  }

  public static void Focus(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    // Petite pression sur Alt : Windows autorise alors le changement de premier plan
    keybd_event(0x12, 0, 0, UIntPtr.Zero);
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
    SetForegroundWindow(h);
  }
}
'@

# ---------------------------------------------------------------- WinRT
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]

$mgrType    = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$propsType  = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$streamType = [Windows.Storage.Streams.IRandomAccessStreamWithContentType]

$asTaskOp = [System.WindowsRuntimeSystemExtensions].GetMethods() |
  Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
                 $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } |
  Select-Object -First 1
$asTaskProg = [System.WindowsRuntimeSystemExtensions].GetMethods() |
  Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
                 $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperationWithProgress`2' } |
  Select-Object -First 1
$null = [Windows.Storage.Streams.Buffer, Windows.Storage.Streams, ContentType = WindowsRuntime]

function Await($op, [Type]$type) {
  if ($null -eq $op) { return $null }
  try {
    $task = $asTaskOp.MakeGenericMethod($type).Invoke($null, @($op))
    if (-not $task.Wait(3000)) { return $null }
    return $task.Result
  } catch { return $null }
}

function Send($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 5))
  [Console]::Out.Flush()
}

# Messages de diagnostic (ecrits dans island.log par l'appli)
function Log([string]$m) { Send @{ type = 'log'; message = $m } }

$mgr = Await ($mgrType::RequestAsync()) $mgrType
if ($null -eq $mgr) { Send @{ type = 'error'; message = 'Controles media de Windows inaccessibles' } }

# ---------------------------------------------------------------- Musique
$script:selected = $null      # source choisie (pastille cliquee ou derniere source lancee)
$script:prevPlaying = @{}
$script:firstPass = $true

function Is-Playing($s) {
  try { return $s.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing' } catch { return $false }
}

function Get-Sessions { if ($mgr) { return @($mgr.GetSessions()) } else { return @() } }

# La source choisie reste pilotee meme en pause (corrige : on peut relancer Spotify
# apres l'avoir mis en pause alors que YouTube joue).
function Get-Target {
  $sessions = Get-Sessions
  if ($sessions.Count -eq 0) { return $null }
  if ($script:selected) {
    $sel = $sessions | Where-Object { $_.SourceAppUserModelId -eq $script:selected } | Select-Object -First 1
    if ($sel) { return $sel }
    $script:selected = $null
  }
  $cur = $mgr.GetCurrentSession()
  if ($cur -and (Is-Playing $cur)) { return $cur }
  $any = $sessions | Where-Object { Is-Playing $_ } | Select-Object -First 1
  if ($any) { return $any }
  if ($cur) { return $cur }
  return $sessions[0]
}

# Pochette : on essaie 3 facons de lire l'image fournie par l'appli
$script:artErrors = @{}
function Art-Fail([string]$how, $err) {
  if (-not $script:artErrors.ContainsKey($how)) {
    $script:artErrors[$how] = $true
    Log "Pochette ($how) : $err"
  }
}

# Ferme un objet Windows sans dependre de .Dispose() (absent sous PowerShell 5.1)
function Close-Com($o) {
  if ($null -eq $o) { return }
  try { ([IDisposable]$o).Dispose() } catch { }
  try { $null = [System.Runtime.InteropServices.Marshal]::ReleaseComObject($o) } catch { }
}

function Open-Thumb($ref) {
  $st = Await ($ref.OpenReadAsync()) $streamType
  if ($null -eq $st) { Art-Fail 'OpenRead' 'aucun flux' }
  return $st
}

# Chaque methode ouvre son propre flux (un flux lu ne peut pas etre relu sans Seek,
# et Seek n'est pas accessible depuis PowerShell 5.1).
function Get-ArtBytes($ref) {
  # 1) DataReader (la methode utilisee par Ripple)
  $stream = $null
  try {
    $stream = Open-Thumb $ref
    if ($stream) {
      $size = [uint32]$stream.Size
      if ($size -gt 0) {
        $reader = New-Object Windows.Storage.Streams.DataReader($stream)
        $loaded = Await ($reader.LoadAsync($size)) ([uint32])
        $bytes = New-Object byte[] $size
        $reader.ReadBytes($bytes)
        Close-Com $reader
        Close-Com $stream
        if ($bytes.Length -gt 16 -and ($bytes[0] -ne 0 -or $bytes[1] -ne 0)) { return ,$bytes }
        Art-Fail 'DataReader' "lecture vide (charge : $loaded / $size)"
      } else { Art-Fail 'DataReader' 'taille 0' }
    }
  } catch { Art-Fail 'DataReader' $_.Exception.Message }
  Close-Com $stream

  # 2) Flux .NET
  $stream = $null
  try {
    $stream = Open-Thumb $ref
    if ($stream) {
      $net = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
      $ms = New-Object System.IO.MemoryStream
      $net.CopyTo($ms)
      $bytes = $ms.ToArray()
      $net.Close()
      Close-Com $stream
      if ($bytes.Length -gt 16) { return ,$bytes }
      Art-Fail 'AsStreamForRead' 'flux vide'
    }
  } catch { Art-Fail 'AsStreamForRead' $_.Exception.Message }
  Close-Com $stream

  # 3) Tampon WinRT
  $stream = $null
  try {
    $stream = Open-Thumb $ref
    if ($stream) {
      $size = [uint32]$stream.Size
      $buf = New-Object Windows.Storage.Streams.Buffer($size)
      $op = ([Windows.Storage.Streams.IInputStream]$stream).ReadAsync($buf, $size, 0)
      $task = $asTaskProg.MakeGenericMethod([Windows.Storage.Streams.IBuffer], [uint32]).Invoke($null, @($op))
      $null = $task.Wait(3000)
      $bytes = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::ToArray($task.Result)
      Close-Com $stream
      if ($bytes.Length -gt 16) { return ,$bytes }
      Art-Fail 'Buffer' 'tampon vide'
    }
  } catch { Art-Fail 'Buffer' $_.Exception.Message }
  Close-Com $stream
  return $null
}

function Get-Art($props) {
  try {
    $ref = $props.Thumbnail
    if ($null -eq $ref) { return '' }
    $bytes = Get-ArtBytes $ref
    if (-not $bytes) { return '' }
    $mime = 'image/png'
    if ($bytes[0] -eq 0xFF -and $bytes[1] -eq 0xD8) { $mime = 'image/jpeg' }
    elseif ($bytes[0] -eq 0x52 -and $bytes[1] -eq 0x49) { $mime = 'image/webp' }
    elseif ($bytes[0] -eq 0x42 -and $bytes[1] -eq 0x4D) { $mime = 'image/bmp' }
    if (-not $script:artOk) { $script:artOk = $true; Log "Pochette lue avec succes ($($bytes.Length) octets, $mime)" }
    return "data:$mime;base64," + [Convert]::ToBase64String($bytes)
  } catch { Art-Fail 'Get-Art' $_.Exception.Message; return '' }
}

function Focus-Source([string]$id) {
  $l = $id.ToLower()
  $name =
    if ($l -match 'spotify') { 'Spotify' }
    elseif ($l -match 'msedge') { 'msedge' }
    elseif ($l -match 'chrome') { 'chrome' }
    elseif ($l -match '308046b0af4a39cb|firefox') { 'firefox' }
    elseif ($l -match 'opera') { 'opera' }
    elseif ($l -match 'brave') { 'brave' }
    elseif ($l -match 'deezer') { 'Deezer' }
    elseif ($l -match 'applemusic') { 'AppleMusic' }
    elseif ($l -match 'vlc') { 'vlc' }
    elseif ($l -match 'discord') { 'Discord' }
    elseif ($l -match 'whatsapp') { 'WhatsApp' }
    elseif ($l -match 'telegram') { 'Telegram' }
    elseif ($l -match 'signal') { 'Signal' }
    elseif ($l -match 'slack') { 'slack' }
    elseif ($l -match 'teams') { @('ms-teams', 'Teams') }
    elseif ($l -match 'outlook|olk') { @('olk', 'OUTLOOK') }
    elseif ($l -match 'thunderbird') { 'thunderbird' }
    elseif ($l -match 'steam') { 'steam' }
    else { ($id -split '[!\\]')[0] -replace '\.exe$', '' }
  $p = Get-Process -Name $name | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1
  if ($p) { [IslandNative]::Focus($p.MainWindowHandle); return }
  # Appli reduite dans la zone de notification ou appli du Store
  if ($l -match 'spotify') { Start-Process 'spotify:'; return }
  if ($id -match '!') { Start-Process "shell:AppsFolder\$id" }
}

# ---------------------------------------------------------------- Sortie audio
$script:outputCache = @{}
function Get-OutputName {
  try {
    $id = [IslandNative]::DeviceId()
    if ($script:outputCache.ContainsKey($id)) { return $script:outputCache[$id] }
    $guid = ($id -split '\.')[-1]
    $key = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render\$guid\Properties"
    $p = Get-ItemProperty -Path $key
    $desc = $p.'{a45c254e-df1c-4efd-8020-67d146a850e0},2'   # ex : Casque
    $iface = $p.'{b3f8fa53-0004-438e-9003-51a46e139bfc},6'  # ex : AirPods Pro
    $name = if ($desc -and $iface) { "$desc ($iface)" } elseif ($iface) { $iface } else { [string]$desc }
    $script:outputCache[$id] = $name
    return $name
  } catch { return '' }
}

# ---------------------------------------------------------------- Camera / micro
# Windows note dans le registre quelle appli utilise la camera ou le micro
# (LastUsedTimeStop = 0 tant que c'est en cours).
$epoch = [DateTime]::new(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)
function Friendly-App([string]$key) {
  if ($key -match '#') { return (($key -split '#')[-1] -replace '\.exe$', '') }
  $n = ($key -split '_')[0]
  return ($n -split '\.')[-1]
}
function Get-CapabilityUsers([string]$cap) {
  $base = "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\$cap"
  $out = @()
  $keys = @(Get-ChildItem -Path $base) + @(Get-ChildItem -Path "$base\NonPackaged")
  foreach ($k in $keys) {
    if (-not $k -or $k.PSChildName -eq 'NonPackaged') { continue }
    $p = Get-ItemProperty -Path $k.PSPath
    if ($null -ne $p.LastUsedTimeStop -and $p.LastUsedTimeStop -eq 0 -and $p.LastUsedTimeStart -gt 0) {
      $since = ([DateTime]::FromFileTimeUtc([int64]$p.LastUsedTimeStart) - $epoch).TotalMilliseconds
      $out += @{ app = (Friendly-App $k.PSChildName); since = [math]::Round($since) }
    }
  }
  return ,$out
}

# ---------------------------------------------------------------- Commandes
$script:islandHwnd = [long]0

function Run-Command([string]$line) {
  $line = $line.Trim()
  switch -Regex ($line) {
    '^hwnd (\d+)$'      { $script:islandHwnd = [long]$matches[1]; return }
    '^select (.+)$'     { $script:selected = $matches[1].Trim(); return }
    '^focus (.+)$'      { Focus-Source $matches[1].Trim(); return }
    '^vol (\d+)$'       { [IslandNative]::SetVolume([float]([int]$matches[1] / 100)); return }
    '^volstep (-?\d+)$' {
      $v = [math]::Round([IslandNative]::GetVolume() * 100) + [int]$matches[1]
      [IslandNative]::SetVolume([float]([math]::Max(0, [math]::Min(100, $v)) / 100)); return
    }
    '^mute$'            { [IslandNative]::SetMute(-not [IslandNative]::GetMute()); return }
    '^micmute$'         { [IslandNative]::SetMicMute(-not [IslandNative]::GetMicMute()); return }
  }
  $s = Get-Target
  if (-not $s) { return }
  # Une commande lecture "verrouille" la source qu'on pilote
  $script:selected = $s.SourceAppUserModelId
  switch -Regex ($line) {
    '^toggle$'     { $null = Await ($s.TryTogglePlayPauseAsync()) ([bool]) }
    '^next$'       { $null = Await ($s.TrySkipNextAsync()) ([bool]) }
    '^prev$'       { $null = Await ($s.TrySkipPreviousAsync()) ([bool]) }
    '^seek (\d+)$' { $null = Await ($s.TryChangePlaybackPositionAsync(([int64]$matches[1]) * 10000)) ([bool]) }
    '^shuffle$'    {
      $cur = [bool]$s.GetPlaybackInfo().IsShuffleActive
      $null = Await ($s.TryChangeShuffleActiveAsync(-not $cur)) ([bool])
    }
    '^repeat$'     {
      # Aucune (0) -> Toute la liste (2) -> Ce morceau (1) -> Aucune
      $m = [int]$s.GetPlaybackInfo().AutoRepeatMode
      $next = switch ($m) { 0 { 2 } 2 { 1 } default { 0 } }
      $null = Await ($s.TryChangeAutoRepeatModeAsync($next)) ([bool])
    }
  }
}

# ---------------------------------------------------------------- Boucle
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), (New-Object System.Text.UTF8Encoding($false)))
$pending = $stdin.ReadLineAsync()

$lastSig = ''; $lastSentAt = [DateTime]::MinValue
$artKey = $null; $artValue = $null; $artChecks = @()
$lastSys = ''
$script:tick = 0
$script:micUsers = @()
$script:micSince = @{}
$script:lastMicSig = ''
$script:sessErr = $false
$script:camUsers = @()

$script:lastProps = $null
$script:lastPropsFor = ''
$script:outputName = ''
$fs = $false

# Boucle toutes les 250 ms. Les verifications couteuses sont espacees :
#   volume / micro / presse-papiers : a chaque tour
#   plein ecran : 1 tour sur 2 · camera/micro (registre) : 1 sur 5 · sortie audio : 1 sur 8
#   infos du morceau (titre, artiste) : 1 sur 4, ou tout de suite si la source / l'etat change
while ($true) {
  $force = $false
  while ($pending.IsCompleted) {
    $line = $pending.Result
    if ($null -eq $line) { exit 0 }
    Run-Command $line
    $force = $true
    $pending = $stdin.ReadLineAsync()
  }
  $script:tick++
  $t = $script:tick

  # --- Systeme ---
  $vol = -1; $muted = $false
  try { $vol = [int][math]::Round([IslandNative]::GetVolume() * 100); $muted = [IslandNative]::GetMute() } catch { }
  if ($t % 2 -eq 0) { try { $fs = [IslandNative]::IsFullscreen($script:islandHwnd) } catch { $fs = $false } }
  $micMuted = $false
  try { $micMuted = [IslandNative]::GetMicMute() } catch { }
  $clip = 0
  try { $clip = [IslandNative]::GetClipboardSequenceNumber() } catch { }
  if ($t % 5 -eq 1) {
    $reg = @(Get-CapabilityUsers 'microphone')
    # Deuxieme source : sessions micro actives (console + communications)
    $live = @()
    foreach ($role in 0, 2) {
      try {
        $names = [IslandNative]::ActiveSessions(1, $role)
        if ($names) { $live += ($names -split ',') }
      } catch {
        if (-not $script:sessErr) { $script:sessErr = $true; Log "Sessions micro illisibles : $($_.Exception.Message)" }
      }
    }
    $list = @($reg)
    foreach ($name in ($live | Select-Object -Unique)) {
      if (-not ($list | Where-Object { $_.app -eq $name })) {
        if (-not $script:micSince.ContainsKey($name)) { $script:micSince[$name] = [math]::Round(([DateTime]::UtcNow - $epoch).TotalMilliseconds) }
        $list += @{ app = $name; since = $script:micSince[$name] }
      }
    }
    foreach ($k in @($script:micSince.Keys)) { if ($live -notcontains $k) { $script:micSince.Remove($k) } }
    $script:micUsers = $list
    $script:camUsers = @(Get-CapabilityUsers 'webcam')
    # Journal : qui utilise le micro (pour diagnostiquer la detection des appels)
    $micSig = (($script:micUsers | ForEach-Object { $_.app }) | Sort-Object) -join ', '
    if ($micSig -ne $script:lastMicSig) {
      $script:lastMicSig = $micSig
      if ($micSig) { Log "Micro utilise par : $micSig (registre : $((($reg | ForEach-Object { $_.app }) -join ', ')) / sessions : $((($live | Select-Object -Unique) -join ', ')))" }
      else { Log 'Micro libere' }
    }
  }
  if ($t % 8 -eq 1 -or $force) { $script:outputName = Get-OutputName }
  $sysSig = "$vol|$muted|$($script:outputName)|$fs|$micMuted|$clip|" +
    (($script:micUsers | ForEach-Object { $_.app }) -join ',') + '|' + (($script:camUsers | ForEach-Object { $_.app }) -join ',')
  if ($sysSig -ne $lastSys) {
    Send @{
      type = 'sys'; volume = $vol; muted = $muted; output = $script:outputName; fullscreen = $fs
      micMuted = $micMuted; clip = $clip; mic = @($script:micUsers); cam = @($script:camUsers)
    }
    $lastSys = $sysSig
  }

  # --- Musique ---
  $all = Get-Sessions
  $sessions = @()
  foreach ($x in $all) {
    $id = $x.SourceAppUserModelId
    $p = Is-Playing $x
    if ($p -and -not $script:prevPlaying[$id] -and -not $script:firstPass) { $script:selected = $id }
    $script:prevPlaying[$id] = $p
    $sessions += @{ id = $id; playing = $p }
  }
  $script:firstPass = $false

  $s = Get-Target
  $track = $null
  if ($s) {
    $pb = $s.GetPlaybackInfo()
    $status = $pb.PlaybackStatus.ToString()
    $sid = "$($s.SourceAppUserModelId)|$status"
    if ($force -or $t % 4 -eq 0 -or $sid -ne $script:lastPropsFor -or -not $script:lastProps) {
      $fresh = Await ($s.TryGetMediaPropertiesAsync()) $propsType
      if ($fresh) { $script:lastProps = $fresh; $script:lastPropsFor = $sid }
    }
    $props = $script:lastProps
    if ($props) {
      $tl = $s.GetTimelineProperties()
      $playing = $status -eq 'Playing'
      $dur = ($tl.EndTime - $tl.StartTime).TotalMilliseconds
      $pos = ($tl.Position - $tl.StartTime).TotalMilliseconds
      if ($playing -and $dur -gt 0 -and $tl.LastUpdatedTime.Year -gt 2000) {
        $elapsed = ([DateTimeOffset]::Now - $tl.LastUpdatedTime).TotalMilliseconds
        if ($elapsed -gt 0 -and $elapsed -lt 86400000) { $pos += $elapsed }
      }
      if ($pos -lt 0) { $pos = 0 }
      if ($dur -gt 0 -and $pos -gt $dur) { $pos = $dur }

      $key = "$($s.SourceAppUserModelId)|$($props.Title)|$($props.Artist)"
      # Pochette : lue au changement de morceau puis reverifiee plusieurs fois,
      # car Spotify et les navigateurs fournissent souvent l'image avec du retard.
      if ($key -ne $artKey) {
        $artKey = $key
        $artValue = Get-Art $props
        $artChecks = @(800, 2000, 4000, 8000, 15000) | ForEach-Object { (Get-Date).AddMilliseconds($_) }
        Send @{ type = 'art'; key = $key; art = $artValue }
        if (-not $artValue) { Log "Pas encore de pochette pour $key (Thumbnail present : $($null -ne $props.Thumbnail))" }
      } elseif ($artChecks.Count -gt 0 -and (Get-Date) -ge $artChecks[0]) {
        $artChecks = @($artChecks | Select-Object -Skip 1)
        $fresh = Await ($s.TryGetMediaPropertiesAsync()) $propsType
        if ($fresh) { $props = $fresh; $script:lastProps = $fresh }
        $again = Get-Art $props
        if ($again -and $again -ne $artValue) {
          $artValue = $again
          Send @{ type = 'art'; key = $key; art = $artValue }
        } elseif (-not $again -and $artChecks.Count -eq 0) {
          Log "Aucune pochette lisible apres 15 s pour $key"
          Send @{ type = 'art-missing'; key = $key }
        }
      }

      $repeat = switch ([int]$pb.AutoRepeatMode) { 1 { 'track' } 2 { 'list' } default { 'none' } }
      $track = @{
        key        = $key
        title      = [string]$props.Title
        artist     = [string]$props.Artist
        album      = [string]$props.AlbumTitle
        source     = [string]$s.SourceAppUserModelId
        playing    = $playing
        position   = [math]::Round($pos)
        duration   = [math]::Round($dur)
        canNext    = [bool]$pb.Controls.IsNextEnabled
        canPrev    = [bool]$pb.Controls.IsPreviousEnabled
        canSeek    = [bool]$pb.Controls.IsPlaybackPositionEnabled
        canShuffle = [bool]$pb.Controls.IsShuffleEnabled
        canRepeat  = [bool]$pb.Controls.IsRepeatEnabled
        shuffle    = [bool]$pb.IsShuffleActive
        repeat     = $repeat
      }
    }
  } else {
    $script:lastProps = $null
    $script:lastPropsFor = ''
  }

  $sig = if ($track) { "$($track.key)|$($track.playing)|$($track.duration)|$($track.shuffle)|$($track.repeat)" } else { 'none' }
  $sig += '|' + (($sessions | ForEach-Object { "$($_.id):$($_.playing)" }) -join ',')
  $now = Get-Date
  if ($force -or $sig -ne $lastSig -or ($now - $lastSentAt).TotalMilliseconds -ge 2000) {
    Send @{ type = 'state'; track = $track; sessions = $sessions }
    $lastSig = $sig; $lastSentAt = $now
  }

  Start-Sleep -Milliseconds 250
}
