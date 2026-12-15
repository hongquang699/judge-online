import { isPending } from '@/lib/format';

/** Dấu trước mã đề: xanh ✓ đúng, vàng TLE quá thời gian, đỏ ✗ các lỗi khác; chưa nộp thì để trống. */
export function StatusMark({ v }: { v?: string }) {
  if (!v) return <span className="mark" />;
  const [cls, text] = v === 'Quá thời gian' ? ['tle', 'TLE'] : v === 'Đúng' ? ['ok', '✓'] : isPending(v) ? ['wait', '…'] : ['bad', '✗'];
  return <span className={`mark ${cls}`} role="img" aria-label={v} title={v}>{text}</span>;
}
