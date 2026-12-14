import Link from 'next/link';
import type { Submission } from '@/lib/db';
import { fmtMemory, fmtScore, fmtTime, isPending } from '@/lib/format';
import { LANGS } from '@/lib/judge/languages';
import { parseTests } from '@/lib/score/results';
import { Verdict } from './Verdict';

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
