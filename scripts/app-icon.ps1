param([switch]$Display, [switch]$ShortcutOnly)

# This helper is optional. The local server and manual editing still work if
# a managed PC disallows Shell automation, CIM, or native interop.
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$icon = Join-Path $root "web\favicon.ico"
if (-not (Test-Path -LiteralPath $icon -PathType Leaf)) { return }

$name = "CGV 구로 경품 관리"
$target = Join-Path $PSHOME "powershell.exe"
$launcher = Join-Path $PSScriptRoot "start-server.ps1"
$arguments = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $launcher + '"'
if (-not $Display) {
  try {
    $path = Join-Path $root ($name + ".lnk")
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($path)
    $marker = "CGV Gift Display - Guro"
    if (-not (Test-Path -LiteralPath $path) -or $shortcut.Description -eq $marker) {
      $shortcut.TargetPath = $target
      $shortcut.Arguments = $arguments
      $shortcut.WorkingDirectory = $root
      $shortcut.IconLocation = "$icon,0"
      $shortcut.Description = $marker
      $shortcut.Save()
    }
  } catch { Write-Verbose $_ }
}
if ($ShortcutOnly) { return }
. (Join-Path $PSScriptRoot "browser.ps1")
$browser = Get-CgvBrowser
$profile = if ($Display) { $browser.DisplayProfileDirectory } else { $browser.AdminProfileDirectory }
$title = if ($Display) { "CGV 구로 경품 전시 화면" } else { $name }

# Use the window's own AppUserModelID and relaunch icon. Never change the
# process-wide browser identity or settings of a personal browser profile.
if (-not ("CgvTaskbar" -as [type])) {
  Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class CgvTaskbar {
    [StructLayout(LayoutKind.Sequential, Pack=4)]
    struct Key {
        public Guid format;
        public uint id;
    }

    [StructLayout(LayoutKind.Explicit, Size=24)]
    struct Value {
        [FieldOffset(0)] public ushort type;
        [FieldOffset(8)] public IntPtr text;
    }

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface Store {
        void GetCount(out uint count);
        void GetAt(uint index, out Key key);
        void GetValue(ref Key key, out Value value);
        void SetValue(ref Key key, ref Value value);
        void Commit();
    }
    [DllImport("shell32.dll", PreserveSig=false)]
    static extern void SHGetPropertyStoreForWindow(IntPtr hwnd, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out Store store);
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern int GetWindowText(IntPtr hwnd, StringBuilder name, int capacity);
    delegate bool Callback(IntPtr hwnd, IntPtr param);
    [DllImport("user32.dll")]
    static extern bool EnumWindows(Callback callback, IntPtr param);
    static void Set(Store store, uint id, string text) {
        Key key = new Key { format = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), id = id };
        Value value = new Value { type = 31, text = Marshal.StringToCoTaskMemUni(text) };
        try { store.SetValue(ref key, ref value); }
        finally { Marshal.FreeCoTaskMem(value.text); }
    }

    public static int Apply(uint owner, string title, string icon, string command, string name) {
        int count = 0;
        EnumWindows(delegate(IntPtr hwnd, IntPtr param) {
            uint pid;
            GetWindowThreadProcessId(hwnd, out pid);
            if (pid != owner) return true;
            StringBuilder text = new StringBuilder(512);
            GetWindowText(hwnd, text, text.Capacity);
            if (text.ToString().IndexOf(title, StringComparison.Ordinal) < 0) return true;
            Store store = null;
            try {
                Guid iid = typeof(Store).GUID;
                SHGetPropertyStoreForWindow(hwnd, ref iid, out store);
                Set(store, 2, command);
                Set(store, 3, icon + ",0");
                Set(store, 4, name);
                Set(store, 5, "CGV.Guro.GiftDisplay");
                store.Commit();
                count++;
            } catch (COMException) {
                // The browser can close the startup window while navigating.
            } finally {
                if (store != null) Marshal.ReleaseComObject(store);
            }
            return true;
        }, IntPtr.Zero);
        return count;
    }
}
"@
}

$command = '"' + $target + '" ' + $arguments
$filter = "Name = '$($browser.ProcessName).exe'"
$pattern = '(?:^|\s)"?--user-data-dir="?' + [regex]::Escape($profile) + '"?(?:\s|$)'
for ($attempt = 0; $attempt -lt 12; $attempt++) {
  Start-Sleep -Milliseconds 500
  $owners = Get-CimInstance Win32_Process -Filter $filter -Property ProcessId,CommandLine |
    Where-Object { $_.CommandLine -match $pattern -and $_.CommandLine -notmatch '\s--type=' }
  foreach ($owner in $owners) {
    if ([CgvTaskbar]::Apply($owner.ProcessId, $title, $icon, $command, $name) -gt 0) { return }
  }
}
