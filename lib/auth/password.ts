// Băm mật khẩu. lib/auth/ không phụ thuộc Next để test được bằng node --test.
import crypto from 'node:crypto';

export const hashPass = (pass: string, salt: string) => crypto.scryptSync(pass, salt, 64).toString('hex');
