@echo off
REM REQ-094 回退:清掉「每关并排的管理模块 / 1 对 1 提问 / 案例」和「晋级路线每级 4 段说明」里 PD / BD 改过的内容(tr_config 里的 side、posinfo 两行)。
REM 不带参数只报告;加 --apply 才写库(先备份,内容导出成 JSON)。不跑这个脚本也可以直接退代码:旧代码不读这两行。
REM 关卡、过关记录、级别、职位清单、晋级条件都不动。
REM 用法:scripts\req094-rollback.bat [--apply] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req094-rollback.ts %*
pause
