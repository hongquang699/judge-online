# Ứng dụng máy chủ: bật Docker và máy chấm, hiện địa chỉ cho máy con, mở bảng điều khiển. Chạy bằng "Mo may chu.cmd".
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$Host.UI.RawUI.WindowTitle = 'Judge Online - Máy chủ'

function Test-Docker { cmd /c 'docker info >nul 2>&1'; $LASTEXITCODE -eq 0 }

function Get-AdminPassword {
    # Mật khẩu quản trị nằm trong .env, tạo một lần.
    $file = Join-Path $PSScriptRoot '.env'
    $lines = @(if (Test-Path $file) { [IO.File]::ReadAllLines($file) })
    $found = $lines | Where-Object { $_ -match '^ADMIN_PASSWORD=.+' } | Select-Object -First 1
    if ($found) { return $found.Substring('ADMIN_PASSWORD='.Length) }
    $chars = 'abcdefghjkmnpqrstuvwxyz23456789'
    $bytes = New-Object byte[] 12
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $new = -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
    $keep = @($lines | Where-Object { $_ -notmatch '^ADMIN_PASSWORD=' })
    [IO.File]::WriteAllLines($file, [string[]]($keep + "ADMIN_PASSWORD=$new"))
    $new
}

function Get-LanAddress {
    # Mọi địa chỉ đang dùng (kể cả điểm phát Wi-Fi), trừ mạng ảo nội bộ của WSL và Hyper-V.
    @(Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notmatch '^(127|169\.254)\.' -and $_.InterfaceAlias -notmatch 'WSL|Default Switch' } |
        ForEach-Object { $_.IPAddress })
}

try {
    if (-not (Test-Docker)) {
        Write-Host 'Đang bật Docker...'
        $exe = @("$env:LOCALAPPDATA\Programs\DockerDesktop\Docker Desktop.exe", "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
        if (-not $exe) { throw 'Chưa cài Docker Desktop.' }
        Start-Process $exe
        $until = (Get-Date).AddMinutes(4)
        while (-not (Test-Docker)) {
            if ((Get-Date) -gt $until) { throw 'Docker không lên sau 4 phút.' }
            Start-Sleep 2
        }
    }

    $password = Get-AdminPassword
    # Cổng web lấy từ WEB_PORT trong .env (docker compose cũng đọc biến này), mặc định 3000.
    $envFile = Join-Path $PSScriptRoot '.env'
    $port = (@(if (Test-Path $envFile) { [IO.File]::ReadAllLines($envFile) }) | Where-Object { $_ -match '^WEB_PORT=\d+$' } | Select-Object -First 1) -replace '^WEB_PORT=', ''
    if (-not $port) { $port = '3000' }
    $urls = @(Get-LanAddress | ForEach-Object { "http://${_}:$port" })
    $env:LAN_URL = $urls -join '  hoặc  '
    Write-Host 'Đang bật máy chấm...'
    # Dựng lại nếu mã đã đổi; không có mạng thì dùng bản đã dựng.
    cmd /c 'docker compose build >nul 2>&1'
    if ($LASTEXITCODE -ne 0) { Write-Host 'Không dựng lại được (có thể do không có mạng), dùng bản đã dựng trước đó.' -ForegroundColor Yellow }
    cmd /c 'docker compose up -d'
    if ($LASTEXITCODE -ne 0) { throw 'Không bật được máy chấm.' }
    $until = (Get-Date).AddMinutes(1)
    while ($true) {
        try { Invoke-WebRequest "http://localhost:$port/login" -UseBasicParsing -TimeoutSec 5 | Out-Null; break } catch {
            if ((Get-Date) -gt $until) { throw 'Trang web không lên.' }
            Start-Sleep 1
        }
    }

    Write-Host ''
    Write-Host '================ MÁY CHỦ ĐANG CHẠY ================' -ForegroundColor Green
    if ($urls) { Write-Host "Máy con mở:     $env:LAN_URL" -ForegroundColor Yellow } else { Write-Host 'Máy này chưa nối mạng LAN.' -ForegroundColor Red }
    Write-Host 'Quản trị:       tên  admin'
    Write-Host "                mật khẩu  $password"
    Write-Host 'Giữ cửa sổ này mở: máy sẽ không tự ngủ (gập nắp vẫn ngủ).'

    # Giữ máy thức khi cửa sổ còn mở: ES_CONTINUOUS | ES_SYSTEM_REQUIRED.
    Add-Type -Namespace Judge -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
    [Judge.Power]::SetThreadExecutionState([uint32]2147483649) | Out-Null

    try { Start-Process msedge "--app=http://localhost:$port/admin" } catch { Start-Process "http://localhost:$port/admin" }
    $answer = Read-Host 'Gõ T rồi Enter để tắt máy chủ; chỉ Enter để đóng cửa sổ (máy chủ vẫn chạy)'
    if ($answer -eq 'T') { cmd /c 'docker compose stop' }
} catch {
    Write-Host "Lỗi: $($_.Exception.Message)" -ForegroundColor Red
    Read-Host 'Nhấn Enter để đóng'
}
