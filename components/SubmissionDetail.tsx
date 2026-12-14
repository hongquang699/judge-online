import type { Submission, User } from '@/lib/db';
import { fmtMemory, fmtScore, isPending } from '@/lib/format';
import type { Problem } from '@/lib/problems/types';
import { groupResults } from '@/lib/score/groups';
import { parseTests } from '@/lib/score/results';
import { Verdict } from './Verdict';

/** Điểm, kết quả từng câu, chi tiết và code của một bài nộp. */
export function SubmissionDetail({ s, user, problem }: { s: Submission; user: User; problem?: Problem | null }) {
  const tests = parseTests(s.tests);
  const passed = tests?.filter(t => t.verdict === 'Đúng').length ?? 0;
  // Bài chấm trên bộ test cũ: nhóm hiện tại không khớp, chờ chấm lại.
  const judged = new Set(tests?.map(t => t.name));
  const groups = problem && tests && problem.subtasks?.every(g => g.tests.every(t => judged.has(t))) ? groupResults(problem, tests) : [];
  const own = user.id === s.user_id || !!user.is_admin; // lỗi biên dịch có thể chứa đoạn code nên chỉ người nộp và quản trị xem
  // stderr của bài chạy trên test ẩn có thể chứa input: thí sinh chỉ thấy số test và mã thoát.
  const detail = user.is_admin || s.verdict === 'Lỗi biên dịch' ? s.detail : s.detail.split('\n').slice(0, 3).join('\n');
  return (
    <>
      {isPending(s.verdict) ? null : (
        <p className="result">
          <Verdict v={s.verdict} /> · {tests ? <>Đúng <strong>{passed}</strong>, sai <strong>{tests.length - passed}</strong> trên {tests.length} câu · </> : null}
          Điểm <strong>{fmtScore(s.score)}</strong>{problem ? ` / ${fmtScore(problem.points)}` : null}
        </p>
      )}
      {groups.length ? (
        <>
          <h2>Từng nhóm</h2>
          <div className="scroll"><table>
            <thead><tr><th>Nhóm</th><th className="n">Câu đúng</th><th className="n">Điểm</th></tr></thead>
            <tbody>
              {groups.map((g, i) => (
                <tr key={i}><td>{i + 1}</td><td className="n">{g.passed}/{g.total}</td><td className="n"><span className={`v ${g.got ? 'ok' : 'bad'}`}>{fmtScore(g.got)}</span> / {fmtScore(g.points)}</td></tr>
              ))}
            </tbody>
          </table></div>
        </>
      ) : null}
      {tests ? (
        <>
          <h2>Từng câu</h2>
          <div className="scroll"><table>
            <thead><tr><th>Câu</th><th>Kết quả</th><th className="n">Thời gian</th><th className="n">Bộ nhớ</th></tr></thead>
            <tbody>
              {tests.map((t, i) => (
                <tr key={t.name}><td>{i + 1}</td><td><Verdict v={t.verdict} /></td><td className="n">{t.timeMs} ms</td><td className="n">{fmtMemory(t.memoryKb)}</td></tr>
              ))}
            </tbody>
          </table></div>
        </>
      ) : null}
      {own ? (
        <>
          {detail ? <><h2>Chi tiết</h2><pre tabIndex={0}>{detail}</pre></> : null}
          {user.is_admin && s.machine ? <p className="muted">Máy chấm: {s.machine}</p> : null}
          <h2>Code</h2><pre tabIndex={0}>{s.code}</pre>
        </>
      ) : <p className="muted">Chỉ người nộp mới xem được chi tiết và code.</p>}
    </>
  );
}
