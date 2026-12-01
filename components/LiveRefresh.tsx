'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Cập nhật dữ liệu trang định kỳ, không tải lại cả trang nên giữ nguyên vị trí cuộn. */
export function LiveRefresh({ seconds = 3 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) router.refresh(); }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
