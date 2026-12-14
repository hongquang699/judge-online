'use client';
// Form trả mật khẩu về ngay trong phản hồi: hiện một lần, tải lại trang là mất.
import { useActionState } from 'react';
import { importUsersAction } from '@/app/actions/contestant';

export function RosterForm() {
  const [state, action, busy] = useActionState(importUsersAction, null);
  return (
    <>
      <form action={action} className="card form">
        <label>Mỗi dòng: Họ tên; tên đăng nhập; mật khẩu (hai cột sau để trống thì tự đặt)
          <textarea name="roster" rows={8} required placeholder={'Nguyễn Văn An; an01; matkhau1\nTrần Thị Bình'} defaultValue={state?.text} key={state?.text ?? ''} />
        </label>
        <button disabled={busy}>{busy ? 'Đang tạo…' : 'Tạo tài khoản'}</button>
      </form>
      {state?.error ? <p className="error" role="alert">{state.error}</p> : null}
      {state?.accounts ? (
        <section role="status">
          <p className="v ok">Đã tạo {state.accounts.length} tài khoản. Mật khẩu chỉ hiện lần này, hãy in hoặc chép lại.</p>
          <table>
            <thead><tr><th>Họ tên</th><th>Tên đăng nhập</th><th>Mật khẩu</th></tr></thead>
            <tbody>{state.accounts.map(a => <tr key={a.username}><td>{a.name}</td><td><code>{a.username}</code></td><td><code>{a.password}</code></td></tr>)}</tbody>
          </table>
        </section>
      ) : null}
    </>
  );
}
