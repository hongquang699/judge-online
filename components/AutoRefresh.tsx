import { LiveRefresh } from './LiveRefresh';

/** Cập nhật mỗi 2 giây khi còn bài đang chờ chấm. */
export function AutoRefresh({ when }: { when: boolean }) {
  return when ? <LiveRefresh seconds={2} /> : null;
}
