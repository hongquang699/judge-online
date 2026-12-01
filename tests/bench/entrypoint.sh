#!/bin/sh
# Chuẩn bị cgroup v2 giống worker/entrypoint.sh, rồi chạy worker.
set -e
CG=/sys/fs/cgroup
# Dời tiến trình sang /init để bật được controller cho con.
mkdir -p $CG/init
for p in $(cat $CG/cgroup.procs); do echo "$p" > $CG/init/cgroup.procs 2>/dev/null || true; done
echo "+cpuset +memory +pids" > $CG/cgroup.subtree_control
mkdir -p $CG/sandbox
echo "+memory +pids" > $CG/sandbox/cgroup.subtree_control
# isolate cần thư mục khóa và cgroup riêng.
mkdir -p /run/isolate/locks $CG/isolate
echo "+memory +pids +cpuset" > $CG/isolate/cgroup.subtree_control
exec /usr/local/bin/worker
