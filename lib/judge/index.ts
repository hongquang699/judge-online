// Chọn chế độ chấm: có REDIS_URL thì qua worker, không thì chấm local.
// Trạng thái để trên globalThis vì instrumentation.ts và các trang có thể nạp module này thành nhiều bản trong cùng tiến trình.
import { REDIS_URL } from '../config.ts';
import type { Submission } from '../db.ts';
import type { Machine } from './remote.ts';

type State = { dispatch?: (s: Submission) => void; machines?: () => Promise<Machine[]>; starting?: Promise<void> };
const g = globalThis as unknown as { __judge?: State };
const state: State = (g.__judge ??= {});

export function ensureJudge(): Promise<void> {
  state.starting ??= (async () => {
    if (REDIS_URL) {
      const { connect } = await import('./remote.ts');
      ({ dispatch: state.dispatch, machines: state.machines } = await connect(REDIS_URL));
    } else {
      const { pump } = await import('./local.ts');
      state.dispatch = () => void pump();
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

/** Các máy chấm đang nối; rỗng khi chấm local hoặc Redis lỗi. */
export async function machines(): Promise<Machine[]> {
  return state.machines?.().catch(() => []) ?? [];
}
