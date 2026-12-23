@echo off
REM REQ-093 回退:去掉入职定级五步加的 4 张表(摸底成绩、案例题作答和评分、跳过记录、在职测评)、定级结果表的 4 个字段、案例题库的设置。
REM 不带参数只报告;加 --apply 才写库(先备份,内容导出成 JSON)。原来的定级结果、关卡、级别、个人计划都不动。
REM 用法:scripts\req093-rollback.bat [--apply] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req093-rollback.ts %*
pause
