'use client';
// Khung soạn code: CodeMirror ghi nội dung vào <textarea name="code"> của form; không có JavaScript thì còn nguyên textarea.
import { indentWithTab } from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { python } from '@codemirror/lang-python';
import { StreamLanguage, indentUnit } from '@codemirror/language';
import { pascal } from '@codemirror/legacy-modes/mode/pascal';
import { Compartment, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';

const MODES: Record<string, () => Extension> = { cpp, c: cpp, java, py: python, pas: () => StreamLanguage.define(pascal) };

// Next dựng lại trang khi đổi bài hoặc sau khi nộp: giữ code đang gõ trong bộ nhớ trang, theo từng người (máy dùng chung).
let draft = { user: '', code: '', lang: '' };

export function CodeEditor({ user }: { user: string }) {
  const area = useRef<HTMLTextAreaElement>(null), host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const ta = area.current!, form = ta.form!;
    const lang = form.elements.namedItem('lang') as HTMLSelectElement, file = form.elements.namedItem('file') as HTMLInputElement;
    const problem = () => { // form có thể dựng lại ô này khi đổi bài
      const el = form.elements.namedItem('problem');
      return el instanceof HTMLSelectElement ? el : null;
    };
    if (draft.user !== user) draft = { user, code: ta.value, lang: lang.value };
    ta.value = draft.code;
    lang.value = draft.lang;
    const mode = new Compartment();
    const modeOf = () => (MODES[lang.value] ?? cpp)();
    // Dán code mà không có file thì phải chọn ngôn ngữ và bài: trình duyệt báo ngay, không gửi đi để mất công.
    const check = () => {
      const typed = !!ta.value.trim() && !file.files?.length, p = problem();
      lang.required = typed;
      if (p) p.required = typed;
    };
    const view = new EditorView({
      doc: ta.value,
      parent: host.current!,
      extensions: [
        basicSetup, keymap.of([indentWithTab]), indentUnit.of('    '), mode.of(modeOf()),
        EditorView.contentAttributes.of({ 'aria-label': 'Khung soạn code', spellcheck: 'false' }),
        EditorView.updateListener.of(u => {
          if (!u.docChanged) return;
          ta.value = draft.code = u.state.doc.toString();
          check();
        }),
      ],
    });
    ta.hidden = true;
    check();
    const onLang = () => {
      draft.lang = lang.value;
      view.dispatch({ effects: mode.reconfigure(modeOf()) });
    };
    const onFile = () => {
      const p = problem();
      if (file.files?.length) { // nộp file thì nhận bài và ngôn ngữ theo file, không theo code đang soạn
        if (p) p.value = '';
        lang.value = '';
      } else lang.value = draft.lang;
      check();
    };
    // React xóa trắng form sau khi nộp; giữ code và ngôn ngữ để sửa rồi nộp tiếp.
    const onReset = () => setTimeout(() => {
      ta.value = draft.code;
      lang.value = draft.lang;
      check();
    });
    lang.addEventListener('change', onLang);
    file.addEventListener('change', onFile);
    form.addEventListener('reset', onReset);
    form.addEventListener('focusin', check);
    return () => {
      lang.removeEventListener('change', onLang);
      file.removeEventListener('change', onFile);
      form.removeEventListener('reset', onReset);
      form.removeEventListener('focusin', check);
      ta.hidden = false;
      view.destroy();
    };
  }, [user]);
  return (
    <>
      <textarea ref={area} name="code" rows={16} spellCheck={false} maxLength={64000} aria-label="Code" />
      <div ref={host} className="editor" />
    </>
  );
}
