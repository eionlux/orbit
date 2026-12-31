# Build Orbit Web Terminal and deploy static files to trade.cerecin.xyz VPS
# Usage: powershell -ExecutionPolicy Bypass -File scripts/deploy.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

npm run build
if ($LASTEXITCODE -ne 0) { throw 'npm run build failed' }

$tar = Join-Path $root 'orbit-dist.tar.gz'
& C:\Windows\System32\tar.exe -czf $tar -C dist .
if ($LASTEXITCODE -ne 0) { throw 'tar failed' }

$key = 'C:\Users\Plus\ssh-tools\id_ed25519'
$kh = 'C:\Users\Plus\ssh-tools\known_hosts'
$opts = @('-i', $key, '-o', 'IdentitiesOnly=yes', '-o', "UserKnownHostsFile=$kh")
$ssh = 'C:\Windows\System32\OpenSSH\ssh.exe'
$scp = 'C:\Windows\System32\OpenSSH\scp.exe'

& $scp @opts $tar root@187.53.92.63:/tmp/orbit-dist.tar.gz
if ($LASTEXITCODE -ne 0) { throw 'scp failed' }

& $ssh @opts root@187.53.92.63 'mkdir -p /var/www/orbit-trade && rm -rf /var/www/orbit-trade/assets && tar -xzf /tmp/orbit-dist.tar.gz -C /var/www/orbit-trade && rm -f /tmp/orbit-dist.tar.gz && chown -R root:root /var/www/orbit-trade && find /var/www/orbit-trade -type d -exec chmod 755 {} + && find /var/www/orbit-trade -type f -exec chmod 644 {} + && ls -la /var/www/orbit-trade'
if ($LASTEXITCODE -ne 0) { throw 'remote extract failed' }

Remove-Item $tar -Force -ErrorAction SilentlyContinue
Write-Host 'Deployed OK -> https://trade.cerecin.xyz' -ForegroundColor White
