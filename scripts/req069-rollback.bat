@echo off
REM REQ-069 回退：团队培训规划的要求、计划、每月反馈、设置写进报告 + JSON（退代码前用）。只加了 4 张新表和 app_settings 里 2 行，原来的表没改。
REM 这些记录和设置默认留着（旧代码不读）；加 --strip 才删掉设置（rules069 / req069Since），要求、计划、反馈不删。不带参数只报告；加 --apply 才写库。
REM 先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req069-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req069-rollback.ts %*
pause
