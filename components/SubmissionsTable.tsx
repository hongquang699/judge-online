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
    <div className="scroll"><table>
      <thead>
        <tr><th>#</th><th>Người nộp</th><th>Bài</th><th className="opt">Ngôn ngữ</th><th>Kết quả</th><th className="n opt">Câu đúng</th><th className="n">Điểm</th><th className="n opt">Thời gian</th><th className="n opt">Bộ nhớ</th><th>Lúc nộp</th></tr>
      </thead>
      <tbody>
        {rows.map(s => (
          <tr key={s.id}>
            <td><Link href={`/submission/${s.id}`}>{s.id}</Link></td>
            <td className="name">{s.name || s.username}</td>
            <td className="name"><Link href={`/problem/${s.problem}`}>{titles[s.problem] ?? s.problem}</Link></td>
            <td className="opt">{LANGS[s.lang]?.name ?? s.lang}</td>
            <td className="nowrap"><Verdict v={s.verdict} /></td>
            <td className="n opt">{passed(s)}</td>
            <td className="n">{isPending(s.verdict) ? '—' : fmtScore(s.score)}</td>
            <td className="n opt">{s.time_ms} ms</td>
            <td className="n opt">{fmtMemory(s.memory_kb)}</td>
            <td className="nowrap">{fmtTime(s.created)}</td>
          </tr>
        ))}
      </tbody>
    </table></div>
  );
}
