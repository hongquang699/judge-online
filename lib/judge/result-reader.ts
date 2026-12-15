// Đọc kết quả chấm từ Redis và ghi vào DB.
// Mục chỉ được xác nhận (XACK) sau khi ghi DB, nên tắt web hay Redis giữa chừng không mất kết quả.
import type { createClient } from 'redis';
import { applyResult, parseResult } from './results.ts';

const RESULTS = 'judge:results:v2', GROUP = 'web', CONSUMER = 'web';

type Client = ReturnType<typeof createClient>;
type Entries = { messages: { id: string; message: { data?: string } | null }[] }[] | null;

/** Đọc liên tục; resend: gọi khi có bài cần gửi chấm lại. stop() dừng, trả về promise xong khi vòng đọc kết thúc. */
export function readResults(sub: Client, resend: () => void): { stop: () => Promise<void> } {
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
        if (again) resend();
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
  return { stop: () => { closed = true; return reading; } };
}
