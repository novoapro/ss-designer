@echo off
rem Runs the ssd command from any folder on Windows. The file "ssd" next to this one does it on a Mac.
setlocal
set "INIT_CWD=%CD%"
node "%~dp0node_modules\tsx\dist\cli.mjs" "%~dp0packages\cli\src\main.ts" %*
