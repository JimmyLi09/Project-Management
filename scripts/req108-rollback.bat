@echo off
REM REQ-108 回退：删掉「PM 的内容，工程师要不要做」勾选表的改动记录（1 张表）和改过的勾选（1 行配置）。别的表一个字不动。
REM 不带参数只报告；加 --apply 才写库（先备份，回退前的内容导出到 data\migrations\108-engineer-picks-rollback-<时间>.json）。
REM 勾选表改过（和出厂不一样、或者有改动记录）时停下并列出，不改库；确定不要了再加 --force。只退代码不跑这个脚本也可以。
REM 用法：scripts\req108-rollback.bat [--apply] [--force] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req108-rollback.ts %*
pause
