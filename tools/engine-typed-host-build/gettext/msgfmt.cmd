@echo off
node "%~dp0msgfmt.cjs" %*
exit /b %errorlevel%
