@echo off
REM REQ-090 – 099 升级前后对一遍：导出每个人的关卡状态、级别、出关考核、KPI 数字，两次导出逐项比。
REM 只读：先把 data\audax.db 在线备份到系统临时目录，在副本上算；正式的库不写。不用停平台。
REM 不带参数 = 导出一份到 data\migrations\090-snapshot-^<时间^>.json
REM --like ^<之前那份.json^> = 按之前那份的时间点再导出一份，并直接和它比
REM --compare ^<之前.json^> ^<之后.json^> = 只比两份
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req090-snapshot.ts %*
pause
