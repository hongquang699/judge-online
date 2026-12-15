// Chọn chế độ chấm: có REDIS_URL thì qua worker, không thì chấm local.
// Trạng thái để trên globalThis vì instrumentation.ts và các trang có thể nạp module này thành nhiều bản trong cùng tiến trình.
import { REDIS_URL } from '../config.ts';
import type { Submission } from '../db.ts';
import type { GenJob, GenResult } from '../testgen/setup.ts';
import type { Machine } from './machines.ts';

type GenState = GenResult | 'pending' | null; // null: không có (hết hạn sau 1 giờ hoặc máy chủ đã khởi động lại)
type State = {
  dispatch?: (s: Submission) => void; machines?: () => Promise<Machine[]>; starting?: Promise<void>;
  gen?: (job: GenJob) => Promise<void>; genResult?: (token: string) => Promise<GenState>;
};
const g = globalThis as unknown as { __judge?: State };
const state: State = (g.__judge ??= {});

export function ensureJudge(): Promise<void> {
  state.starting ??= (async () => {
    if (REDIS_URL) {
      const { connect } = await import('./remote.ts');
      ({ dispatch: state.dispatch, machines: state.machines, gen: state.gen, genResult: state.genResult } = await connect(REDIS_URL));
    } else {
      const { pump } = await import('./local-queue.ts');
      const { generate } = await import('../testgen/local.ts');
      state.dispatch = () => void pump();
      const results = new Map<string, GenResult | 'pending'>(); // chỉ chế độ dev: vài lần sinh test, không cần dọn
      state.gen = async job => {
        results.set(job.token, 'pending');
        void generate(job).catch((e: Error) => ({ error: e.message })).then(r => results.set(job.token, r));
      };
      state.genResult = async token => results.get(token) ?? null;
      void pump(); // chấm nốt bài còn dở nếu server bị tắt giữa chừng
    }
  })().catch(e => {
    state.starting = undefined; // cho phép thử kết nối lại ở lần sau
    throw e;
  });
  return state.starting;
}

export async function dispatch(s: Submission): Promise<void> {
  await ensureJudge();
  state.dispatch!(s);
}

/** Gửi việc sinh test (xem gen.ts); kết quả đọc bằng genResult(job.token). */
export async function startGen(job: GenJob): Promise<void> {
  await ensureJudge();
  await state.gen!(job);
}

export async function genResult(token: string): Promise<GenState> {
  await ensureJudge();
  return state.genResult!(token);
}

/** Các máy chấm đang nối; rỗng khi chấm local hoặc Redis lỗi. */
export async function machines(): Promise<Machine[]> {
  return state.machines?.().catch(() => []) ?? [];
}
