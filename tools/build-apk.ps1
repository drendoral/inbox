# Builds and signs the Inbox Android app (a Trusted Web Activity around
# https://drendoral.github.io/inbox/). Run in Windows PowerShell:
#   powershell -ExecutionPolicy Bypass -File phrase-inbox\tools\build-apk.ps1
#
# The Android project lives in %USERPROFILE%\.bubblewrap\inbox-twa (made by
# Bubblewrap from twa-manifest.json there). The signing key and its
# Windows-encrypted password are in %USERPROFILE%\.bubblewrap\inbox-signing,
# outside Google Drive. The key must never change: the website's
# .well-known/assetlinks.json lists its fingerprint.
$ErrorActionPreference = 'Stop'
$proj = "$env:USERPROFILE\.bubblewrap\inbox-twa"
$keyDir = "$env:USERPROFILE\.bubblewrap\inbox-signing"
$out = Join-Path (Split-Path (Split-Path $PSScriptRoot)) 'Inbox.apk'

# This PC limits how many threads Java may start: keep Gradle small.
$gp = "$proj\gradle.properties"
$props = (Get-Content $gp) -notmatch '^org\.gradle\.(jvmargs|workers\.max|daemon)='
$props += 'org.gradle.jvmargs=-Xmx1024m -Xss512k -XX:ActiveProcessorCount=2 -XX:+UseSerialGC'
$props += 'org.gradle.workers.max=1'
$props += 'org.gradle.daemon=false'
$props | Set-Content -Encoding ascii $gp

# Code shrinking renames classes the browser helper looks up by name: keep it off.
$bg = "$proj\app\build.gradle"
(Get-Content $bg) -replace '^(\s*)minifyEnabled true', '$1minifyEnabled false' | Set-Content -Encoding ascii $bg

$env:JAVA_HOME = "$env:USERPROFILE\.bubblewrap\jdk\jdk-17.0.11+9"
$env:ANDROID_HOME = "$env:USERPROFILE\.bubblewrap\android_sdk"; $env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:GRADLE_OPTS = '-Xmx256m -Xss512k -XX:ActiveProcessorCount=2 -XX:+UseSerialGC'
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
Set-Location $proj
& "$env:ComSpec" /d /c "`"$proj\gradlew.bat`" assembleRelease -q > `"$proj\gradle-out.txt`" 2> `"$proj\gradle-err.txt`""
if ($LASTEXITCODE -ne 0) { Get-Content "$proj\gradle-err.txt" | Select-Object -Last 15; throw 'Gradle build failed' }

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
