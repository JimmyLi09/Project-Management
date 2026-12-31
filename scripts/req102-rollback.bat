@echo off
REM REQ-102 回退:去掉升级时补锁的「交接时的数量」(没人用过的)和「已经补过」的记号。Job Record、交接、完成包一个字不动。
REM 不带参数只报告;加 --apply 才写库(先备份,这几个字段导出到 data\migrations\102-qty-lock-rollback-<时间>.json)。
REM Sales 真正交接时锁的、PM 核对过数量的项目默认留着并列出来;加 --all 才一起去掉。
REM 用法:scripts\req102-rollback.bat [--apply] [--all] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req102-rollback.ts %*
pause
