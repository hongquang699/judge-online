// Thành phần dùng chung (Server Components).
import Link from 'next/link';
import { LiveRefresh } from './LiveRefresh';
import type { Submission } from '@/lib/db';
import { fmtMemory, fmtScore, fmtTime, isPending, verdictClass } from '@/lib/format';
import { LANGS } from '@/lib/judge/languages';
import { parseTests } from '@/lib/score';

export function ErrorNote({ error }: { error?: string | string[] }) {
  const msg = Array.isArray(error) ? error[0] : error;
  return msg ? <p className="error" role="alert">{msg}</p> : null;
}

/** Cập nhật mỗi 2 giây khi còn bài đang chờ chấm. */
export function AutoRefresh({ when }: { when: boolean }) {
  return when ? <LiveRefresh seconds={2} /> : null;
}

export function Verdict({ v }: { v: string }) {
  return <span className={`v ${verdictClass(v)}`}>{v}</span>;
}

/** Dấu trước mã đề: xanh ✓ đúng, vàng TLE quá thời gian, đỏ ✗ các lỗi khác; chưa nộp thì để trống. */
export function StatusMark({ v }: { v?: string }) {
  if (!v) return <span className="mark" />;
  const [cls, text] = v === 'Quá thời gian' ? ['tle', 'TLE'] : v === 'Đúng' ? ['ok', '✓'] : isPending(v) ? ['wait', '…'] : ['bad', '✗'];
  return <span className={`mark ${cls}`} role="img" aria-label={v} title={v}>{text}</span>;
}

const passed = (s: Submission) => {
  const tests = parseTests(s.tests);
  return tests ? `${tests.filter(t => t.verdict === 'Đúng').length}/${tests.length}` : '—';
};

export function SubmissionsTable({ rows, titles }: { rows: Submission[]; titles: Record<string, string> }) {
  if (!rows.length) return <p className="muted">Chưa có bài nộp nào.</p>;
  return (
    <table>
      <thead>
        <tr><th>#</th><th>Người nộp</th><th>Bài</th><th>Ngôn ngữ</th><th>Kết quả</th><th>Câu đúng</th><th>Điểm</th><th>Thời gian</th><th>Bộ nhớ</th><th>Lúc nộp</th></tr>
      </thead>
      <tbody>
        {rows.map(s => (
          <tr key={s.id}>
            <td><Link href={`/submission/${s.id}`}>{s.id}</Link></td>
            <td>{s.name || s.username}</td>
            <td><Link href={`/problem/${s.problem}`}>{titles[s.problem] ?? s.problem}</Link></td>
            <td>{LANGS[s.lang]?.name ?? s.lang}</td>
            <td><Verdict v={s.verdict} /></td>
            <td>{passed(s)}</td>
            <td>{isPending(s.verdict) ? '—' : fmtScore(s.score)}</td>
            <td>{s.time_ms} ms</td>
            <td>{fmtMemory(s.memory_kb)}</td>
            <td>{fmtTime(s.created)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
