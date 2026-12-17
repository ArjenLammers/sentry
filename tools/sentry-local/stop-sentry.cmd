@echo off
rem Stop local Sentry: end the keep-alive process and terminate the sentry-test distro.
rem All data stays in the distro; start again with start-sentry.cmd.
powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='wsl.exe'\" | Where-Object { $_.CommandLine -match 'sentry-test --exec sleep infinity' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
wsl.exe --terminate sentry-test
echo sentry-test stopped
