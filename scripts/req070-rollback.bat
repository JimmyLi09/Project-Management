@echo off
REM REQ-070 回退：项目结束评分卡、Sales 季度反馈、季度评估结果、月度改进项、开关、晋级条件（现在的和上线前的）写进报告 + JSON（退代码前用）。只加了 4 张新表和设置里 2 行。
REM 记录默认都留着（旧代码不读）。加 --promo 把「新人培训 - 晋级条件」里的能力矩阵放回上线前的那一份；加 --strip 删掉开关和上线时间。不带参数只报告；加 --apply 才写库。
REM 先 pm2 stop audax 再跑。写库前会先把 data\audax.db 备份到 data\backups\pre-req070-rollback-^<时间^>.db。
cd /d "%~dp0.."
node --no-warnings --import ./scripts/ts-register.mjs scripts\req070-rollback.ts %*
pause
