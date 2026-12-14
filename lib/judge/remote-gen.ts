// Sinh test qua worker.
import type { createClient } from 'redis';
import { parseGenResult, type GenJob, type GenResult } from '../testgen/setup.ts';
import { JOBS } from './keys.ts';

type Client = ReturnType<typeof createClient>;

// Khóa rỗng: đang chờ worker; worker ghi đè bằng kết quả (worker/src/gen.rs).
export async function sendGen(pub: Client, job: GenJob): Promise<void> {
  await pub.set(`judge:gen:${job.token}`, '', { expiration: { type: 'EX', value: 3600 } });
  await pub.xAdd(JOBS, '*', { data: JSON.stringify({ kind: 'gen', ...job }) });
}

export async function readGenResult(pub: Client, token: string): Promise<GenResult | 'pending' | null> {
  const raw = await pub.get(`judge:gen:${token}`);
  return raw === null ? null : raw === '' ? 'pending' : parseGenResult(raw);
}
