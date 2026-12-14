'use client';
// Form trả mật khẩu về ngay trong phản hồi: hiện một lần, tải lại trang là mất.
import { useActionState } from 'react';
import { importUsersAction } from '@/app/actions/contestant';

export function RosterForm() {
  const [state, action, busy] = useActionState(importUsersAction, null);
  return (
    <>
      <form action={action} className="card form">
        <label>Danh sách thí sinh<small>Mỗi dòng: Họ tên; tên đăng nhập; mật khẩu. Hai cột sau để trống thì tự đặt.</small>
          <textarea name="roster" rows={8} required placeholder={'Nguyễn Văn An; an01; matkhau1\nTrần Thị Bình'} defaultValue={state?.text} key={state?.text ?? ''} />
        </label>
        <button disabled={busy}>{busy ? 'Đang tạo…' : 'Tạo tài khoản'}</button>
      </form>
      {state?.error ? <p className="note bad" role="alert" style={{ marginTop: 16 }}>{state.error}</p> : null}
      {state?.accounts ? (
        <section role="status">
          <p className="note" style={{ marginTop: 16 }}>Đã tạo {state.accounts.length} tài khoản. Mật khẩu chỉ hiện lần này, hãy in hoặc chép lại.</p>
          <div className="scroll"><table>
            <thead><tr><th>Họ tên</th><th>Tên đăng nhập</th><th>Mật khẩu</th></tr></thead>
            <tbody>{state.accounts.map(a => <tr key={a.username}><td>{a.name}</td><td><code>{a.username}</code></td><td><code>{a.password}</code></td></tr>)}</tbody>
          </table></div>
        </section>
      ) : null}
    </>
  );
}
