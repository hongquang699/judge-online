#!/usr/bin/env python3
"""Đo thời gian chấm của DMOJ qua dòng lệnh: dmoj.py <LANG> <n>. In một dòng JSON {"ms":[...],"ac":true}; bỏ bài đầu (khởi động)."""
import json, os, queue, subprocess, sys, tempfile, threading, time
from collections import deque

# ngôn ngữ -> (đuôi file, ký hiệu chú thích, bài cộng hai số)
SUM = {
    "CPP17": (".cpp", "//", "#include<bits/stdc++.h>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b;}\n"),
    "PY3": (".py", "#", "a, b = map(int, input().split())\nprint(a + b)\n"),
    "JAVA": (".java", "//", "import java.util.*;\npublic class Main{public static void main(String[] x){Scanner s=new Scanner(System.in);System.out.println(s.nextLong()+s.nextLong());}}\n"),
}


def die(msg, code=1):
    print(msg, file=sys.stderr)
    sys.exit(code)


def main():
    lang, n = sys.argv[1], int(sys.argv[2])
    ext, cmt, body = SUM[lang]
    p = subprocess.Popen(["/v/bin/dmoj-cli", "-c", "/home/judge/j.yml", "--no-ansi", "-e", lang],
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
    q = queue.Queue()
    tail = deque(maxlen=8)

    def read():
        for line in p.stdout:
            q.put((time.perf_counter(), line))
        q.put((0, None))

    threading.Thread(target=read, daemon=True).start()
    ms, d = [], tempfile.mkdtemp()
    try:
        for i in range(n):
            f = os.path.join(d, f"s{i}{ext}")
            with open(f, "w") as fh:
                fh.write(body + f"{cmt} {i} {os.urandom(4).hex()}\n")  # chú thích khác nhau để cache biên dịch không trúng
            limit = 120 if i == 0 else 30  # bài đầu gồm cả khởi động
            t0 = time.perf_counter()
            p.stdin.write(f"submit sum {lang} {f}\n")
            p.stdin.flush()
            ac = 0
            while True:
                try:
                    t, line = q.get(timeout=max(0.01, t0 + limit - time.perf_counter()))
                except queue.Empty:
                    die("máy ngủ hoặc quá tải, bỏ kết quả", 3)
                if line is None:
                    die("dmoj-cli thoát sớm: " + " | ".join(tail))
                tail.append(line.strip())
                ac += " AC " in line
                if "Done grading" in line:
                    break
            if t - t0 > limit:
                die("máy ngủ hoặc quá tải, bỏ kết quả", 3)
            if ac != 10:
                die(f"chỉ {ac}/10 test AC: " + " | ".join(tail))
            ms.append((t - t0) * 1000)
    finally:
        try:
            p.stdin.close()
            p.wait(5)
        except Exception:
            p.kill()
    print(json.dumps({"ms": ms[1:], "ac": True}))


main()
