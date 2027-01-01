@echo off
REM REQ-101 回退:把团队培训规划的负责人改回升级前的人(升级时把不是 PD / BD 的负责人改成了总监 PD 的账号)。要求、计划、反馈、情境卡一行不动。
REM 不带参数只报告;加 --apply 才写库(先备份,回退前的规则导出到 data\migrations\101-team-owner-rollback-<时间>.json)。
REM PD / BD 升级后又改过负责人的那一块不动,只在报告里列出来。
REM 用法:scripts\req101-rollback.bat [--apply] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req101-rollback.ts %*
pause
