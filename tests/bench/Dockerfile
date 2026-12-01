# Ảnh benchmark: worker, isolate và DMOJ. Build context: tests/bench.
# Build judgebench-worker trước: docker build -t judgebench-worker ./worker
FROM judgebench-worker

# Gói cho isolate (git clone, build) và DMOJ (venv).
RUN apt-get update && apt-get install -y --no-install-recommends \
        git make pkg-config libcap-dev libsystemd-dev libseccomp-dev \
        python3-dev python3-venv python3-pip \
    && rm -rf /var/lib/apt/lists/*

# isolate v2.7, đúng commit; fail nếu sai commit. Ghi đè config theo bench.
RUN git clone -q --depth 1 -b v2.7 https://github.com/ioi/isolate /i \
    && test "$(git -C /i rev-parse HEAD)" = "8f185bb37f3f23e29b33b0c7727c91c13429abe3" \
    && make -C /i isolate && make -C /i install \
    && install -m 755 /i/isolate /usr/local/bin/isolate \
    && mkdir -p /usr/local/etc \
    && printf '%s\n' \
        'box_root = /var/local/lib/isolate' \
        'lock_root = /run/isolate/locks' \
        'cg_root = /sys/fs/cgroup/isolate' \
        'first_uid = 60000' \
        'first_gid = 60000' \
        'num_boxes = 100' > /usr/local/etc/isolate

# DMOJ 4.1.0 trong venv /v. Ghi đè cả lệnh biên dịch C++17 cho khớp worker (mặc định DMOJ thêm -Wall -march=native -s...).
RUN python3 -m venv /v && /v/bin/pip install --no-cache-dir dmoj==4.1.0 \
    && F=/v/lib/python3.11/site-packages/dmoj/executors/CPP17.py \
    && printf '%s\n' \
        '# bench: lệnh biên dịch như worker' \
        'Executor.get_compile_args = lambda self: [self.get_command(), "-O2", "-std=c++17", "-o", self.get_compiled_file()] + self.source_paths' >> $F \
    && /v/bin/python -c "import dmoj.executors.CPP17"

RUN useradd -m judge \
    && printf '%s\n' \
        'id: bench' \
        'key: x' \
        'problem_storage_globs: [/pb/*]' \
        'runtime:' \
        '  g++17: /usr/bin/g++' \
        '  gcc: /usr/bin/gcc' \
        '  python3: /usr/bin/python3' \
        '  java: /usr/local/jdk/bin/java' \
        '  javac: /usr/local/jdk/bin/javac' > /home/judge/j.yml \
    && chown judge /home/judge/j.yml

# Đề "sum": test i có input "i 2i", output "3i". Worker đọc /problems, DMOJ đọc /pb.
RUN mkdir -p /problems/sum/tests /pb/sum \
    && printf '%s\n' 'test_cases:' > /pb/sum/init.yml \
    && for i in $(seq 1 10); do \
        printf '%s %s\n' "$i" "$((2*i))" > /problems/sum/tests/$i.in; \
        printf '%s\n' "$((3*i))" > /problems/sum/tests/$i.out; \
        cp /problems/sum/tests/$i.in /problems/sum/tests/$i.out /pb/sum/; \
        printf '%s\n' "- {in: $i.in, out: $i.out, points: 1}" >> /pb/sum/init.yml; \
    done \
    && chown -R judge /pb

COPY dmoj.py sandbox.sh /bench/
COPY entrypoint.sh /entrypoint-bench.sh
RUN chmod +x /entrypoint-bench.sh
ENTRYPOINT ["/entrypoint-bench.sh"]
