@echo off
cd /d "%~dp0.."
node --env-file=deploy/.env.local deploy/preview.mjs
if errorlevel 1 pause
