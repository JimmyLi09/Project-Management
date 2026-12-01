/* ===== REQ-065:修改记录里各方意见的附件(原件、标注图)=====
   新表 rev_files:一行一个文件(base64,和知识库附件一样的存法),挂在 项目 / 服务包 / 哪一轮 / 哪个来源 上。
   项目 JSON 里只存文件的 id、名字、大小、上传人(RevFile)。只加表,不动任何旧表。 */
import type Database from 'better-sqlite3';
import { getDb } from './db';

export const MAX_REV_FILE = 8 * 1024 * 1024;   // 单个附件 8MB(和知识库一样)
export interface RevFileRow { id: string; project_id: string; pkg_id: string; rev_id: string; src: string; name: string; mime: string; size: number; data: string; by: string; at: number }

/* 建表在 db.ts 的 setup065(这里引 db,db 不能反过来引这里) */
export const insertRevFile = (r: RevFileRow, d: Database.Database = getDb()) =>
  d.prepare('INSERT INTO rev_files (id, project_id, pkg_id, rev_id, src, name, mime, size, data, by, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(r.id, r.project_id, r.pkg_id, r.rev_id, r.src, r.name, r.mime, r.size, r.data, r.by, r.at);
export const getRevFile = (id: string, d: Database.Database = getDb()) =>
  d.prepare('SELECT * FROM rev_files WHERE id = ?').get(id) as RevFileRow | undefined;
export const deleteRevFile = (id: string, d: Database.Database = getDb()) => d.prepare('DELETE FROM rev_files WHERE id = ?').run(id);
