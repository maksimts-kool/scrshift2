#ifndef AppVersion
  #define AppVersion "3.0"
#endif
#ifndef BinaryPath
  #define BinaryPath "..\build\scr-companion-windows-amd64.exe"
#endif
#ifndef OutputDir
  #define OutputDir "..\..\dist-companion"
#endif

[Setup]
AppId={{8E9B7D20-5D7F-4D63-A8F0-4E31F5D6B2A1}
AppName=SCR Companion
AppVersion={#AppVersion}
AppVerName=SCR Companion v{#AppVersion}
AppPublisher=SCR Shift Generator
AppPublisherURL=https://github.com/maksimts-kool/scrshift2
AppSupportURL=https://github.com/maksimts-kool/scrshift2/issues
DefaultDirName={localappdata}\Programs\SCR Companion
DefaultGroupName=SCR Companion
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDir}
OutputBaseFilename=SCR-Companion-v{#AppVersion}-windows-setup
SetupIconFile=icons\scr-companion.ico
UninstallDisplayIcon={app}\scr-companion.exe
UninstallDisplayName=SCR Companion
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "autostart"; Description: "Start SCR Companion when I sign in to Windows"; GroupDescription: "Additional options:"; Flags: unchecked
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional options:"; Flags: unchecked

[Files]
Source: "{#BinaryPath}"; DestDir: "{app}"; DestName: "scr-companion.exe"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\SCR Companion"; Filename: "{app}\scr-companion.exe"
Name: "{autodesktop}\SCR Companion"; Filename: "{app}\scr-companion.exe"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "SCRCompanion"; ValueData: """{app}\scr-companion.exe"""; Flags: uninsdeletevalue; Tasks: autostart

[Run]
Filename: "{app}\scr-companion.exe"; Description: "Launch SCR Companion now"; Flags: nowait postinstall skipifsilent

[Code]
procedure StopRunningCompanion();
var
  ResultCode: Integer;
begin
  // Ask an existing companion instance to exit cleanly before replacing the binary
  Exec('powershell.exe', '-NoProfile -WindowStyle Hidden -Command "try { Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8788/api/rt/quit -TimeoutSec 2 } catch {}"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(400);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopRunningCompanion();
  Result := '';
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
    StopRunningCompanion();
end;
