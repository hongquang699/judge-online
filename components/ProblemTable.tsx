'use client';
import { useState } from 'react';
import { matches } from '@/lib/search';
import { SearchBox } from './SearchBox';

// Bấm Ẩn/Hiện thì trang dựng lại: giữ từ khóa trong bộ nhớ trang để danh sách không nhảy, tránh bấm nhầm bài.
let lastQuery = '';

/** Bảng đề có ô tìm; các dòng do trang dựng sẵn, ở đây chỉ lọc theo `text`. */
export function ProblemTable({ head, rows }: { head: React.ReactNode; rows: { text: string; row: React.ReactNode }[] }) {
  const [query, setQuery] = useState(lastQuery);
  const shown = rows.filter(r => matches(r.text, query));
  return (
    <>
      <SearchBox query={query} setQuery={q => setQuery(lastQuery = q)} count={shown.length} />
      {shown.length ? (
        <div className="scroll"><table><thead>{head}</thead><tbody>{shown.map(r => r.row)}</tbody></table></div>
      ) : <p className="muted">{query.trim() ? 'Không có bài nào khớp.' : 'Chưa có đề bài.'}</p>}
    </>
  );
}
