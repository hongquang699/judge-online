// Tài liệu cho thí sinh.
import './setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachmentPath, deleteAttachment, listAttachments, saveAttachment } from '../../lib/attachments.ts';

test('tài liệu: chỉ nhận tên file thường', () => {
  for (const bad of ['', '.', '..', '.env', '../x', 'a/b', 'a\\b', 'a:b', 'a\u0000b', 'x'.repeat(151)]) {
    assert.equal(attachmentPath(bad), null, JSON.stringify(bad));
    assert.throws(() => saveAttachment(bad, Buffer.from('x')));
  }
  saveAttachment('Đề thi số 1.pdf', Buffer.from('abc'));
  assert.deepEqual(listAttachments().map(a => [a.name, a.size]), [['Đề thi số 1.pdf', 3]]);
  deleteAttachment('Đề thi số 1.pdf');
  deleteAttachment('../x');
  assert.deepEqual(listAttachments(), []);
});
