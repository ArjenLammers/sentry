@echo off
rem Stop local Sentry: end the keep-alive process and terminate the sentry-test-26 distro.
rem All data stays in the distro; start again with start-sentry-26.cmd.
powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='wsl.exe'\" | Where-Object { $_.CommandLine -match 'sentry-test-26 --exec sleep infinity' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
wsl.exe --terminate sentry-test-26
echo sentry-test-26 stopped
