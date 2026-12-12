@echo off
REM REQ-082 回退：情境卡的卡片库、抽题记录、设置写进报告 + JSON，然后删掉「只有情境题得分」的周记录、去掉周记录里 REQ-082 加的 2 个字段、删掉 2 张新表（coach_cards / coach_draws）和 app_settings 的 seed082 / rules082（退代码前**必须**先跑）。已经保存过的周记录里的情境题得分不动。
REM 不带参数只报告；加 --apply 才写库。先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req082-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req082-rollback.ts %*
pause
