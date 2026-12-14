import Link from 'next/link';

export default function NotFound() {
  return (
    <>
      <h1>Không tìm thấy</h1>
      <p>Trang hoặc dữ liệu bạn tìm không tồn tại.</p>
      <p><Link className="button second" href="/">Về trang Nộp bài</Link></p>
    </>
  );
}
