// Mục "Sinh test tự động" ở trang sửa đề (xem lib/testgen/).
import { runGenAction, saveGenAction, setAiAction, suggestGenAction } from '@/app/testgen/actions';
import { OLLAMA_MODEL, aiEnabled, aiLoaded } from '@/lib/testgen/ai';
import { genResult } from '@/lib/judge';
import { LANGS } from '@/lib/judge/languages';
import type { Problem } from '@/lib/problems/types';
import { GEN_TOKEN, MAX_GEN_TESTS, loadGenSetup } from '@/lib/testgen/setup';
import { LiveRefresh } from './LiveRefresh';
import { PendingButton } from './PendingButton';

const short = (s: string) => s.length > 60 ? s.slice(0, 60) + '…' : s;

/** AI viết chương trình sinh input, máy chấm chạy nó rồi chạy lời giải mẫu ra output; xem trước rồi mới lưu thành test. */
export async function TestGenSection({ problem, token, error, ok }: { problem: Problem; token?: string; error?: string; ok?: string }) {
  const s = loadGenSetup(problem.id);
  const r = token && GEN_TOKEN.test(token) ? await genResult(token) : undefined;
  const ai = aiEnabled(), loaded = await aiLoaded();
  return (
    <>
      <h2 id="sinh-test">Sinh test tự động</h2>
      <p className="muted">
        AI chạy trên máy chủ chỉ viết chương trình sinh <strong>input</strong>. <strong>Output</strong> luôn do lời giải mẫu của bạn chạy ra trên máy chấm,
        nên lời giải mẫu phải đúng. Đọc lại chương trình, bấm &quot;Tạo thử&quot; để xem trước, rồi mới lưu thành test.
      </p>
      <form action={setAiAction} className="row" style={{ marginBottom: 16 }}>
        <input type="hidden" name="id" value={problem.id} />
        <input type="hidden" name="on" value={ai ? '0' : '1'} />
        <span>AI ({OLLAMA_MODEL}): <strong>{ai ? 'đang bật' : 'đang tắt'}</strong> · {
          loaded === null ? 'Ollama không chạy' : loaded ? 'mô hình đang nằm trong RAM' : 'mô hình không chiếm RAM'
        }</span>
        <PendingButton formAction={setAiAction} pendingText={ai ? 'Đang tắt…' : 'Đang bật…'}>{ai ? 'Tắt AI' : 'Bật AI'}</PendingButton>
      </form>
      {error ? <pre className="note bad" role="alert">{error}</pre> : null}
      {ok ? <p className="note" role="status">{ok}.</p> : null}
      <form className="card form">
        <input type="hidden" name="id" value={problem.id} />
        <label>Ngôn ngữ lời giải mẫu
          <select name="lang" defaultValue={s.lang}>{Object.entries(LANGS).map(([k, l]) => <option key={k} value={k}>{l.name}</option>)}</select>
        </label>
        <label>Lời giải mẫu<textarea name="code" rows={10} spellCheck={false} defaultValue={s.code} /></label>
        <label>Chương trình sinh input<small>Python 3: in một input ra màn hình, tham số lấy từ sys.argv</small>
          <textarea name="gen" rows={12} spellCheck={false} defaultValue={s.gen} />
        </label>
        <label>Tham số<small>Mỗi dòng một test, tối đa {MAX_GEN_TESTS} dòng</small><textarea name="args" rows={6} spellCheck={false} defaultValue={s.args} /></label>
        <div className="row">
          {ai ? <PendingButton formAction={suggestGenAction} pendingText="AI đang viết, có thể mất vài phút…">Nhờ AI viết chương trình sinh input</PendingButton> : null}
          <PendingButton formAction={runGenAction} pendingText="Đang gửi…">Tạo thử</PendingButton>
        </div>
      </form>
      {r === null ? <p className="note bad" style={{ marginTop: 16 }}>Không còn kết quả lần tạo này (quá 1 giờ hoặc máy chủ đã khởi động lại), hãy bấm &quot;Tạo thử&quot; lại.</p>
        : r === 'pending' ? <><LiveRefresh /><p role="status">Máy chấm đang sinh test…</p></>
        : r && 'error' in r ? <pre className="note bad" role="alert">{r.error}</pre>
        : r ? (
          <>
            <div className="scroll"><table>
              <thead><tr><th>#</th><th>Input</th><th>Output</th><th>Lời giải mẫu chạy</th></tr></thead>
              <tbody>
                {r.tests.map((t, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td><code>{short(t.input)}</code></td>
                    <td><code>{short(t.output)}</code></td>
                    <td>{t.timeMs} ms{t.timeMs > problem.timeLimit ? <span className="error"> quá giới hạn {problem.timeLimit} ms</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <form action={saveGenAction} className="card form">
              <input type="hidden" name="id" value={problem.id} />
              <input type="hidden" name="gen" value={token} />
              <label className="check"><input type="checkbox" name="replace" value="1" defaultChecked /> Xóa bộ test cũ trước khi thêm</label>
              <button className="second">Lưu {r.tests.length} test này</button>
            </form>
          </>
        ) : null}
    </>
  );
}
