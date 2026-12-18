@echo off
rem Start local Sentry 23.5.2 (all services, up-full.sh) in the sentry-test WSL distro and keep the distro alive.
rem Lighter, without transactions/sessions/replays: replace up-full.sh by up-trimmed.sh below.
rem WSL stops an idle distro ~15 s after the last wsl.exe process exits (global .wslconfig
rem [general] instanceIdleTimeout); Docker under systemd doesn't count. Instead of changing that
rem global setting, a hidden keep-alive process holds the distro open. Stop with stop-sentry.cmd.
powershell.exe -NoProfile -Command "if (-not (Get-CimInstance Win32_Process -Filter \"Name='wsl.exe'\" | Where-Object { $_.CommandLine -match 'sentry-test --exec sleep infinity' })) { Start-Process wsl.exe -ArgumentList '-d','sentry-test','--exec','sleep','infinity' -WindowStyle Hidden; 'keep-alive started' } else { 'keep-alive already running' }"
set "HERE=%~dp0"
set "HERE=%HERE:\=/%"
set "DRIVE=%HERE:~0,1%"
for %%L in (a b c d e f g h i j k l m n o p q r s t u v w x y z) do call set "DRIVE=%%DRIVE:%%L=%%L%%"
wsl.exe -d sentry-test -- bash "/mnt/%DRIVE%%HERE:~2%up-full.sh"
