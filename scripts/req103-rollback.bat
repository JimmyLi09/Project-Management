@echo off
REM REQ-103 回退:去掉「清单表格多显示哪几栏」那张小表(ui_prefs103)。清单项、状态、内容、参考图、收料记录一个字不动。
REM 不带参数只报告;加 --apply 才写库(先备份,多显示的设置和 Latest Info 的图片导出到 data\migrations\103-checklist-grid-rollback-<时间>.json)。
REM 贴在 Latest Info 里的图片默认留着并列出来;加 --all 才一起去掉。
REM 用法:scripts\req103-rollback.bat [--apply] [--all] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req103-rollback.ts %*
pause
