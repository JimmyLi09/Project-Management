@echo off
REM REQ-106 回退：删掉工程师能力矩阵的 5 张表和 2 行配置（技术方向清单、6 个动作）。PM 的能力矩阵、用户表、职位清单一个字不动。
REM 不带参数只报告；加 --apply 才写库（先备份，回退前的内容导出到 data\migrations\106-eng-matrix-rollback-<时间>.json）。
REM 表里有内容（级别、动作明细、升级申请）时停下并列出是谁的，不改库；确定不要了再加 --force。只退代码不跑这个脚本也可以。
REM 用法：scripts\req106-rollback.bat [--apply] [--force] [数据库路径]
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req106-rollback.ts %*
pause
