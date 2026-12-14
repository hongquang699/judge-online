// Quy tắc họ tên, tên đăng nhập, mật khẩu.

// Trả về chuỗi lỗi hoặc null.
export const checkName = (name: string) => (!name || name.length > 60 || /\p{C}/u.test(name) ? 'Họ tên 1–60 ký tự.' : null);
export const checkUsername = (u: string) => (/^[a-zA-Z0-9_]{3,20}$/.test(u) ? null : 'Tên đăng nhập 3–20 ký tự (chữ, số, _).');
export const checkPassword = (p: string) => (p.length < 6 || p.length > 100 ? 'Mật khẩu 6–100 ký tự.' : null);
