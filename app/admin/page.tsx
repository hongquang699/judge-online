import type { Metadata } from 'next';
import Link from 'next/link';
import { ConfirmButton } from '@/components/ConfirmButton';
import { LiveRefresh } from '@/components/LiveRefresh';
import { resetContestAction } from '../actions/submission';
import { adminGate } from '@/components/adminGate';
import { OkNote } from '@/components/OkNote';
import { SubmissionsTable } from '@/components/SubmissionsTable';
import { ROW } from '@/lib/submissions';
import { db, type Submission } from '@/lib/db';
import { fmtScore } from '@/lib/format';
import { leaderboard } from '@/lib/leaderboard';
import { machines } from '@/lib/judge';
import { listProblems } from '@/lib/problems/load';

export const metadata: Metadata = { title: 'Máy chủ' };

export default async function HostPage({ searchParams }: PageProps<'/admin'>) {
  const denied = await adminGate();
  if (denied) return denied;
  const list = (where: string, order: string) => db.prepare(
    `SELECT ${ROW} FROM submissions s JOIN users u ON u.id = s.user_id WHERE ${where} ORDER BY ${order} LIMIT 50`).all() as Submission[];
  const pending = list("s.verdict IN ('Đang chờ', 'Đang chấm')", "s.verdict = 'Đang chờ', s.id"); // đang chấm trước, rồi theo thứ tự nộp
  const done = list("s.verdict NOT IN ('Đang chờ', 'Đang chấm')", 's.id DESC');
  const count = (v: string) => (db.prepare('SELECT COUNT(*) AS n FROM submissions WHERE verdict = ?').get(v) as { n: number }).n;
  const { n: judged } = db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE verdict NOT IN ('Đang chờ', 'Đang chấm')").get() as { n: number };
  const titles = Object.fromEntries(listProblems().map(p => [p.id, p.title]));
  const { rows } = leaderboard();
  const all = await machines(), main = all.find(m => !m.helper);
  const { ok } = await searchParams;
  return (
    <>
      <LiveRefresh />
      <div className="head">
        <h1>Máy chủ</h1>
        {process.env.LAN_URL ? <p className="lan">Máy con mở: <strong>{process.env.LAN_URL}</strong></p> : null}
      </div>
      <OkNote ok={ok} />
      <dl className="stats">
        <div><dt>Đã chấm</dt><dd>{judged}</dd></div>
        <div><dt>Đang chấm</dt><dd>{count('Đang chấm')}</dd></div>
        <div><dt>Đang chờ</dt><dd>{count('Đang chờ')}</dd></div>
        <div><dt>Thí sinh</dt><dd>{rows.length}</dd></div>
      </dl>
      <h2>Máy chấm</h2>
      {all.length ? (
        <div className="scroll"><table>
          <thead><tr><th>Máy</th><th className="n">Đang chấm</th><th className="n">Suất chạy</th><th className="n">Tốc độ</th><th>Trạng thái</th></tr></thead>
          <tbody>
            {all.map(m => {
              const pace = main ? Math.round(m.speed / main.speed * 100) : 100;
              return (
                <tr key={m.name}>
                  <td>{m.name}{m.helper ? '' : ' (máy chủ)'}</td><td className="n">{m.busy}/{m.workers} bài</td><td className="n">{m.slots}</td><td className="n">{pace}%</td>
                  <td>{!m.current ? <span className="error">Khác phiên bản, cần chép lại thư mục may-cham-phu</span>
                    : pace < 85 ? <span className="error">Chậm hơn máy chủ, thí sinh dễ bị quá giờ hơn</span> : <span className="v ok">Sẵn sàng</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      ) : <p className="note bad">Không thấy máy chấm nào, bài nộp sẽ nằm chờ.</p>}
      <h2>Đang chấm và đang chờ</h2>
      {pending.length ? <SubmissionsTable rows={pending} titles={titles} /> : <p className="muted">Không có bài nào đang chờ.</p>}
      <div className="head" style={{ margin: '32px 0 12px' }}>
        <h2 style={{ margin: 0 }}>Điểm</h2>
        <div className="row"><Link href="/leaderboard">Xem điểm từng bài</Link><a className="button second" href="/admin/diem">Tải bảng điểm (Excel)</a></div>
      </div>
      {rows.length ? (
        <div className="scroll"><table>
          <thead><tr><th className="n">Hạng</th><th>Họ tên</th><th>Tên đăng nhập</th><th className="n">Tổng điểm</th><th className="n">Lần nộp</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.username}><td className="n">{i + 1}</td><td>{r.name}</td><td>{r.username}</td><td className="n"><strong>{fmtScore(r.total)}</strong></td><td className="n">{r.attempts}</td></tr>
            ))}
          </tbody>
        </table></div>
      ) : <p className="muted">Chưa có thí sinh.</p>}
      <h2>Đã chấm gần đây</h2>
      <SubmissionsTable rows={done} titles={titles} />
      <h2>Reset kỳ thi</h2>
      <form action={resetContestAction} className="card form">
        <p className="muted">Xóa toàn bộ bài nộp: điểm và bảng xếp hạng về 0. Đề, tài liệu và tài khoản thí sinh giữ nguyên. Nên tải bảng điểm (Excel) trước.</p>
        <ConfirmButton className="danger" message="Xóa TOÀN BỘ bài nộp và điểm? Không khôi phục được.">Xóa toàn bộ bài nộp và điểm</ConfirmButton>
      </form>
    </>
  );
}
