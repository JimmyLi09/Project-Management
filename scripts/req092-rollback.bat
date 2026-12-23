@echo off
REM REQ-092 回退:去掉个人计划的 3 张表(关卡、级别、模块、课程、额外内容、试用期状态都没有动过)。
REM 不带参数只报告;加 --apply 才写库(先备份,3 张表的内容先导出到 data\migrations)。先 pm2 stop audax 再跑。
REM 用法:scripts\req092-rollback.bat [--apply] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req092-rollback.ts %*
pause
