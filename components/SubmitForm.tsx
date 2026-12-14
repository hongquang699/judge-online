import { submitAction } from '@/app/actions/submit';
import { LANGS } from '@/lib/judge/languages';
import { CodeEditor } from './CodeEditor';

/** Form nộp bài: tải file hoặc dán code. */
export function SubmitForm({ user, problems, only, selected }: { user: string; problems: { id: string; title: string }[]; only?: boolean; selected?: string }) {
  return (
    <form action={submitAction} className="card form submit">
      {only ? <><input type="hidden" name="problem" value={problems[0].id} /><input type="hidden" name="page" value="problem" /></> : (
        <label>Bài
          <select name="problem" defaultValue={selected ?? ''} key={selected}><option value="">Tự nhận theo tên file (mã bài)</option>{problems.map(p => <option key={p.id} value={p.id}>{p.title} ({p.id})</option>)}</select>
        </label>
      )}
      <label>File code
        <input type="file" name="file" accept=".cpp,.cc,.cxx,.c,.pas,.pp,.py,.java" />
      </label>
      <label>Ngôn ngữ
        <select name="lang" defaultValue="">
          <option value="">Tự nhận theo đuôi file</option>
          {Object.entries(LANGS).map(([k, l]) => <option key={k} value={k}>{l.name}</option>)}
        </select>
      </label>
      <div className="wide">
        <p className="muted">Hoặc viết, dán code vào đây và chọn ngôn ngữ (có chọn file thì file được nộp):</p>
        <CodeEditor user={user} />
      </div>
      <p className="muted">Java: lớp chính phải tên là Main.</p>
      <button>Nộp bài</button>
    </form>
  );
}
