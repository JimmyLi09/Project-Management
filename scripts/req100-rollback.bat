@echo off
REM REQ-100 回退:去掉「管理案例题已打分 —— 本人看过没有」那张小表(tr_seen100)和上线时间(since100)。作答、分数、定级结果一行不动。
REM 不带参数只报告;加 --apply 才写库(先备份,内容导出到 data\migrations\100-notice-rollback-<时间>.json)。
REM 用法:scripts\req100-rollback.bat [--apply] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req100-rollback.ts %*
pause
