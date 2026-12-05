# Builds and signs the native Inbox Android app (a WebView around
# https://drendoral.github.io/inbox/ that draws its own status-bar area).
# Run in Windows PowerShell:
#   powershell -ExecutionPolicy Bypass -File phrase-inbox\tools\build-app.ps1
#
# The Android project lives in %USERPROFILE%\.bubblewrap\inbox-app. The signing
# key (and its Windows-encrypted password) is in %USERPROFILE%\.bubblewrap\inbox-signing;
# it must never change, or the app can't be updated in place.
$ErrorActionPreference = 'Stop'
$proj = "$env:USERPROFILE\.bubblewrap\inbox-app"
$keyDir = "$env:USERPROFILE\.bubblewrap\inbox-signing"
$out = Join-Path (Split-Path (Split-Path $PSScriptRoot)) 'Inbox.apk'

$env:JAVA_HOME = "$env:USERPROFILE\.bubblewrap\jdk\jdk-17.0.11+9"
$env:ANDROID_HOME = "$env:USERPROFILE\.bubblewrap\android_sdk"; $env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
# This PC limits how many threads Java may start: keep Gradle small.
$env:GRADLE_OPTS = '-Xmx256m -Xss512k -XX:ActiveProcessorCount=2 -XX:+UseSerialGC'
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
"sdk.dir=$($env:ANDROID_HOME -replace '\\', '\\')" | Set-Content -Encoding ascii "$proj\local.properties"

Set-Location $proj
& "$env:ComSpec" /d /c "`"$proj\gradlew.bat`" assembleRelease -q > `"$proj\gradle-out.txt`" 2> `"$proj\gradle-err.txt`""
if ($LASTEXITCODE -ne 0) { Get-Content "$proj\gradle-err.txt" | Select-Object -Last 25; throw 'Gradle build failed' }

$bt = "$env:ANDROID_HOME\build-tools\36.1.0"
$aligned = "$proj\app-release-aligned.apk"; $signed = "$proj\Inbox.apk"
& "$bt\zipalign.exe" -f -p 4 "$proj\app\build\outputs\apk\release\app-release-unsigned.apk" $aligned
$sec = Get-Content "$keyDir\inbox-key.dpapi" | ConvertTo-SecureString
$env:INBOX_KS_PW = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
try {
  & "$env:ComSpec" /d /c "`"$bt\apksigner.bat`" sign --ks `"$keyDir\inbox.keystore`" --ks-key-alias inbox --ks-pass env:INBOX_KS_PW --key-pass env:INBOX_KS_PW --out `"$signed`" `"$aligned`""
  if ($LASTEXITCODE -ne 0) { throw 'Signing failed' }
} finally { Remove-Item Env:\INBOX_KS_PW }

Copy-Item $signed $out -Force
"Built and signed: $out"
