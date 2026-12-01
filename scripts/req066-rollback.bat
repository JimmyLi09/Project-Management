@echo off
REM REQ-066 回退：延期记录、新版资料的处理、原计划、阶段重合写进报告 + JSON（退代码前用）。没有加表、加列、加设置。
REM 项目里的这些字段默认留着（旧代码不读）；加 --strip 才去掉，并把有重合的阶段改回首尾相接。不带参数只报告；加 --apply 才写库。
REM 先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req066-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req066-rollback.ts %*
pause
