@echo off
REM REQ-091 回退：去掉模块库加的 3 张表和配置，课程编号改回 M1 - M6、PS（原来的打分、点名、考核记录没有动过）。
REM 不带参数只报告；加 --apply 才写库（先备份，3 张表的内容先导出到 data\migrations）。先 pm2 stop audax 再跑。
REM 用法：scripts\req091-rollback.bat [--apply] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req091-rollback.ts %*
pause
