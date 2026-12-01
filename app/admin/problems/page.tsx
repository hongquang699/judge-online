import type { Metadata } from 'next';
import Link from 'next/link';
import { adminGate } from '@/components/admin';
import { listProblems } from '@/lib/problems';

export const metadata: Metadata = { title: 'Đề bài' };

export default async function AdminProblemsPage() {
  const denied = await adminGate();
  if (denied) return denied;
  return (
    <>
      <h1>Đề bài</h1>
      <p><Link href="/admin/new">+ Tạo bài mới</Link></p>
      <table>
        <thead><tr><th>Mã</th><th>Tên bài</th><th>Giới hạn</th><th>Số test</th><th>Điểm</th><th></th></tr></thead>
        <tbody>
          {listProblems().map(p => (
            <tr key={p.id}>
              <td><code>{p.id}</code></td><td>{p.title}</td><td>{p.timeLimit} ms · {p.memoryLimit} MB</td><td>{p.tests.length}</td><td>{p.points}</td>
              <td><Link href={`/admin/problem/${p.id}`}>Sửa</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
