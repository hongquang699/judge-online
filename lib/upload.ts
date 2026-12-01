// Kiểm tra chung cho các route nhận file lớn của quản trị viên, trước khi đọc nội dung vào bộ nhớ.
import { currentUser } from './session.ts';

const MAX = 200 << 20;

export const seeOther = (path: string, q: Record<string, string> = {}) =>
  new Response(null, { status: 303, headers: { Location: `${path}?${new URLSearchParams(q)}` } });

/** Phản hồi từ chối, hoặc null nếu được nhận. back: trang quay lại khi file quá lớn. */
export async function denyUpload(req: Request, back: string): Promise<Response | null> {
  const user = await currentUser();
  // Trang khác không gửi form thay được quản trị viên: Origin phải là chính máy chủ này.
  const origin = req.headers.get('origin');
  if (!user?.is_admin || !origin || !URL.canParse(origin) || new URL(origin).host !== req.headers.get('host')) {
    return new Response('Không có quyền', { status: 403 });
  }
  const length = Number(req.headers.get('content-length'));
  return length > 0 && length <= MAX ? null : seeOther(back, { error: 'File tải lên quá lớn (tối đa 200 MB).' });
}
