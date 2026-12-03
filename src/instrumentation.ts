/* Next.js 服务启动时跑一次(只在 Node 运行时)。
   REQ-076:启动后马上看「这一周」的周报草稿生成了没有,并且每 5 分钟再看一次(周一 07:00 服务器没开也不会漏)。 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { startWeekly } = await import('./server/weeklyRun');
  startWeekly();
}
