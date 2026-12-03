@echo off
REM REQ-074 回退：「等我处理」的提醒和规则写进报告 + JSON，然后删掉新表 nudges 和 app_settings 的 rules074（退代码前用）。原来的表没改。
REM 不带参数只报告；加 --apply 才写库。先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req074-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req074-rollback.ts %*
pause
