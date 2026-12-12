@echo off
REM REQ-086 回退：删掉 7 个以外加的培训业务和它们的路径、题库、级别、路径记录（退代码前用）。
REM 原来 7 个业务的路径、级别、题库、记录不动。晋级条件里选了新业务的，把新业务从条件里拿掉。
REM 不带参数只报告；加 --apply 才写库。先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req086-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req086-rollback.ts %*
pause
