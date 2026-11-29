@echo off
REM REQ-064 回退：删 app_settings 的交接会议上线时间（req064Since）；会议记录、破例开工、会议规则写进报告 + JSON（退代码前用）。
REM 项目里的会议字段和会议规则默认留着（旧代码不读）；加 --strip 才去掉。不带参数只报告；加 --apply 才写库。
REM 先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req064-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req064-rollback.ts %*
pause
