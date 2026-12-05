'use client';
import { useFormStatus } from 'react-dom';

/** Nút gửi form bằng formAction riêng; khi đang chạy thì khóa và hiện pendingText (chỉ trên nút được bấm). */
export function PendingButton({ formAction, pendingText, children }: { formAction: (f: FormData) => void | Promise<void>; pendingText: string; children: React.ReactNode }) {
  const { pending, action } = useFormStatus();
  return <button formAction={formAction} disabled={pending}>{pending && action === formAction ? pendingText : children}</button>;
}
