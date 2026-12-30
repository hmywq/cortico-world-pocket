$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$target=Join-Path $root 'dist\player'
$version='1.0.3537.50'
$name="microsoft.web.webview2.$version.nupkg"
$cache=Join-Path $root '.sandbox'
foreach ($p in $cache,$target){[void][IO.Directory]::CreateDirectory($p)}
$pkg=Join-Path $cache $name
if (!(Test-Path -LiteralPath $pkg)) {
    Invoke-WebRequest -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/$name" -OutFile $pkg -TimeoutSec 45
}
if ((Get-FileHash -LiteralPath $pkg).Hash -ne '5EA526BBD728ADDA0DA4D31219267E96460494A427E4894C4E09D9F320F4B9AA') { throw 'WebView2 SDK checksum mismatch' }
$archive=[IO.Compression.ZipFile]::OpenRead($pkg)
try{
    foreach ($file in 'lib/net462/Microsoft.Web.WebView2.Core.dll','lib/net462/Microsoft.Web.WebView2.WinForms.dll','runtimes/win-x64/native/WebView2Loader.dll','LICENSE.txt'){
        $entry=$archive.GetEntry($file)
        $dest=Join-Path $target $entry.Name
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$dest,$true)
        if($file.EndsWith('.dll')){
            $sig=Get-AuthenticodeSignature -LiteralPath $dest
            if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notlike 'CN=Microsoft Corporation,*'){throw 'Invalid WebView2 signature'}
        }
    }
}finally{$archive.Dispose()}
$compiler=Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $compiler /nologo /codepage:65001 /target:winexe /platform:x64 /optimize+ "/out:$target\PocketPlayer.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll "/r:$target\Microsoft.Web.WebView2.Core.dll" "/r:$target\Microsoft.Web.WebView2.WinForms.dll" "$root\integrations\windows\PocketPlayer.cs" "$root\integrations\windows\FocusGuard.cs" "$root\integrations\windows\WebSurface.cs"
if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}
& $compiler /nologo /codepage:65001 /target:winexe /platform:x64 /optimize+ "/out:$target\PocketPhone.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll "/r:$target\Microsoft.Web.WebView2.Core.dll" "/r:$target\Microsoft.Web.WebView2.WinForms.dll" "$root\integrations\windows\PocketPhone.cs" "$root\integrations\windows\PhoneLayout.cs" "$root\integrations\windows\WindowFit.cs" "$root\integrations\windows\FocusGuard.cs" "$root\integrations\windows\WindowMotion.cs" "$root\integrations\windows\PhoneFocus.cs" "$root\integrations\windows\PhoneMotion.cs" "$root\integrations\windows\DockHandle.cs" "$root\integrations\windows\WebSurface.cs" "$root\integrations\windows\EdgeBrowser.cs" "$root\integrations\windows\CinemaChrome.cs" "$root\integrations\windows\Playback.cs"
if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}
Copy-Item -LiteralPath "$root\integrations\windows\edge.js" -Destination $target -Force
Get-FileHash -LiteralPath "$target\PocketPlayer.exe","$target\PocketPhone.exe"
