@echo off
REM REQ-068 回退：试用期状态、综合笔试、评审打分、必修模块和出关考核的记录、设置写进报告 + JSON（退代码前用）。只加了 4 张表，REQ-062 的表和配置没改。
REM 这些记录和设置默认留着（旧代码不读）；加 --strip 才删掉设置（rot / modules / exit / assessors）和通用规则题库，考核记录和试用期状态不删。不带参数只报告；加 --apply 才写库。
REM 先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req068-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req068-rollback.ts %*
pause
