export const PENDING = ['Đang chờ', 'Đang chấm'];
export const isPending = (verdict: string) => PENDING.includes(verdict);
export const verdictClass = (v: string) => (v === 'Đúng' ? 'ok' : isPending(v) ? 'wait' : 'bad');
export const fmtTime = (t: number) => new Date(t).toLocaleString('vi-VN', { timeZone: process.env.TZ || 'Asia/Ho_Chi_Minh' });
export const fmtScore = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
export const fmtMemory = (kb: number) => (kb ? `${Math.round(kb / 1024)} MB` : '—');
