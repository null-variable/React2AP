; An example of an installer for Windows, made with Inno Setup 6.3 or later. `npm run installer` builds the plugin and
; then this, in dist. windows.js writes what differs between plugins to the file that is included here.
#include "..\.react2ap\installer.iss"

[Setup]
AppId={#Id}
AppName={#Name}
AppVersion={#Version}
AppPublisher={#Vendor}
DefaultDirName={autopf}\{#Id}
DisableDirPage=yes
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#Output}
OutputBaseFilename={#FileName}
WizardStyle=modern

[InstallDelete]
; What an earlier version had and this one does not.
Type: filesandordirs; Name: "{commoncf64}\CLAP\{#ClapName}"
Type: filesandordirs; Name: "{commoncf64}\VST3\{#Vst3Name}"
Type: filesandordirs; Name: "{app}\App"

[Files]
Source: "{#ClapSource}\*"; DestDir: "{commoncf64}\CLAP\{#ClapName}"; Flags: recursesubdirs ignoreversion
Source: "{#Vst3Source}\*"; DestDir: "{commoncf64}\VST3\{#Vst3Name}"; Flags: recursesubdirs ignoreversion
Source: "{#AppSource}\*"; DestDir: "{app}\App"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autoprograms}\{#AppTitle}"; Filename: "{app}\App\{#AppFile}"

#ifdef HasScreen
[Code]
// The screen needs Microsoft's WebView2 runtime, which most computers already have.
function HasWebView: Boolean;
var
  Key, Version: String;
begin
  Key := 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  Result := (RegQueryStringValue(HKLM32, Key, 'pv', Version) or RegQueryStringValue(HKCU, Key, 'pv', Version))
    and (Version <> '') and (Version <> '0.0.0.0');
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
  IsDone: Boolean;
begin
  if (CurStep <> ssPostInstall) or HasWebView then Exit;
  try
    DownloadTemporaryFile('https://go.microsoft.com/fwlink/p/?LinkId=2124703', 'webview2.exe', '', nil);
    IsDone := Exec(ExpandConstant('{tmp}\webview2.exe'), '/silent /install', '', SW_SHOW, ewWaitUntilTerminated, Code)
      and (Code = 0);
  except
    IsDone := False;
  end;
  if not IsDone then
    SuppressibleMsgBox('The Microsoft Edge WebView2 Runtime could not be installed. The plugin works without it, but its '
      + 'window shows a link to the download in place of the controls.', mbInformation, MB_OK, IDOK);
end;
#endif
