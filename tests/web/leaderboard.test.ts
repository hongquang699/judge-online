// Bảng xếp hạng, trạng thái từng bài, xuất CSV.
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from '../../lib/auth/register.ts';
import { db } from '../../lib/db.ts';
import { statusByProblem } from '../../lib/submissions.ts';
import { leaderboard } from '../../lib/leaderboard.ts';
import { scoresCsv } from '../../lib/csv.ts';
import { seedUsers } from './users.ts';

seedUsers();

test('bảng xếp hạng', () => {
  assert.equal(register('carol', 'secret1', '  Trần   Thị C '), null);
  const ins = db.prepare('INSERT INTO submissions (user_id, problem, lang, code, verdict, score, created) VALUES (?, ?, ?, ?, ?, ?, ?)');
  ins.run(2, 'aplusb', 'cpp', '-', 'Sai kết quả', 30, 1000);
  ins.run(2, 'aplusb', 'cpp', '-', 'Đúng', 100, 3000); // lần cao nhất được tính
  ins.run(2, 'aplusb', 'cpp', '-', 'Sai kết quả', 10, 4000);
  ins.run(3, 'aplusb', 'cpp', '-', 'Đúng', 100, 2000); // hòa điểm, sớm hơn
  ins.run(3, 'da-xoa', 'cpp', '-', 'Đúng', 100, 2000); // đề không còn
  ins.run(1, 'aplusb', 'cpp', '-', 'Đúng', 100, 500); // quản trị không xếp hạng
  assert.deepEqual(leaderboard().rows.map(r => [r.name, r.total, r.scores.aplusb, r.attempts, r.last]),
    [['Trần Thị C', 100, 100, 1, 2000], ['bob', 100, 100, 3, 3000]]);
});

test('trạng thái từng bài: từng đúng thì giữ đúng, chưa thì theo lần mới nhất', () => {
  const ins = db.prepare("INSERT INTO submissions (user_id, problem, lang, code, verdict, created) VALUES (2, ?, 'cpp', '-', ?, 0)");
  for (const [p, v] of [['st-a', 'Đúng'], ['st-a', 'Sai kết quả'], ['st-b', 'Sai kết quả'], ['st-b', 'Quá thời gian']]) ins.run(p, v);
  const st = statusByProblem(2);
  assert.deepEqual([st.get('st-a'), st.get('st-b'), st.get('st-c')], ['Đúng', 'Quá thời gian', undefined]);
});

test('xuất điểm CSV', () => {
  const csv = scoresCsv({
    problems: [{ id: 'a', title: 'A; "B"', points: 10 }, { id: 'b', title: '=1+1', points: 5 }],
    rows: [{ username: 'ts01', name: 'Nguyễn Văn Ả', total: 7.5, scores: { a: 7.5 }, attempts: 3, last: 1 },
      { username: 'x', name: '@SUM(A1)', total: 0, scores: {}, attempts: 0, last: null }],
  });
  assert.equal(csv, '﻿Hạng;Họ tên;Tên đăng nhập;"A; ""B""";\'=1+1;Tổng;Lần nộp\r\n1;Nguyễn Văn Ả;ts01;7,5;;7,5;3\r\n2;\'@SUM(A1);x;;;0;0\r\n');
});
