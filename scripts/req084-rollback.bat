@echo off
REM REQ-084 回退：题库上传的备份表 tr_quiz_bak 写进报告 + JSON，然后删掉这张表（退代码前用）。已经导入的题留在题库里，不动。
REM 不带参数只报告；加 --apply 才写库。先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req084-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req084-rollback.ts %*
pause
