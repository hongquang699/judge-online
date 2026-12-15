// Chấm qua worker bằng Redis Streams: gửi job vào judge:jobs, đọc kết quả từ judge:results:v2 (định dạng xem worker/src/main.rs).
import { createClient } from 'redis';
import { db, type Submission } from '../db.ts';
import { loadProblem } from '../problems/load.ts';
import type { GenJob, GenResult } from '../testgen/setup.ts';
import { BundleTooBig, bundle } from './bundle.ts';
import { bundleUploader } from './bundle-upload.ts';
import { JOBS } from './keys.ts';
import { readMachines, type Machine } from './machines.ts';
import { readGenResult, sendGen } from './remote-gen.ts';
import { readResults } from './result-reader.ts';
import { applyResult } from './results.ts';

const PENDING_SQL = "SELECT * FROM submissions WHERE verdict IN ('Đang chờ', 'Đang chấm') ORDER BY id";
const RESEND_MS = 30_000;

const parseKey = (data: string | undefined): unknown => {
  try {
    const job = JSON.parse(data ?? '') as { id?: unknown; run?: unknown } | null;
    return `${job?.id}:${job?.run ?? 0}`;
  } catch {
    return undefined;
  }
};

/** Kết nối Redis, bắt đầu đọc kết quả. */
export async function connect(url: string): Promise<{
  dispatch: (s: Submission) => void; machines: () => Promise<Machine[]>; close: () => Promise<void>;
  gen: (job: GenJob) => Promise<void>; genResult: (token: string) => Promise<GenResult | 'pending' | null>;
}> {
  const pub = createClient({ url });
  const sub = pub.duplicate(); // XREADGROUP chặn kết nối nên cần kết nối riêng
  for (const c of [pub, sub]) c.on('error', (e: Error) => console.error('redis:', e.message));

  const ensureBundle = bundleUploader(pub);
  const sending = new Set<string>(); // bài đang chờ gói đề, chưa vào hàng đợi

  const dispatch = (s: Submission) => {
    const pr = loadProblem(s.problem), key = `${s.id}:${s.run}`;
    let b;
    try {
      b = bundle(s.problem);
    } catch (e) {
      if (!(e instanceof BundleTooBig)) throw e;
      applyResult({ id: s.id, run: s.run, verdict: 'Lỗi hệ thống', detail: e.message });
      return;
    }
    const { rev, data } = b;
    const job = { id: s.id, problem: s.problem, lang: s.lang, code: s.code, timeLimit: pr?.timeLimit ?? 1000, memoryLimit: pr?.memoryLimit ?? 256, run: s.run, rev };
    sending.add(key);
    ensureBundle(s.problem, rev, data)
      .then(() => pub.xAdd(JOBS, '*', { data: JSON.stringify(job) }))
      .catch((e: Error) => console.error('không đẩy được job', s.id, e.message))
      .finally(() => sending.delete(key));
  };

  // Gửi lại bài còn dở mà hàng đợi không có: lúc khởi động, khi Redis kết nối lại và định kỳ (XADD bị từ chối, hàng đợi bị xóa).
  // shortcut: đọc cả hàng đợi mỗi lần quét; khi có hàng nghìn bài chờ thì chuyển sang lưu id job trong DB.
  const resend = async () => {
    try {
      const rows = db.prepare(PENDING_SQL).all() as Submission[];
      if (!rows.length) return;
      const queued = new Set((await pub.xRange(JOBS, '-', '+')).map(e => parseKey(e.message.data)));
      for (const s of rows) {
        if (queued.has(`${s.id}:${s.run}`) || sending.has(`${s.id}:${s.run}`)) continue;
        try {
          dispatch(s);
        } catch (e) {
          console.error('không gửi được bài', s.id, (e as Error).message); // đề hỏng: không chặn bài khác
        }
      }
    } catch (e) {
      console.error('gửi lại bài chờ:', (e as Error).message);
    }
  };
  pub.on('ready', () => void resend());
  await Promise.all([pub.connect(), sub.connect()]);
  const timer = setInterval(() => void resend(), RESEND_MS);
  timer.unref();

  const reader = readResults(sub, () => void resend());

  console.log('Chấm qua worker:', url.replace(/:[^:@/]*@/, ':***@')); // không in mật khẩu Redis ra log

  return {
    dispatch,
    machines: () => readMachines(pub),
    gen: job => sendGen(pub, job),
    genResult: token => readGenResult(pub, token),
    close: async () => {
      const stopped = reader.stop();
      clearInterval(timer);
      pub.destroy();
      sub.destroy();
      await stopped;
    },
  };
}
