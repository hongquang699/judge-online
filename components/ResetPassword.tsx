'use client';
// Form trả mật khẩu về ngay trong phản hồi: hiện một lần, tải lại trang là mất.
import { useActionState } from 'react';
import { resetPasswordAction } from '@/app/actions/contestant';

export function ResetPassword({ id, name }: { id: number; name: string }) {
  const [state, action, busy] = useActionState(resetPasswordAction, null);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <button className="link" disabled={busy} onClick={e => { if (!confirm(`Đặt lại mật khẩu của ${name}?`)) e.preventDefault(); }}>Đặt lại mật khẩu</button>
      {state ? <span role="status"> {state.password ? <>Mật khẩu mới: <code>{state.password}</code></> : 'Không đặt lại được.'}</span> : null}
    </form>
  );
}
