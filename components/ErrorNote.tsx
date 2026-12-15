export function ErrorNote({ error }: { error?: string | string[] }) {
  const msg = Array.isArray(error) ? error[0] : error;
  return msg ? <p className="note bad" role="alert">{msg}</p> : null;
}
