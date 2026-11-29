@echo off
REM REQ-065 回退：给按轮记的新修改记录的「修改内容」填上摘要（旧代码的页面上看得到内容），其他字段、附件表、规则都留着。
REM 不带参数只报告；加 --apply 才写库（先备份到 data\backups\pre-req065-rollback-^<时间^>.db，报告和 JSON 在 data\migrations）。
REM REQ-063 的老记录一个字不动。先 pm2 stop audax 再跑。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req065-rollback.ts %*
pause
