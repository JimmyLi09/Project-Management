/* 新人培训接口的错误:带 HTTP 状态码(403 没权限 / 409 还没解锁 / 400 其他) */
export class TrainError extends Error { constructor(msg: string, public status = 400) { super(msg); } }
export const deny = (zh: string, en: string) => new TrainError(`${zh} / ${en}`, 403);
export const bad = (zh: string, en: string) => new TrainError(`${zh} / ${en}`, 400);
export const locked = (zh: string, en: string) => new TrainError(`${zh} / ${en}`, 409);
