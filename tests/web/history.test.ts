// Lịch sử đăng nhập và nộp bài ghi ra hai file riêng.
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { login } from '../../lib/auth/login.ts';
import { register } from '../../lib/auth/register.ts';
import { LOGIN_DB_FILE, SUBMIT_DB_FILE, logSubmit } from '../../lib/history.ts';

const rows = (file: string, sql: string) => new DatabaseSync(file, { readOnly: true }).prepare(sql).all().map(r => Object.values(r));

test('login.db: ghi lần đúng, lần sai, lần bị khóa và không ghi mật khẩu', () => {
  register('alice', 'secret1');
  assert.ok(login('alice', 'secret1'));
  for (let i = 0; i < 8; i++) login('alice', 'sai-mat-khau');
  login('alice', 'secret1');
  const got = rows(LOGIN_DB_FILE, 'SELECT username, result FROM logins ORDER BY id');
  assert.equal(got.length, 10);
  assert.deepEqual(got[0], ['alice', 'Thành công']);
  assert.deepEqual(got[1], ['alice', 'Sai tên hoặc mật khẩu']);
  assert.deepEqual(got[9], ['alice', 'Đang bị khóa']);
  assert.doesNotMatch(JSON.stringify(rows(LOGIN_DB_FILE, 'SELECT * FROM logins')), /secret1|sai-mat-khau/);
});

test('nop-bai.db: ghi bài được nhận và bài bị từ chối', () => {
  logSubmit('alice', 'aplusb', 'cpp', 'Đã nhận', 7);
  logSubmit('alice', 'aplusb', 'cpp', 'Bạn đã nộp đúng nội dung này rồi.');
  assert.deepEqual(rows(SUBMIT_DB_FILE, 'SELECT username, problem, lang, result, submission_id FROM submits ORDER BY id'), [
    ['alice', 'aplusb', 'cpp', 'Đã nhận', 7],
    ['alice', 'aplusb', 'cpp', 'Bạn đã nộp đúng nội dung này rồi.', null],
  ]);
});
