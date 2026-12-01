@echo off
REM REQ-067 回退：复杂度、后备 PM、破例原因、等指派的交接写进报告 + JSON（退代码前用）。没有加表、加列。
REM 项目里的这些字段和规则默认留着（旧代码不读）；加 --strip 才去掉。不带参数只报告；加 --apply 才写库。
REM 先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req067-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req067-rollback.ts %*
pause
