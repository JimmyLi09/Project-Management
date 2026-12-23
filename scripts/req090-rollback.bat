@echo off
REM REQ-090 回退：把 3 个内置职位的名称改回原来的（PM / Senior PM / PM Director），退代码前用。
REM REQ-090 没有加表、没有加字段；菜单和 Sales 不看 KPI 没有数据变化，退代码即可。每个人的职位级别、区间、晋级条件都不动。
REM 不带参数只报告；加 --apply 才写库。先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req090-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req090-rollback.ts %*
pause
