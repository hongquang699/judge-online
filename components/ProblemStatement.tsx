import { LANGS } from '@/lib/judge/languages';
import { fmtScore } from '@/lib/format';
import { toMarkdown } from '@/lib/markdown/legacy';
import { renderMarkdown } from '@/lib/markdown/render';
import type { Problem } from '@/lib/problems/types';
import { StatementBody } from './StatementBody';

/** Cột đọc đề: giới hạn, nội dung và file đề. */
export function ProblemStatement({ problem: p }: { problem: Problem }) {
  return (
    <section className="pane read" aria-label="Đề bài">
      <h1>{p.title}</h1>
      <p className="limits">
        {p.timeLimit} ms{Object.values(LANGS).filter(l => l.timeFactor).map(l => ` (${l.name}: ${p.timeLimit * l.timeFactor!} ms)`)} · {p.memoryLimit} MB · {p.tests.length} câu · {fmtScore(p.points)} điểm
      </p>
      {p.statement ? <StatementBody html={renderMarkdown(toMarkdown(p.statement))} /> : null}
      {p.file ? (
        <>
          <p><a href={`/problem/${p.id}/file`} target="_blank">Mở file đề ({p.file.split('.')[1]})</a></p>
          {p.file.endsWith('.pdf') ? <iframe className="pdf" src={`/problem/${p.id}/file`} title="File đề" /> : null}
        </>
      ) : null}
      {!p.statement && !p.file ? <p className="muted">Bài này chưa có nội dung đề trên web, hãy xem đề giấy hoặc hỏi người quản lý.</p> : null}
    </section>
  );
}
