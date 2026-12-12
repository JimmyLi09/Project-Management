@echo off
REM REQ-081 回退：能力矩阵的动作明细、升级申请、设置写进报告 + JSON，然后删掉 3 张新表（skill_acts / skill_act_log / skill_reqs）和 app_settings 的 rules081（退代码前用）。已经采纳的等级和能力矩阵不动。
REM 不带参数只报告；加 --apply 才写库。先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req081-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req081-rollback.ts %*
pause
