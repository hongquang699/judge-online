/** Ô tìm bài; số bài khớp được đọc cho trình đọc màn hình. */
export function SearchBox({ query, setQuery, count }: { query: string; setQuery: (q: string) => void; count: number }) {
  return (
    <div className="find">
      <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm tên hoặc mã bài" aria-label="Tìm bài" autoComplete="off" />
      <p className="sr" role="status">{query.trim() ? `${count} bài` : ''}</p>
    </div>
  );
}
