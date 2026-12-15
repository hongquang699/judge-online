// Import đầu tiên trong mọi file test: DB và thư mục tạm, không đụng judge.db; phải chạy trước khi lib/ được nạp.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ATTACHMENTS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'judge-att-'));
process.env.DB_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'judge-test-')), 'judge.db'); // thư mục riêng: login.db và nop-bai.db nằm cạnh
process.env.OLLAMA_URL = 'http://127.0.0.1:9'; // không đụng Ollama thật trên máy
// Đề mẫu riêng cho test: không phụ thuộc đề thật trong problems/
process.env.PROBLEMS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'judge-problems-'));
fs.cpSync('tests/fixtures/problems', process.env.PROBLEMS_DIR, { recursive: true });
