/* ===== REQ-035: 知识库的服务端读写 =====
   API 路由只管鉴权与 HTTP,清洗和落库的规矩都在这里,四个路由共用一份。 */
import {
  deleteKbFile, getDb, getKbDoc, insertKbDoc, insertKbFile, insertKbVersion,
  listKbDocs, listKbVersions, updateKbDoc, type KbRow,
} from './db';
import { KB_CATEGORIES, type KbAttachment, type KbCategory, type KbDoc, type KbExample, type KbVersion } from '@/lib/kb';
import { SVC } from '@/lib/templates';
import { STAGES } from '@/lib/templates';
import { bizSecError } from '@/lib/bizMap';
import { previewKind } from '@/lib/kbPreview';
import { mapDocId, previewsOfDoc } from './kbStore';
import { queuePreview } from './kbPreview';

export const MAX_BODY = 400_000;          // 一篇文档正文上限(约 20 万汉字)
export const MAX_FILE = 8 * 1024 * 1024;  // 单个上传文件 8MB
const CATS = new Set(KB_CATEGORIES.map((c) => c[0]));

const jparse = <T,>(s: string, d: T): T => { try { return JSON.parse(s) as T; } catch { return d; } };

export function rowToDoc(r: KbRow, mapId: string | null = mapDocId(getDb())): KbDoc {
  const a = jparse<{ svc?: string[]; stage?: string[]; tpl?: string; example?: KbExample }>(r.anchors, {});
  return {
    biz: r.biz || null, sec: r.sec || null,
    ...(mapId && r.id === mapId ? { isMap: true } : {}),
    id: r.id, title: r.title, titleEn: r.title_en,
    category: (CATS.has(r.category as KbCategory) ? r.category : 'other') as KbCategory,
    tags: jparse<string[]>(r.tags, []),
    body: r.body,
    anchors: { svc: a.svc || [], stage: a.stage || [], ...(a.tpl ? { tpl: a.tpl } : {}), ...(a.example ? { example: a.example } : {}) },
    attachments: jparse<KbAttachment[]>(r.attachments, []),
    version: r.version,
    updatedAt: r.updated_at, updatedBy: r.updated_by,
    createdAt: r.created_at, createdBy: r.created_by,
  };
}

export const allDocs = (): KbDoc[] => { const m = mapDocId(getDb()); return listKbDocs().map((r) => rowToDoc(r, m)); };
export const oneDoc = (id: string): KbDoc | undefined => { const r = getKbDoc(id); return r ? rowToDoc(r) : undefined; };
/* 读单篇时顺带附件的预览状态(REQ-061) */
export const oneDocWithPreviews = (id: string): KbDoc | undefined => {
  const d = oneDoc(id);
  return d ? { ...d, previews: previewsOfDoc(getDb(), id) } : undefined;
};
export const versionsOf = (id: string): KbVersion[] =>
  listKbVersions(id).map((v) => ({ version: v.version, title: v.title, body: v.body, summary: v.summary, at: v.at, by: v.by }));

const cleanExample = (x: unknown): KbExample | null => {
  const e = (x || {}) as { project?: unknown; note?: unknown };
  const project = String(e.project ?? '').trim().slice(0, 120), note = String(e.note ?? '').trim().slice(0, 500);
  return project || note ? { project, note } : null;
};
/* 保存时:邮件模板的标记(tpl)一直留着;项目例子没带就留原来的 */
export function keepAnchors(curJson: string, c: { anchors: { svc: string[]; stage: string[] }; hasExample: boolean; example: KbExample | null }) {
  const old = jparse<{ tpl?: string; example?: KbExample }>(curJson, {});
  const example = c.hasExample ? c.example : old.example || null;
  return { ...c.anchors, ...(old.tpl ? { tpl: old.tpl } : {}), ...(example ? { example } : {}) };
}

export interface DocInput {
  title?: unknown; titleEn?: unknown; category?: unknown; tags?: unknown;
  body?: unknown; anchors?: unknown; summary?: unknown;
  biz?: unknown; sec?: unknown;   // REQ-061:没带就不改(老的调用方)
}

/* 清洗一份来自浏览器的输入。锚点按已知的服务类型 / 阶段过一遍,
   免得把任意字符串塞进去,后面按锚点查文档时对不上。 */
export function clean(inp: DocInput) {
  const title = String(inp.title ?? '').trim().slice(0, 200);
  const body = String(inp.body ?? '');
  if (body.length > MAX_BODY) throw new Error('正文过长(上限 40 万字符)');
  const a = (inp.anchors || {}) as { svc?: unknown; stage?: unknown; example?: unknown };
  const stageKeys = new Set<string>(STAGES.map((s) => s[0] as string));
  /* REQ-061:业务 × 板块。非「总览」只能 B / C / D,不合法就拒(前端也选不到) */
  const hasBiz = 'biz' in inp || 'sec' in inp;
  const biz = inp.biz == null || inp.biz === '' ? null : String(inp.biz);
  const sec = inp.sec == null || inp.sec === '' ? null : String(inp.sec);
  const bsErr = hasBiz ? bizSecError(biz, sec) : null;
  if (bsErr) throw new Error(bsErr);
  return {
    hasBiz, biz, sec,
    title,
    titleEn: String(inp.titleEn ?? '').trim().slice(0, 200),
    category: (CATS.has(String(inp.category) as KbCategory) ? String(inp.category) : 'other') as KbCategory,
    tags: (Array.isArray(inp.tags) ? inp.tags : []).slice(0, 20).map((t) => String(t).trim().slice(0, 40)).filter(Boolean),
    body,
    anchors: {
      svc: (Array.isArray(a.svc) ? a.svc : []).map(String).filter((s) => !!SVC[s]).slice(0, 20),
      stage: (Array.isArray(a.stage) ? a.stage : []).map(String).filter((s) => stageKeys.has(s)).slice(0, 20),
    },
    /* REQ-072:「重点注意」的项目例子。没带 example 这个键 = 不改;带了空的 = 去掉 */
    hasExample: 'example' in a,
    example: cleanExample(a.example),
    summary: String(inp.summary ?? '').trim().slice(0, 200),
  };
}

/* tpl 只由服务端给(邮件模板「放进知识库」时),浏览器传来的不认 */
export function createDoc(inp: DocInput, by: string, tpl?: string, at?: number): KbDoc {
  const c = clean(inp);
  if (!c.title) throw new Error('文档标题不能为空');
  const now = at ?? Date.now();
  const row: KbRow = {
    id: 'kb' + now.toString(36) + Math.random().toString(36).slice(2, 7),
    title: c.title, title_en: c.titleEn, category: c.category,
    tags: JSON.stringify(c.tags), body: c.body,
    anchors: JSON.stringify({ ...c.anchors, ...(c.example ? { example: c.example } : {}), ...(tpl ? { tpl } : {}) }), attachments: '[]',
    version: 1, updated_at: now, updated_by: by, created_at: now, created_by: by,
    biz: c.biz, sec: c.sec,
  };
  insertKbDoc(row);
  /* 第 1 版也进历史 —— 否则回退时看不到最初长什么样 */
  insertKbVersion({ doc_id: row.id, version: 1, title: c.title, body: c.body, summary: c.summary || '创建', at: now, by });
  return rowToDoc(row);
}

/* 保存 = 版本 +1,并把这一版压进历史。
   正文和标题都没变就不产生新版本 —— 只改了分类 / 标签不该刷出一条「修订」。 */
export function saveDoc(id: string, inp: DocInput, by: string): KbDoc {
  const cur = getKbDoc(id);
  if (!cur) throw new Error('文档不存在');
  const c = clean(inp);
  if (!c.title) throw new Error('文档标题不能为空');
  const changed = c.body !== cur.body || c.title !== cur.title;
  const now = Date.now();
  const version = changed ? cur.version + 1 : cur.version;
  const row: KbRow = {
    ...cur,
    title: c.title, title_en: c.titleEn, category: c.category,
    tags: JSON.stringify(c.tags), body: c.body, anchors: JSON.stringify(keepAnchors(cur.anchors, c)),
    version, updated_at: now, updated_by: by,
    ...(c.hasBiz ? { biz: c.biz, sec: c.sec } : {}),
  };
  updateKbDoc(row);
  if (changed) insertKbVersion({ doc_id: id, version, title: c.title, body: c.body, summary: c.summary, at: now, by });
  return rowToDoc(row);
}

/* 回退:不是把历史抹掉重来,而是把老内容作为**新的一版**存进去 ——
   回退这件事本身也留在历史里,谁什么时候退回哪一版一目了然。 */
export function revertDoc(id: string, toVersion: number, by: string): KbDoc {
  const cur = getKbDoc(id);
  if (!cur) throw new Error('文档不存在');
  const v = listKbVersions(id).find((x) => x.version === toVersion);
  if (!v) throw new Error('找不到这个版本');
  const now = Date.now();
  const version = cur.version + 1;
  const row: KbRow = { ...cur, title: v.title, body: v.body, version, updated_at: now, updated_by: by };
  updateKbDoc(row);
  insertKbVersion({ doc_id: id, version, title: v.title, body: v.body, summary: `回退到第 ${toVersion} 版`, at: now, by });
  return rowToDoc(row);
}

export function attachFile(docId: string, name: string, mime: string, buf: Buffer, by: string): KbDoc {
  const cur = getKbDoc(docId);
  if (!cur) throw new Error('文档不存在');
  if (buf.length > MAX_FILE) throw new Error('附件超过 8MB');
  const list = jparse<KbAttachment[]>(cur.attachments, []);
  if (list.length >= 30) throw new Error('一篇文档最多 30 个附件');
  const id = 'kf' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  insertKbFile(docId, id, name, mime, buf.toString('base64'), by);   // REQ-061:记上传人
  list.push({ id, name, mime, size: buf.length, uploadedBy: by });
  const row: KbRow = { ...cur, attachments: JSON.stringify(list), updated_at: Date.now(), updated_by: by };
  updateKbDoc(row);
  /* REQ-061:Word / Excel / PPT 上传后排队转 PDF(一次只转一个);服务器没装 LibreOffice 就不排 */
  if (previewKind(name) === 'office') queuePreview(id);
  return rowToDoc(row);
}

export function removeFile(docId: string, fileId: string, by: string): KbDoc {
  const cur = getKbDoc(docId);
  if (!cur) throw new Error('文档不存在');
  const list = jparse<KbAttachment[]>(cur.attachments, []).filter((f) => f.id !== fileId);
  deleteKbFile(fileId);
  const row: KbRow = { ...cur, attachments: JSON.stringify(list), updated_at: Date.now(), updated_by: by };
  updateKbDoc(row);
  return rowToDoc(row);
}
