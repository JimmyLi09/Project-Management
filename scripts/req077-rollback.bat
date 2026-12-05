@echo off
REM REQ-077 回退：每个业务的制作方、默认表写进报告 + JSON，然后去掉服务包上的 maker / makerName、删掉 app_settings 的 rules077 和上线补标记录（退代码前用）。
REM 不带参数只报告；加 --apply 才写库。先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req077-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req077-rollback.ts %*
pause
