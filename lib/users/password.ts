// Mật khẩu đặt sẵn cho thí sinh.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'; // bỏ chữ dễ nhầm: i, l, o, 0, 1
export const randomPassword = () => Array.from({ length: 8 }, () => CHARS[crypto.randomInt(CHARS.length)]).join('');
const scrypt = promisify(crypto.scrypt) as (pass: string, salt: string, len: number) => Promise<Buffer>;

export async function hash(password: string) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: (await scrypt(password, salt, 64)).toString('hex') }; // bất đồng bộ: băm hàng trăm mật khẩu không làm đứng server
}
