import { submitAction } from '@/app/actions/submit';
import { LANGS } from '@/lib/judge/languages';
import { CodeEditor } from './CodeEditor';

/** Form nộp bài: tải file hoặc dán code. */
export function SubmitForm({ user, problems, only, selected }: { user: string; problems: { id: string; title: string }[]; only?: boolean; selected?: string }) {
  return (
    <form action={submitAction} className="form submit">
      <div className="bar">
        {only ? <><input type="hidden" name="problem" value={problems[0].id} /><input type="hidden" name="page" value="problem" /></> : (
          <label>Bài
            <select name="problem" defaultValue={selected ?? ''} key={selected}><option value="">Tự nhận theo tên file (mã bài)</option>{problems.map(p => <option key={p.id} value={p.id}>{p.title} ({p.id})</option>)}</select>
          </label>
        )}
        <label>Ngôn ngữ
          <select name="lang" defaultValue="">
            <option value="">Tự nhận theo đuôi file</option>
            {Object.entries(LANGS).map(([k, l]) => <option key={k} value={k}>{l.name}</option>)}
          </select>
        </label>
        <label>File code
          <input type="file" name="file" accept=".cpp,.cc,.cxx,.c,.pas,.pp,.py,.java" />
        </label>
      </div>
      <CodeEditor user={user} />
      <div className="row">
        <button>Nộp bài</button>
        <small>Viết hoặc dán code rồi chọn ngôn ngữ. Nếu đã chọn file thì file được nộp. Java: lớp chính phải tên là Main.</small>
      </div>
    </form>
  );
}
