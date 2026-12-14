// Đọc form và báo lỗi qua URL, dùng chung cho các action.
// Server Actions được Next kiểm tra Origin (chống CSRF); quyền được kiểm tra lại trong từng action.

export const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === 'string' ? v : '';
};
export const withError = (path: string, error: string, extra: Record<string, string> = {}) =>
  `${path}?${new URLSearchParams({ error, ...extra })}`;
