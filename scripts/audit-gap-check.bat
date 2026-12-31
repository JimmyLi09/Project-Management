@echo off
REM 只读检查：哪些项目的「完整历史」比项目里的操作记录少了东西（操作记录满 200 条以后漏记的那些）。
REM 只读方式打开 data\audax.db，不写任何东西；不用停平台。
REM 不带参数 = 只列有缺的项目；--all = 每个项目都列
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\audit-gap-check.ts %*
pause
