@echo off
REM REQ-107 回退：删掉工程师成长路径的 3 张表、「工程师路径」的设置、工程师题库。PM 路径的表、用户表、别的题库一个字不动。
REM 不带参数只报告；加 --apply 才写库（先备份，回退前的内容导出到 data\migrations\107-engineer-path-rollback-<时间>.json）。
REM 路径上已经有记录、或者工程师题库里已经有题时停下并列出，不改库；确定不要了再加 --force。只退代码不跑这个脚本也可以。
REM 用法：scripts\req107-rollback.bat [--apply] [--force] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req107-rollback.ts %*
pause
