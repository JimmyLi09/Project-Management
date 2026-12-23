@echo off
REM REQ-098 回退:去掉「KPI 建议补训 / 改进项进个人计划」加的 2 张表(k98_fix、k98_monthly)。kq_monthly 一行不动。
REM 不带参数只报告;加 --apply 才写库(先备份,内容导出到 data\migrations\098-kpi-rollback-<时间>.json)。
REM 用法:scripts\req098-rollback.bat [--apply] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req098-rollback.ts %*
pause
