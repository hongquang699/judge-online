import { ErrorNote } from './ErrorNote';

export function AuthForm({ action, label, isRegister, error, username, name }: {
  action: (f: FormData) => Promise<void>;
  label: string;
  isRegister: boolean;
  error?: string | string[];
  username?: string | string[];
  name?: string | string[];
}) {
  return (
    <div className="narrow">
      <h1>{label}</h1>
      <ErrorNote error={error} />
      <form action={action} className="card form">
        {isRegister ? (
          <label>Họ tên
            <input name="name" defaultValue={typeof name === 'string' ? name : ''} required maxLength={60} autoComplete="name" />
          </label>
        ) : null}
        <label>Tên đăng nhập
          {isRegister ? <small>3 đến 20 ký tự: chữ không dấu, số hoặc _</small> : null}
          <input name="username" defaultValue={typeof username === 'string' ? username : ''} required autoComplete="username"
            pattern={isRegister ? '[a-zA-Z0-9_]{3,20}' : undefined} />
        </label>
        <label>Mật khẩu
          {isRegister ? <small>Ít nhất 6 ký tự</small> : null}
          <input name="password" type="password" required autoComplete={isRegister ? 'new-password' : 'current-password'}
            minLength={isRegister ? 6 : undefined} maxLength={100} />
        </label>
        <button>{label}</button>
      </form>
    </div>
  );
}
