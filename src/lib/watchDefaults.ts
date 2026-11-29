/* ===== REQ-072 ·「重点注意」的默认内容(来自原型 v5 页签 ⑨)=====
   不自动写进知识库:PD / BD 在某个业务的「重点注意」页还是空的时候,点「载入默认内容」才生成(一条一篇文档,之后随便改 / 删)。 */
import type { KbBiz } from './bizMap';

export const DEFAULT_WATCH: Partial<Record<KbBiz, [string, string][]>> = {
  overview: [
    ['开始制作前开 3 次交接会议（M1 / M2 / M3），会后当天发要点。没开会不开工。', 'Hold the three handover meetings (M1 / M2 / M3) before production and send the key points the same day. No meeting, no start.'],
    ['每一轮把各方意见（开发商、建筑师、景观……）收齐，截止后汇总，客户确认了才交制作。不转发原话。', 'Each round, collect comments from every party (developer, architect, landscape…), consolidate after the cut-off and get the client’s confirmation before production starts. Never forward raw comments.'],
    ['已确认的资料来了新版本，当天选处理方式并发 DC 邮件。日期要跟着动。', 'When a confirmed material arrives in a new revision, choose the handling and send the DC email the same day. Dates must follow.'],
    ['截止后才来的意见进下一轮，不连夜插进去改（开盘前一周除外，由 PD / BD 决定）。', 'Comments that arrive after the cut-off go into the next round — no overnight squeezing in (except the week before launch, decided by PD / BD).'],
    ['大改动要加重点标注（如「立面设计大规模修改」），并告诉 Sales。', 'Flag major changes (e.g. “facade redesigned”) and tell Sales.'],
    ['发客户前自己先看一遍：图层、多余模型、拼写、logo、像素规格。', 'Check it yourself before sending to the client: layers, stray models, spelling, logos, resolution specs.'],
  ],
  persp: [
    ['白模先让客户 shortlist 角度，再进 AI', 'Have the client shortlist angles on the white model before the AI stage'],
    ['AI 小样阶段锁定角度 + 氛围，之后再改 = 收费', 'Angle and mood are locked at the AI sample stage; changes after that are chargeable'],
    ['开始 AI 前发 Summary & update 邮件（U）', 'Send the Summary & update email (U) before starting the AI stage'],
    ['各方意见（开发商 / 建筑 / 室内 / 景观 / 市场 / 广告）一次汇总', 'Consolidate comments from all parties (developer / architect / ID / landscape / marketing / agency) in one go'],
    ['彩平必须有户型平面', 'Coloured floor plans need the unit layout plans'],
    ['设计院投标项目时间另排，一般更短', 'Competition projects for design institutes are scheduled separately — usually shorter'],
  ],
  anim: [
    ['脚本 PM 负责，模型深圳同步开工', 'The PM owns the script; Shenzhen starts the model in parallel'],
    ['预演以往最耗时：控制在 3 天 + 意见轮', 'The preview has been the biggest time sink: keep it to 3 days plus comment rounds'],
    ['预演锁定后不改镜头路径', 'No camera-path changes once the preview is locked'],
    ['渲染像素先定，4K / 8K 另计时间与费用', 'Fix the render resolution first; 4K / 8K costs extra time and fees'],
    ['成品检查音乐、文字描述、拼写和 logo', 'Check music, captions, spelling and logos on the final cut'],
  ],
  model: [
    ['只接受最终 BP 图，反复改会损坏模型', 'Accept final BP drawings only — repeated changes damage the model'],
    ['门尺寸决定模型能否进场', 'Door size decides whether the model can get in'],
    ['插头放底座内，和 ID 对展台', 'Keep the plug inside the base; align the plinth with ID'],
    ['海外项目：打包前签收', 'Overseas projects: sign-off before packing'],
    ['备件：阳台、立面、树、人', 'Spares: balconies, facades, trees, figures'],
    ['送到时机 = showflat 收尾', 'Deliver when the show flat is being finished'],
  ],
  digital: [
    ['硬装 100% 准确（COH 验房）', 'Fixed finishes must be 100% accurate (COH inspection)'],
    ['点位数 = 工作量 = 报价', 'Number of hotspots = workload = quotation'],
    ['多顾问：客户先内部汇总意见', 'Several consultants: the client consolidates comments internally first'],
    ['高清阶段只做 PS 修改，重渲先找业务', 'High-res stage takes Photoshop fixes only; re-rendering goes through Sales first'],
    ['服务器账号不要存在共享文件里', 'Never keep server accounts in shared files'],
  ],
  saleskit: [
    ['区位图 / 总图 / 立面表必须要工作文件', 'Location map, site plan and elevation chart must come as working files'],
    ['每个交互先问 IT 能否实现', 'Ask IT whether each interaction is feasible first'],
    ['图片 PC ≈ 500 KB · 手机 ≈ 100 KB · ≤ 1 MB', 'Images: PC ≈ 500 KB · mobile ≈ 100 KB · ≤ 1 MB'],
    ['视频同时出 MP4 + webm', 'Export videos as both MP4 and webm'],
    ['上架审核要 2 – 4 周，倒推时间', 'Store review takes 2 – 4 weeks — plan backwards'],
  ],
  led: [
    ['生产周期是硬约束：倒推下单日', 'Production lead time is a hard limit: work back to the order date'],
    ['不要太早到场（防潮）；不正对空调', 'Do not deliver too early (moisture); not facing the air-con'],
    ['每批模组有色差，备品保管好', 'Each module batch differs in colour — keep the spares safe'],
    ['国内安装人员：提前办签证机票', 'Installers from China: arrange visas and flights early'],
    ['投影距离 = 屏宽 × 投射比', 'Throw distance = screen width × throw ratio'],
    ['安装调试必须现场已通电', 'Site power must be on for installation and commissioning'],
  ],
  control: [
    ['先锁设备清单，再做 UI', 'Lock the equipment list before designing the UI'],
    ['视频文件名定稿后不要改（指令绑定）', 'Do not rename video files once final (commands are bound to them)'],
    ['无线易受干扰，关键场景用有线', 'Wireless is easily disturbed — use wired for key scenes'],
    ['交接留程序备份 + IP 表', 'Hand over with a program backup and the IP table'],
  ],
};
