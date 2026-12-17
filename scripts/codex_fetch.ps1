# Fetches ChatGPT Codex usage with the OpenAI OAuth token.
# Mirrors codex_pyfetch.py so the packaged Windows app works without Python.
# Inputs come from environment variables:
#   OPENAI_ACCESS_TOKEN, OPENAI_REFRESH_TOKEN, OPENAI_TOKEN_EXPIRES (unix ms)
#   or OPENAI_AUTH_CODE + OPENAI_CODE_VERIFIER for the OAuth code exchange.
# Prints a single JSON object on stdout.

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$clientId = 'app_EMoamEEZ73f0CkXaXp7hrann'
$tokenUrl = 'https://auth.openai.com/oauth/token'
$usageUrl = 'https://chatgpt.com/backend-api/codex/usage'
$redirectUri = 'http://localhost:1455/auth/callback'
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

function Invoke-PostForm([string]$url, [string]$form) {
    try {
        $req = [System.Net.HttpWebRequest]::Create($url)
        $req.Method = 'POST'
        $req.ContentType = 'application/x-www-form-urlencoded'
        $req.UserAgent = $ua
        $req.Timeout = 30000
        $bytes = [System.Text.Encoding]::ASCII.GetBytes($form)
        $req.ContentLength = $bytes.Length
        $stream = $req.GetRequestStream()
        $stream.Write($bytes, 0, $bytes.Length)
        $stream.Close()
        return Send-Request $req
    } catch {
        return @{ ok = $false; status = 0; text = $_.Exception.Message }
    }
}

function To-JsonString([string]$value) {
    if ($null -eq $value) { return 'null' }
    return (ConvertTo-Json -InputObject $value -Compress)
}

$authCode = $env:OPENAI_AUTH_CODE
$codeVerifier = $env:OPENAI_CODE_VERIFIER

# Mode 1: exchange the authorization code captured by the app's callback server.
if ($authCode -and $codeVerifier) {
    $form = 'grant_type=authorization_code&code=' + [uri]::EscapeDataString($authCode) +
        '&redirect_uri=' + [uri]::EscapeDataString($redirectUri) +
        '&client_id=' + $clientId +
        '&code_verifier=' + [uri]::EscapeDataString($codeVerifier)
    $res = Invoke-PostForm $tokenUrl $form
    if ($res.ok) {
        Write-Output ('{"ok":true,"tokens":' + $res.text + '}')
    } else {
        Write-Output ('{"ok":false,"status":' + $res.status + ',"error":' + (To-JsonString $res.text) + '}')
    }
    exit 0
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

function Invoke-RefreshToken {
    $form = 'grant_type=refresh_token&client_id=' + $clientId +
        '&redirect_uri=' + [uri]::EscapeDataString('https://openai.com/app') +
        '&refresh_token=' + [uri]::EscapeDataString($refresh)
    $res = Invoke-PostForm $tokenUrl $form
    if (-not $res.ok) {
        return @{ ok = $false; status = $res.status; text = $res.text }
    }
    try {
        $body = $res.text | ConvertFrom-Json
        $script:access = [string]$body.access_token
        if ($body.refresh_token) { $script:newRefresh = [string]$body.refresh_token }
        if ($body.expires_in) { $script:newExpires = $nowMs + ([long]$body.expires_in * 1000) }
        $script:refreshed = $true
        return @{ ok = $true; status = 200; text = '' }
    } catch {
        return @{ ok = $false; status = 0; text = $_.Exception.Message }
    }
}

if ($refresh -and $expiresMs -gt 0 -and ($expiresMs - $nowMs) -lt 60000) {
    $rr = Invoke-RefreshToken
    if (-not $rr.ok) {
        Write-Output ('{"ok":false,"status":' + $rr.status + ',"refreshFailed":true,"error":' + (To-JsonString $rr.text) + '}')
        exit 0
    }
}

$lastError = $null
for ($attempt = 0; $attempt -lt 3; $attempt++) {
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
        $lastError = @{ status = $result.status; error = $result.text; refreshFailed = $false; refreshError = '' }
        # The API can reject a token whose local expiry still looks valid
        # ("token_expired"): refresh once even if the clock check did not fire.
        if ($result.status -eq 401 -and $refresh -and -not $refreshed) {
            $rr = Invoke-RefreshToken
            if ($rr.ok) { continue }
            $lastError.refreshFailed = $true
            $lastError.refreshError = [string]$rr.text
        }
    } catch {
        $lastError = @{ status = 0; error = $_.Exception.Message; refreshFailed = $false; refreshError = '' }
    }
    if ($attempt -lt 2) { Start-Sleep -Seconds 1 }
}

$statusJson = if ($lastError -and $lastError.status) { [string]$lastError.status } else { '0' }
$errJson = if ($lastError -and $lastError.error) { To-JsonString ([string]$lastError.error) } else { '"Unknown error"' }
$refreshedJson = if ($refreshed) { 'true' } else { 'false' }
$out = '{"ok":false,"status":' + $statusJson + ',"refreshed":' + $refreshedJson
if ($refreshed) {
    $refreshJson = if ($newRefresh) { To-JsonString $newRefresh } else { 'null' }
    $expiresJson = if ($newExpires) { [string]$newExpires } else { 'null' }
    $out += ',"access":' + (To-JsonString $access) + ',"refresh":' + $refreshJson + ',"expires":' + $expiresJson
}
if ($lastError -and $lastError.refreshFailed) {
    $out += ',"refreshFailed":true,"refreshError":' + (To-JsonString ([string]$lastError.refreshError))
}
$out += ',"error":' + $errJson + '}'
Write-Output $out
exit 0
