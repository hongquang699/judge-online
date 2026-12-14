import type { Metadata } from 'next';
import { ConfirmButton } from '@/components/ConfirmButton';
import { ResetPassword } from '@/components/ResetPassword';
import { RosterForm } from '@/components/RosterForm';
import { adminGate } from '@/components/adminGate';
import { registrationOpen } from '@/lib/auth/register';
import { db } from '@/lib/db';
import { fmtScore } from '@/lib/format';
import { leaderboard } from '@/lib/leaderboard';
import { deleteUserAction, setRegistrationAction } from '../../actions/contestant';

export const metadata: Metadata = { title: 'Thí sinh' };

export default async function UsersPage() {
  const denied = await adminGate();
  if (denied) return denied;
  const users = db.prepare('SELECT id, username, name FROM users WHERE is_admin = 0 ORDER BY username').all() as { id: number; username: string; name: string }[];
  const board = new Map(leaderboard().rows.map(r => [r.username, r]));
  const open = registrationOpen();
  return (
    <>
      <div className="head">
        <h1>Thí sinh</h1>
        <form action={setRegistrationAction} className="row">
          <input type="hidden" name="open" value={open ? '0' : '1'} />
          <span>Tự đăng ký: <strong>{open ? 'đang bật' : 'đang tắt'}</strong></span>
          <button className="second">{open ? 'Tắt tự đăng ký' : 'Bật tự đăng ký'}</button>
        </form>
      </div>
      <h2>Nhập danh sách</h2>
      <RosterForm />
      <h2>Danh sách ({users.length})</h2>
      {users.length ? (
        <div className="scroll"><table>
          <thead><tr><th>Họ tên</th><th>Tên đăng nhập</th><th className="n">Lần nộp</th><th className="n">Tổng điểm</th><th colSpan={2}><span className="sr">Thao tác</span></th></tr></thead>
          <tbody>
            {users.map(u => (
              <tr key={u.id}>
                <td className="name">{u.name}</td><td>{u.username}</td><td className="n">{board.get(u.username)?.attempts ?? 0}</td><td className="n">{fmtScore(board.get(u.username)?.total ?? 0)}</td>
                <td><ResetPassword id={u.id} name={u.name} /></td>
                <td>
                  <form action={deleteUserAction}>
                    <input type="hidden" name="id" value={u.id} />
                    <ConfirmButton className="link danger" message={`Xóa ${u.name} (${u.username}) và mọi bài đã nộp? Không khôi phục được.`}>Xóa</ConfirmButton>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : <p className="muted">Chưa có thí sinh.</p>}
    </>
  );
}
