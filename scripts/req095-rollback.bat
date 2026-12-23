@echo off
REM REQ-095 回退:去掉管理行为评分、补训项、补训提醒 3 张表和补训对应表的设置(评估记录、关卡、级别、个人计划的项都不动)。
REM 不带参数只报告;加 --apply 才写库(先备份,内容导出成 JSON)。先 pm2 stop audax。
REM 用法:scripts\req095-rollback.bat [--apply] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req095-rollback.ts %*
pause
