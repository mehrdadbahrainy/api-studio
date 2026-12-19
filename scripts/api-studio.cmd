@echo off
node "%~dp0cli\api-studio.cjs" %*
exit /b %errorlevel%
