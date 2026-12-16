# Fetches ChatGPT Codex usage with the OpenAI OAuth token.
# Mirrors codex_pyfetch.py so the packaged Windows app works without Python.
# Inputs come from environment variables:
#   OPENAI_ACCESS_TOKEN, OPENAI_REFRESH_TOKEN, OPENAI_TOKEN_EXPIRES (unix ms)
# Prints a single JSON object on stdout.

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$clientId = 'app_EMoamEEZ73f0CkXaXp7hrann'
$tokenUrl = 'https://auth.openai.com/oauth/token'
$usageUrl = 'https://chatgpt.com/backend-api/codex/usage'
$ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

function Send-Request([System.Net.HttpWebRequest]$req) {
    try {
        $resp = $req.GetResponse()
        $status = [int]$resp.StatusCode
        $stream = $resp.GetResponseStream()
        $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
        $text = $reader.ReadToEnd()
        $reader.Close()
        $resp.Close()
        return @{ ok = $true; status = $status; text = $text }
    } catch [System.Net.WebException] {
        $status = 0
        $text = ''
        try {
            $r = $_.Exception.Response
            if ($r) {
                $status = [int]$r.StatusCode
                $reader = New-Object System.IO.StreamReader($r.GetResponseStream(), [System.Text.Encoding]::UTF8)
                $text = $reader.ReadToEnd()
                $reader.Close()
            }
        } catch {}
        if (-not $text) { $text = $_.Exception.Message }
        return @{ ok = $false; status = $status; text = $text }
    } catch {
        return @{ ok = $false; status = 0; text = $_.Exception.Message }
    }
}

function To-JsonString([string]$value) {
    if ($null -eq $value) { return 'null' }
    return (ConvertTo-Json -InputObject $value -Compress)
}

$access = $env:OPENAI_ACCESS_TOKEN
$refresh = $env:OPENAI_REFRESH_TOKEN
$expiresMs = [long]0
[void][long]::TryParse([string]$env:OPENAI_TOKEN_EXPIRES, [ref]$expiresMs)
$nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()

if (-not $access) {
    Write-Output '{"ok":false,"error":"OPENAI_ACCESS_TOKEN not set"}'
    exit 0
}

$refreshed = $false
$newRefresh = $null
$newExpires = $null

if ($refresh -and $expiresMs -gt 0 -and ($expiresMs - $nowMs) -lt 60000) {
    try {
        $form = 'grant_type=refresh_token&client_id=' + $clientId +
            '&redirect_uri=' + [uri]::EscapeDataString('https://openai.com/app') +
            '&refresh_token=' + [uri]::EscapeDataString($refresh)
        $req = [System.Net.HttpWebRequest]::Create($tokenUrl)
        $req.Method = 'POST'
        $req.ContentType = 'application/x-www-form-urlencoded'
        $req.UserAgent = $ua
        $req.Timeout = 30000
        $bytes = [System.Text.Encoding]::ASCII.GetBytes($form)
        $req.ContentLength = $bytes.Length
        $stream = $req.GetRequestStream()
        $stream.Write($bytes, 0, $bytes.Length)
        $stream.Close()

        $result = Send-Request $req
        if (-not $result.ok) {
            $out = '{"ok":false,"status":' + $result.status + ',"refreshFailed":true,"error":' + (To-JsonString $result.text) + '}'
            Write-Output $out
            exit 0
        }
        $body = $result.text | ConvertFrom-Json
        $access = [string]$body.access_token
        $newRefresh = [string]$body.refresh_token
        if ($body.expires_in) { $newExpires = $nowMs + ([long]$body.expires_in * 1000) }
        $refreshed = $true
    } catch {
        $out = '{"ok":false,"refreshFailed":true,"error":' + (To-JsonString $_.Exception.Message) + '}'
        Write-Output $out
        exit 0
    }
}

$lastError = $null
for ($attempt = 0; $attempt -lt 2; $attempt++) {
    try {
        $req = [System.Net.HttpWebRequest]::Create($usageUrl)
        $req.Method = 'GET'
        $req.Headers.Add('Authorization', 'Bearer ' + $access)
        $req.Accept = 'application/json'
        $req.Headers.Add('Accept-Language', 'en-US,en;q=0.9')
        $req.Headers.Add('oai-device-id', [guid]::NewGuid().ToString())
        $req.Headers.Add('oai-app-name', 'chatgpt-web')
        $req.Headers.Add('oai-language', 'en-US')
        $req.Headers.Add('Origin', 'https://chatgpt.com')
        $req.Referer = 'https://chatgpt.com/'
        $req.UserAgent = $ua
        $req.Timeout = 25000

        $result = Send-Request $req
        if ($result.ok) {
            $refreshJson = if ($newRefresh) { To-JsonString $newRefresh } else { 'null' }
            $expiresJson = if ($newExpires) { [string]$newExpires } else { 'null' }
            $refreshedJson = if ($refreshed) { 'true' } else { 'false' }
            $accessJson = if ($refreshed) { To-JsonString $access } else { 'null' }
            $out = '{"ok":true,"status":' + $result.status + ',"data":' + $result.text +
                ',"refreshed":' + $refreshedJson + ',"access":' + $accessJson +
                ',"refresh":' + $refreshJson + ',"expires":' + $expiresJson + '}'
            Write-Output $out
            exit 0
        }
        $lastError = @{ status = $result.status; error = $result.text }
    } catch {
        $lastError = @{ status = 0; error = $_.Exception.Message }
    }
    if ($attempt -eq 0) { Start-Sleep -Seconds 1 }
}

$errJson = if ($lastError -and $lastError.error) { To-JsonString ([string]$lastError.error) } else { '"Unknown error"' }
$statusJson = if ($lastError -and $lastError.status) { [string]$lastError.status } else { '0' }
$refreshedJson = if ($refreshed) { 'true' } else { 'false' }
$out = '{"ok":false,"status":' + $statusJson + ',"refreshed":' + $refreshedJson + ',"error":' + $errJson + '}'
Write-Output $out
exit 0
