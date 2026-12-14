// Đăng ký, đăng nhập, phiên, tài khoản admin.
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureAdmin } from '../../lib/auth/admin.ts';
import { register, registrationOpen, setRegistration } from '../../lib/auth/register.ts';
import { login, loginLocked } from '../../lib/auth/login.ts';
import { SESSION_MAX_AGE_MS, userByToken } from '../../lib/auth/token.ts';
import { db } from '../../lib/db.ts';

test('tài khoản: đăng ký, admin đầu tiên, đăng nhập, phiên', () => {
  assert.equal(register('alice', 'secret1'), null);
  assert.equal(register('bob', 'secret1'), null);
  assert.ok(register('alice', 'secret1'), 'trùng tên phải lỗi');
  assert.ok(register('x', 'secret1'), 'tên quá ngắn phải lỗi');
  assert.equal(login('alice', 'sai-mat-khau'), null);
  const token = login('alice', 'secret1');
  assert.ok(token);
  assert.deepEqual({ ...userByToken(token) }, { id: 1, username: 'alice', name: 'alice', is_admin: 1 });
  assert.equal(userByToken('khong-hop-le'), null);
  assert.equal((db.prepare('SELECT is_admin FROM users WHERE username = ?').get('bob') as { is_admin: number }).is_admin, 0);
});

test('admin do máy chủ đặt: không đăng ký trùng, đổi mật khẩu hủy phiên cũ', () => {
  ensureAdmin('');
  assert.equal(login('admin', ''), null, 'không đặt mật khẩu thì không tạo admin');
  assert.equal(register('admin', 'cua-hoc-sinh'), null);
  const stolen = login('admin', 'cua-hoc-sinh')!;
  ensureAdmin('mat-khau-1');
  assert.equal(userByToken(stolen), null, 'phiên của người đăng ký tên admin trước đó bị hủy');
  assert.equal(login('admin', 'cua-hoc-sinh'), null);
  const token = login('admin', 'mat-khau-1')!;
  assert.equal(userByToken(token)?.is_admin, 1);
  ensureAdmin('mat-khau-1');
  assert.ok(userByToken(token), 'khởi động lại không đăng xuất');
  ensureAdmin('mat-khau-2');
  assert.equal(userByToken(token), null);
  process.env.ADMIN_PASSWORD = 'x';
  try {
    assert.ok(register('Admin', 'secret1'));
  } finally { delete process.env.ADMIN_PASSWORD; }
  assert.ok(register('dave', 'secret1', '   '), 'họ tên trống phải lỗi');
  assert.ok(register('dave', 'secret1', 'a‮b'), 'ký tự điều khiển phải lỗi');
});

test('đăng nhập: khóa tạm sau 8 lần sai, phiên quá 30 ngày hết hạn', () => {
  assert.equal(register('dave', 'secret1'), null);
  for (let i = 0; i < 8; i++) assert.equal(login('dave', 'sai-mat-khau'), null);
  assert.equal(loginLocked('dave'), true);
  assert.equal(login('dave', 'secret1'), null, 'đúng mật khẩu cũng bị khóa trong lúc chờ');
  assert.ok(login('bob', 'secret1'), 'tên khác không bị ảnh hưởng');
  const uid = (db.prepare('SELECT id FROM users WHERE username = ?').get('bob') as { id: number }).id;
  const old = 'a'.repeat(64), fresh = 'b'.repeat(64);
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(old, uid, Date.now() - SESSION_MAX_AGE_MS - 1000);
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(fresh, uid, Date.now());
  assert.equal(userByToken(old), null, 'phiên quá 30 ngày phải hết hạn');
  assert.equal(userByToken(fresh)?.username, 'bob');
});

test('tắt tự đăng ký', () => {
  assert.equal(registrationOpen(), true);
  setRegistration(false);
  assert.equal(registrationOpen(), false);
  assert.match(register('eve', 'secret1', 'Eve')!, /tắt/);
  setRegistration(true);
  assert.equal(register('eve', 'secret1', 'Eve'), null);
});
