# Bật/tắt máy chấm phụ và xuất thư mục may-cham-phu để chép sang máy khác. Chạy bằng "May cham phu.cmd" trên máy chủ.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$utf8 = New-Object Text.UTF8Encoding $false
$bom = New-Object Text.UTF8Encoding $true
$envFile = Join-Path $PSScriptRoot '.env'

function Get-EnvValue($name) {
    $line = @(if (Test-Path $envFile) { [IO.File]::ReadAllLines($envFile) }) | Where-Object { $_ -like "$name=*" } | Select-Object -First 1
    if ($line) { $line.Substring($name.Length + 1) }
}
function Set-EnvValue($name, $value) {
    $keep = @(if (Test-Path $envFile) { [IO.File]::ReadAllLines($envFile) }) | Where-Object { $_ -notlike "$name=*" }
    if ($value) { $keep = @($keep) + "$name=$value" }
    [IO.File]::WriteAllLines($envFile, [string[]]@($keep), $utf8)
}
function New-Secret {
    $bytes = New-Object byte[] 16
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    -join ($bytes | ForEach-Object { $_.ToString('x2') })
}

try {
    $on = [bool](Get-EnvValue 'COMPOSE_FILE')
    Write-Host "Máy chấm phụ: $(if ($on) { 'đang BẬT' } else { 'đang TẮT' })"
    Write-Host '1. Bật và xuất thư mục may-cham-phu (chép bằng USB sang máy khác)'
    Write-Host '2. Tắt (hàng đợi không mở ra mạng nữa)'
    Write-Host '3. Đổi mật khẩu rồi xuất lại (khi lỡ để lộ thư mục may-cham-phu)'
    $choice = Read-Host 'Chọn 1, 2 hoặc 3'
    if ($choice -eq '2') {
        Set-EnvValue 'COMPOSE_FILE' $null
        Write-Host 'Đang mở lại máy chủ để đóng cổng hàng đợi (cổng còn mở tới khi máy chủ lên lại).' -ForegroundColor Yellow
        Start-Process -FilePath (Join-Path $PSScriptRoot 'Mo may chu.cmd')
        return
    }
    if ($choice -notin '1', '3') { return }
    cmd /c 'docker info >nul 2>&1'
    if ($LASTEXITCODE -ne 0) { throw 'Docker chưa chạy, hãy mở "Mo may chu.cmd" trước.' }
    if ($choice -eq '3' -or -not (Get-EnvValue 'REDIS_PASSWORD')) { Set-EnvValue 'REDIS_PASSWORD' (New-Secret) }
    if ($choice -eq '3' -or -not (Get-EnvValue 'MAY_PHU_PASSWORD')) { Set-EnvValue 'MAY_PHU_PASSWORD' (New-Secret) }

    Write-Host 'Đang dựng và xuất máy chấm (vài phút, khoảng 1 GB)...'
    cmd /c 'docker compose build worker >nul 2>&1'
    if ($LASTEXITCODE -ne 0) { Write-Host 'Không dựng lại được, dùng bản đã dựng trước đó.' -ForegroundColor Yellow }
    $dir = Join-Path $PSScriptRoot 'may-cham-phu'
    New-Item -ItemType Directory -Force $dir | Out-Null
    cmd /c 'docker tag judgeonline-worker may-cham-phu:latest && docker save -o may-cham-phu\may-cham.tar may-cham-phu:latest'
    if ($LASTEXITCODE -ne 0) { throw 'Không xuất được image máy chấm.' }
    Copy-Item (Join-Path $PSScriptRoot 'worker\seccomp.json') $dir -Force

    $ip = Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notmatch '^(127|169\.254|26)\.' -and $_.InterfaceAlias -notmatch 'WSL|Default Switch|VPN' } |
        Select-Object -First 1 -ExpandProperty IPAddress
    [IO.File]::WriteAllLines("$dir\.env", [string[]]@("MAY_CHU=$ip", "MAY_PHU_PASSWORD=$(Get-EnvValue 'MAY_PHU_PASSWORD')", 'WORKERS=4', 'SLOTS=4'), $utf8)
    [IO.File]::WriteAllText("$dir\compose.yml", @'
# Máy chấm phụ: chỉ lấy bài từ máy chủ và trả kết quả, không mở cổng nào.
name: may-cham-phu
services:
  worker:
    image: may-cham-phu:latest
    pull_policy: never
    restart: unless-stopped
    # Không privileged: sandbox chỉ cần các quyền dưới đây (giống docker-compose.yml của máy chủ).
    cap_add: [SYS_ADMIN, SETUID, SETGID, CHOWN, DAC_OVERRIDE, FOWNER]
    security_opt: [apparmor=unconfined, seccomp=./seccomp.json]
    cgroup: private
    environment:
      HELPER: "1"
      MACHINE: ${COMPUTERNAME:-may-phu}
      REDIS_ADDR: ${MAY_CHU}:6379
      REDIS_USER: may-phu
      REDIS_PASSWORD: ${MAY_PHU_PASSWORD}
      WORKERS: ${WORKERS:-4}
      SLOTS: ${SLOTS:-4}
'@, $utf8)
    [IO.File]::WriteAllText("$dir\Chay may cham.cmd", "@powershell -NoProfile -ExecutionPolicy Bypass -File `"%~dp0chay.ps1`"`r`n", [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText("$dir\chay.ps1", @'
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$Host.UI.RawUI.WindowTitle = 'Máy chấm phụ'
function Test-Docker { cmd /c 'docker info >nul 2>&1'; $LASTEXITCODE -eq 0 }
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
    $file = Join-Path $PSScriptRoot '.env'
    $lines = [IO.File]::ReadAllLines($file)
    $old = ($lines | Where-Object { $_ -like 'MAY_CHU=*' } | Select-Object -First 1) -replace '^MAY_CHU=', ''
    $ip = Read-Host "Địa chỉ IP máy chủ [$old]"
    if (-not $ip) { $ip = $old }
    if ($ip -notmatch '^[\w.-]+$') { throw 'Địa chỉ không hợp lệ.' }
    $new = @($lines | Where-Object { $_ -notlike 'MAY_CHU=*' }) + "MAY_CHU=$ip"
    [IO.File]::WriteAllLines($file, [string[]]$new, (New-Object Text.UTF8Encoding $false))
    $tcp = New-Object Net.Sockets.TcpClient
    try { if (-not $tcp.ConnectAsync($ip, 6379).Wait(4000)) { throw 'x' } } catch { throw "Không nối được máy chủ $ip cổng 6379: kiểm tra cùng mạng, máy chủ đã bật máy chấm phụ và tường lửa." } finally { $tcp.Close() }
    Write-Host 'Đang nạp máy chấm...'
    cmd /c 'docker load -i may-cham.tar'
    if ($LASTEXITCODE -ne 0) { throw 'Không nạp được may-cham.tar.' }
    cmd /c 'docker compose up -d'
    if ($LASTEXITCODE -ne 0) { throw 'Không bật được máy chấm.' }
    Add-Type -Namespace Judge -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
    [Judge.Power]::SetThreadExecutionState([uint32]2147483649) | Out-Null
    Write-Host "Máy này đang chấm cho $ip. Xem trạng thái ở trang Máy chủ." -ForegroundColor Green
    Write-Host 'Giữ cửa sổ này mở để máy không tự ngủ.'
    Read-Host 'Nhấn Enter để dừng máy chấm phụ' | Out-Null
    cmd /c 'docker compose stop'
} catch {
    Write-Host "Lỗi: $($_.Exception.Message)" -ForegroundColor Red
    Read-Host 'Nhấn Enter để đóng'
}
'@, $bom)
    Write-Host ''
    Write-Host "Xong: $dir" -ForegroundColor Green
    Write-Host 'Chép cả thư mục bằng USB sang máy có Docker Desktop, rồi bấm đúp "Chay may cham.cmd".'
    Write-Host 'Thư mục này chứa mật khẩu hàng đợi: chỉ để ở máy người quản lý, đừng đưa thí sinh.' -ForegroundColor Yellow
    Set-EnvValue 'COMPOSE_FILE' 'docker-compose.yml;docker-compose.lan.yml'
    Write-Host 'Đang mở lại máy chủ để nhận máy chấm phụ.' -ForegroundColor Yellow
    Start-Process -FilePath (Join-Path $PSScriptRoot 'Mo may chu.cmd')
    Read-Host 'Nhấn Enter để đóng'
} catch {
    Write-Host "Lỗi: $($_.Exception.Message)" -ForegroundColor Red
    Read-Host 'Nhấn Enter để đóng'
}
