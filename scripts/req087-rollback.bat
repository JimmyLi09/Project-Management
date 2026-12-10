@echo off
REM REQ-087 回退：删掉「额外培训内容」这张表 tr_extra（退代码前用）。先导出：每一条写进 JSON 和报告，再删表。
REM 额外内容本来就不影响过关、转正、级别、晋级、派项目限制；其他表一行不动。
REM 不带参数只报告；加 --apply 才写库。先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req087-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req087-rollback.ts %*
pause
