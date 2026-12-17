@echo off
rem Launch Control without a terminal. Run "npm install" once beforehand.
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
