@echo off
REM REQ-099 回退:去掉「团队培训规划 ↔ 个人计划」加的 5 个字段(tp_requests 的 auto / mods / people,tp_plans 的 mods / docs)。要求、场次、反馈一行不删。
REM 不带参数只报告;加 --apply 才写库(先备份,内容导出到 data\migrations\099-team-rollback-<时间>.json)。
REM 用法:scripts\req099-rollback.bat [--apply] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req099-rollback.ts %*
pause
