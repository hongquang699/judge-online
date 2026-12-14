'use client';
import Link from 'next/link';
import { useState } from 'react';
import { fmtScore } from '@/lib/format';
import { matches } from '@/lib/search';
import { ScoreBadge } from './ScoreBadge';
import { SearchBox } from './SearchBox';

export type Task = { id: string; title: string; points: number; hidden?: boolean; score?: number; pending: boolean; status?: string };

/** Danh sách bài ở trang Nộp bài, lọc ngay khi gõ. */
export function TaskList({ tasks, selected }: { tasks: Task[]; selected?: string }) {
  const [query, setQuery] = useState('');
  const shown = tasks.filter(t => matches(`${t.title} ${t.id}`, query));
  return (
    <section className="side" aria-label="Danh sách bài">
      <SearchBox query={query} setQuery={setQuery} count={shown.length} />
      {shown.length ? (
        <ul className="tasks">
          {shown.map(t => (
            <li key={t.id}>
              <Link href={`/?bai=${t.id}`} aria-current={t.id === selected || undefined}>
                <span>{t.title}</span>
                <ScoreBadge score={t.score} max={t.points} pending={t.pending} />
                <span className="sub">{t.id} · {fmtScore(t.points)} điểm{t.status ? ` · ${t.status}` : ''}{t.hidden ? ' · đang ẩn' : ''}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : query.trim() ? <p className="muted none">Không có bài nào khớp.</p> : null}
    </section>
  );
}
