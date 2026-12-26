@echo off
rem Runs the ssd command with the app itself, so Node.js is not needed. The file "ssd" next to this one does it on a Mac.
setlocal
set "INIT_CWD=%CD%"
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0..\..\SS Designer.exe" "%~dp0cli.mjs" %*
