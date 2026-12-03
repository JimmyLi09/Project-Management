@echo off
REM REQ-076 回退：周报草稿和确认记录、设置写进报告 + JSON，然后删掉新表 weekly_drafts 和 app_settings 的 rules076 / req076Since（退代码前用）。项目里确认过的周报（p.update）不动。
REM 不带参数只报告；加 --apply 才写库。先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req076-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req076-rollback.ts %*
pause
