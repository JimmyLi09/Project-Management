@echo off
REM REQ-097 回退:去掉知识库「谁读过 / 改版提醒重读」加的 1 张表(kb_reread)、3 个字段(kb_reads.ver / last_at、coach_cards.doc_id)、1 行设置。阅读记录一行不删。
REM 不带参数只报告;加 --apply 才写库(先备份,内容导出成 JSON)。知识库的文档、历史版本、附件,关卡、级别、个人计划都不动。
REM 用法:scripts\req097-rollback.bat [--apply] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req097-rollback.ts %*
pause
