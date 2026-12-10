@echo off
REM REQ-085 回退：用了新职位（Engineer 等）的人职位级别清空，删掉新职位和它们的积分区间 / 晋级条件（退代码前用）。
REM 手动加进培训名单的人保留（带教人、新人期不动）。原来 4 个职位的区间不动。
REM 不带参数只报告；加 --apply 才写库。先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req085-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req085-rollback.ts %*
pause
