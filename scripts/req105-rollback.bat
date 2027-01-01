@echo off
REM REQ-105 回退：职位清单、晋级条件回到「职位分两条线」之前的样子（拿掉 Junior Engineer / Senior Engineer 和工程师线的出厂晋级条件）。
REM 不带参数只报告；加 --apply 才写库（先备份，回退前的内容导出到 data\migrations\105-position-lines-rollback-<时间>.json）。
REM 新加的职位还有人在用时停下并列出是谁，不硬删。不改任何人的职位级别、账号角色、带教人；KPI 的记录不动。
REM 用法：scripts\req105-rollback.bat [--apply] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req105-rollback.ts %*
pause
