@echo off
REM REQ-080 回退：每周带教的记录、名单、设置写进报告 + JSON，然后删掉 4 张新表（coach_weeks / coach_tally / coach_members / coach_acks）和 app_settings 的 rules080（退代码前用）。别的表、能力矩阵的等级不动。
REM 不带参数只报告；加 --apply 才写库。先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req080-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req080-rollback.ts %*
pause
