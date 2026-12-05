param([Parameter(Mandatory)][string]$Executable, [switch]$MarkdownOnly)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$exe = (Resolve-Path $Executable).Path
$work = Join-Path $env:RUNNER_TEMP ("markitty-smoke-" + [guid]::NewGuid())
New-Item -Type Directory $work | Out-Null
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $work 'profile'
$markdown = Join-Path $work 'manual.md'
$text = Join-Path $work 'record.txt'
[IO.File]::WriteAllText($markdown, '# Original manual')
[IO.File]::WriteAllText($text, 'Plain text')
$shell = New-Object -ComObject WScript.Shell

function Wait-Until([scriptblock]$Condition, [string]$Description) {
  for ($i = 0; $i -lt 100; $i++) {
    if (& $Condition) { return }
    Start-Sleep -Milliseconds 200
  }
  throw "Timed out waiting for $Description"
}
function Wait-Document([string]$Name) {
  Wait-Until { $app.Refresh(); $app.MainWindowTitle -like "*$Name*Markitty" } $Name
}
function Send-Text([string]$Value) {
  if (!$shell.AppActivate($app.Id)) { throw 'Could not activate the test app' }
  Start-Sleep -Milliseconds 350
  [Windows.Forms.SendKeys]::SendWait('^a')
  [Windows.Forms.SendKeys]::SendWait($Value)
}
function Save-And-Check([string]$Value) {
  [Windows.Forms.SendKeys]::SendWait('^s')
  Wait-Until { [IO.File]::ReadAllText($markdown) -eq $Value } 'native save to the opened Markdown file'
}
function Open-In-Running-App([string]$Path) {
  $second = Start-Process -FilePath $exe -ArgumentList ('"' + $Path + '"') -PassThru
  if (!$second.WaitForExit(15000)) { $second.Kill(); throw 'Second instance did not hand off the document' }
  Wait-Document ([IO.Path]::GetFileName($Path))
}

$app = Start-Process -FilePath $exe -ArgumentList ('"' + $markdown + '"') -PassThru
try {
  Wait-Document 'manual.md'
  Send-Text '# Saved manual'
  Save-And-Check '# Saved manual'
  Send-Text '# Recovered draft'
  Wait-Until { $app.Refresh(); $app.MainWindowTitle.StartsWith([char]0x2022) } 'dirty document title'
  if ([IO.File]::ReadAllText($markdown) -ne '# Saved manual') { throw 'Unsaved edit changed the source file' }
  Start-Sleep -Seconds 1
  if (!$app.CloseMainWindow() -or !$app.WaitForExit(15000)) { throw 'Test app did not close' }
  $app = Start-Process -FilePath $exe -PassThru
  Wait-Document 'manual.md'
  if (!$shell.AppActivate($app.Id)) { throw 'Could not activate the restored app' }
  Save-And-Check '# Recovered draft'
  Open-In-Running-App $text
  if (!$MarkdownOnly) {
    foreach ($name in @('field-guide.rst', 'sphinx-page.rst')) {
      Open-In-Running-App (Resolve-Path "tests/fixtures/$name").Path
    }
    foreach ($sample in Get-ChildItem 'examples/rst/*.rst') {
      Open-In-Running-App $sample.FullName
    }
  }
  Write-Host 'Packaged native open, editing, save, unsaved draft recovery after restart, and file handoff passed.'
} finally {
  if (!$app.HasExited) { $app.Kill() }
}
