// Danh sách thí sinh.
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { login } from '../../lib/auth/login.ts';
import { userByToken } from '../../lib/auth/token.ts';
import { db } from '../../lib/db.ts';
import { createUsers } from '../../lib/users/create.ts';
import { deleteUser } from '../../lib/users/delete.ts';
import { parseRoster } from '../../lib/users/roster.ts';
import { resetPassword } from '../../lib/users/reset-password.ts';
import { seedUsers } from './users.ts';

seedUsers();

test('danh sách thí sinh: đọc từng dòng', () => {
  const r = parseRoster('Nguyễn Văn A; nva; matkhau1\r\n\n  Trần  B ;;\nLê C;lec\n', new Set(['ts01', 'TS02']));
  assert.deepEqual(r.map(u => [u.name, u.username]), [['Nguyễn Văn A', 'nva'], ['Trần B', 'ts03'], ['Lê C', 'lec']]);
  assert.equal(r[0].password, 'matkhau1');
  assert.deepEqual(parseRoster('A B\tan01\tmat  khau', new Set()), [{ name: 'A B', username: 'an01', password: 'mat  khau' }], 'dán từ Excel; khoảng trắng trong mật khẩu giữ nguyên');
  for (const u of r.slice(1)) assert.match(u.password, /^[a-z2-9]{8}$/);
  assert.notEqual(r[1].password, r[2].password);
  for (const [text, line] of [['A;nva\nB;NVA', 2], ['A;ts01', 1], ['A;admin', 1], ['A;Admin', 1], [';abc', 1], ['A;x', 1], ['A;abc;12345', 1], ['A;a b c', 1], ['A;abc;123456;thừa', 1], ['A,an01,matkhau1', 1]] as [string, number][]) {
    assert.throws(() => parseRoster(text, new Set(['ts01'])), new RegExp(`^Error: Dòng ${line}:`), text);
  }
  assert.throws(() => parseRoster('  \n', new Set()), /trống/);
  assert.equal(parseRoster(Array.from({ length: 200 }, (_, i) => `Thí sinh ${i}`).join('\n'), new Set()).at(-1)!.username, 'ts200');
  assert.throws(() => parseRoster(Array(501).fill('A').join('\n'), new Set()), /500/);
});

test('tạo, đặt lại mật khẩu, xóa thí sinh', async () => {
  const count = () => (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  const before = count();
  await createUsers([{ name: 'Một', username: 'ros1', password: 'matkhau1' }, { name: 'Hai', username: 'ros2', password: 'matkhau2' }]);
  assert.ok(login('ros1', 'matkhau1') && login('ros2', 'matkhau2'));
  await assert.rejects(createUsers([{ name: 'Ba', username: 'ros3', password: 'matkhau3' }, { name: 'X', username: 'ros1', password: 'matkhau3' }]));
  assert.equal(count(), before + 2, 'lỗi giữa chừng thì không tạo ai');
  assert.ok(!db.prepare("SELECT 1 FROM users WHERE hash LIKE '%matkhau%' OR salt LIKE '%matkhau%'").get());
  const id = (db.prepare("SELECT id FROM users WHERE username = 'ros1'").get() as { id: number }).id;
  const old = login('ros1', 'matkhau1')!;
  const fresh = await resetPassword(id);
  assert.match(fresh!, /^[a-z2-9]{8}$/);
  assert.equal(userByToken(old), null, 'phiên cũ bị đăng xuất');
  assert.equal(login('ros1', 'matkhau1'), null);
  assert.ok(login('ros1', fresh!));
  db.prepare("INSERT INTO submissions (user_id, problem, lang, code, created) VALUES (?, 'aplusb', 'cpp', '', 0)").run(id);
  const last = (db.prepare("SELECT id FROM users WHERE username = 'ros2'").get() as { id: number }).id;
  assert.equal(deleteUser(id), true);
  for (const [table, col] of [['users', 'id'], ['sessions', 'user_id'], ['submissions', 'user_id']]) {
    assert.equal(db.prepare(`SELECT 1 FROM ${table} WHERE ${col} = ?`).get(id), undefined, table);
  }
  const admin = (db.prepare('SELECT id FROM users WHERE is_admin = 1').get() as { id: number }).id;
  assert.equal(deleteUser(admin), false);
  assert.equal(await resetPassword(admin), null);
  assert.ok(userByToken(login('ros2', 'matkhau2')!));
  assert.equal(deleteUser(last), true);
  await createUsers([{ name: 'Mới', username: 'ros4', password: 'matkhau4' }]);
  assert.ok((db.prepare("SELECT id FROM users WHERE username = 'ros4'").get() as { id: number }).id > last, 'không dùng lại id đã xóa');
  await assert.rejects(createUsers([{ name: 'X', username: 'ros4', password: 'matkhau4' }]), /đã có/);
});
