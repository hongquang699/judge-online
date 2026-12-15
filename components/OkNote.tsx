export function OkNote({ ok }: { ok?: string | string[] }) {
  return typeof ok === 'string' ? <p className="note" role="status">Xong: {ok}.</p> : null;
}
