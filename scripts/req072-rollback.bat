@echo off
REM REQ-072 回退：把知识库板块 W（重点注意）的文档改成「只有业务、没有板块」，让旧代码能正常编辑；文档内容不动。
REM 不带参数只报告；加 --apply 才写库（先备份到 data\backups\pre-req072-rollback-^<时间^>.db，报告和 JSON 在 data\migrations）。
REM 重新上线后：--restore ^<那个 .json^> 把它们放回重点注意。先 pm2 stop audax 再跑。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req072-rollback.ts %*
pause
