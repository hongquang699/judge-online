// Chấm qua worker bằng Redis Streams: gửi job vào judge:jobs, đọc kết quả từ judge:results:v2 (định dạng xem worker/src/main.rs).
// Mục chỉ được xác nhận (XACK) sau khi ghi DB, nên tắt web hay Redis giữa chừng không mất kết quả.
import { createClient } from 'redis';
import { db, type Submission } from '../db.ts';
import { loadProblem } from '../problems.ts';
import { BundleTooBig, bundle, bundleData } from './bundle.ts';
import { parseGenResult, type GenJob, type GenResult } from '../testgen/setup.ts';
import { applyResult, parseResult } from './results.ts';

const JOBS = 'judge:jobs', RESULTS = 'judge:results:v2', GROUP = 'web', CONSUMER = 'web';
const PENDING_SQL = "SELECT * FROM submissions WHERE verdict IN ('Đang chờ', 'Đang chấm') ORDER BY id";

const RESEND_MS = 30_000;
const BUNDLE_TTL = 24 * 3600; // giây; gia hạn mỗi lần gửi bài

export type Machine = { name: string; helper: boolean; workers: number; slots: number; busy: number; speed: number; version: string; current: boolean };

const parseKey = (data: string | undefined): unknown => {
  try {
    const job = JSON.parse(data ?? '') as { id?: unknown; run?: unknown } | null;
    return `${job?.id}:${job?.run ?? 0}`;
  } catch {
    return undefined;
  }
};

type Entries = { messages: { id: string; message: { data?: string } | null }[] }[] | null;

/** Kết nối Redis, bắt đầu đọc kết quả. */
export async function connect(url: string): Promise<{
  dispatch: (s: Submission) => void; machines: () => Promise<Machine[]>; close: () => Promise<void>;
  gen: (job: GenJob) => Promise<void>; genResult: (token: string) => Promise<GenResult | 'pending' | null>;
}> {
  const pub = createClient({ url });
  const sub = pub.duplicate(); // XREADGROUP chặn kết nối nên cần kết nối riêng
  for (const c of [pub, sub]) c.on('error', (e: Error) => console.error('redis:', e.message));

  // Gói đề phải có trong Redis trước khi worker thấy job.
  // Nhiều bài của cùng đề gửi một lúc (chấm lại) dùng chung một lần đóng gói.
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

  let closed = false;
  const read = async () => {
    let cursor = '0'; // '0': mục đã nhận nhưng chưa xác nhận; '>': mục mới
    let ready = false;
    while (!closed) {
      try {
        if (!ready) {
          await sub.xGroupCreate(RESULTS, GROUP, '0', { MKSTREAM: true }).catch((e: Error) => {
            if (!e.message.startsWith('BUSYGROUP')) throw e;
          });
          // Mục chưa xác nhận mà đã bị xóa khỏi stream làm thư viện lỗi khi đọc '0'; XAUTOCLAIM của Redis 7 tự bỏ chúng.
          await sub.sendCommand(['XAUTOCLAIM', RESULTS, GROUP, CONSUMER, '0', '0-0', 'COUNT', '100', 'JUSTID']);
          ready = true;
        }
        const r = (await sub.xReadGroup(GROUP, CONSUMER, { key: RESULTS, id: cursor }, { COUNT: 50, BLOCK: 5000 })) as Entries;
        const messages = r?.[0]?.messages ?? [];
        if (cursor === '0' && !messages.length) cursor = '>';
        let again = false;
        for (const m of messages) {
          const res = parseResult(m.message?.data);
          if (res) again = applyResult(res) || again;
          else console.error('kết quả hỏng, bỏ qua:', m.id);
          await sub.xAck(RESULTS, GROUP, m.id);
          await sub.xDel(RESULTS, m.id);
        }
        if (again) void resend();
      } catch (e) {
        if (closed) return;
        console.error('lỗi đọc kết quả:', (e as Error).message);
        cursor = '0';
        ready = false;
        await new Promise(ok => setTimeout(ok, 1000));
      }
    }
  };
  const reading = read();

  console.log('Chấm qua worker:', url.replace(/:[^:@/]*@/, ':***@')); // không in mật khẩu Redis ra log
  const machines = async (): Promise<Machine[]> => {
    if (!pub.isReady) return []; // Redis mất: lệnh sẽ nằm chờ và treo trang
    const version = await pub.get('judge:version'), keys: string[] = [];
    for await (const batch of pub.scanIterator({ MATCH: 'judge:worker:*', COUNT: 100 })) keys.push(...batch);
    const list = keys.length ? await pub.mGet(keys) : [];
    return list.flatMap(raw => {
      try {
        const m = JSON.parse(raw ?? '') as Machine;
        return typeof m?.name === 'string' ? [{ ...m, current: m.version === version }] : [];
      } catch {
        return [];
      }
    }).sort((a, b) => Number(a.helper) - Number(b.helper) || a.name.localeCompare(b.name));
  };

  // Khóa rỗng: đang chờ worker; worker ghi đè bằng kết quả (worker/src/gen.rs).
  const gen = async (job: GenJob) => {
    await pub.set(`judge:gen:${job.token}`, '', { expiration: { type: 'EX', value: 3600 } });
    await pub.xAdd(JOBS, '*', { data: JSON.stringify({ kind: 'gen', ...job }) });
  };
  const genResult = async (token: string) => {
    const raw = await pub.get(`judge:gen:${token}`);
    return raw === null ? null : raw === '' ? 'pending' as const : parseGenResult(raw);
  };

  return {
    dispatch,
    machines,
    gen,
    genResult,
    close: async () => {
      closed = true;
      clearInterval(timer);
      pub.destroy();
      sub.destroy();
      await reading;
    },
  };
}
