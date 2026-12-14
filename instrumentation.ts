// Chạy một lần khi server Next khởi động: bật bộ chấm (kết nối Redis + đọc kết quả, hoặc chấm nốt bài dở ở chế độ local).
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { ensureAdmin } = await import('./lib/auth/admin.ts');
  ensureAdmin();
  const { ensureJudge } = await import('./lib/judge/index.ts');
  await ensureJudge().catch(e => console.error('Không khởi động được bộ chấm:', (e as Error).message));
}
