// Gửi gói đề lên Redis cho worker.
import type { createClient } from 'redis';
import { bundleData } from './bundle.ts';

type Client = ReturnType<typeof createClient>;

const BUNDLE_TTL = 24 * 3600; // giây; gia hạn mỗi lần gửi bài

/** Gói đề phải có trong Redis trước khi worker thấy job. Nhiều bài của cùng đề gửi một lúc (chấm lại) dùng chung một lần đóng gói. */
export function bundleUploader(pub: Client) {
  const uploads = new Map<string, Promise<void>>();
  const ensureBundle = (problem: string, rev: string, data?: Buffer) => {
    const key = `judge:problem:${problem}:${rev}`;
    const p = uploads.get(key) ?? upload(key, problem, rev, data).finally(() => uploads.delete(key));
    uploads.set(key, p);
    return p;
  };
  const upload = async (key: string, problem: string, rev: string, data?: Buffer) => {
    if (await pub.expire(key, BUNDLE_TTL)) return;
    const body = data ?? bundleData(problem, rev);
    if (!body) throw new Error('đề vừa đổi, sẽ gửi lại');
    await pub.set(key, body, { expiration: { type: 'EX', value: BUNDLE_TTL } });
  };
  return ensureBundle;
}
