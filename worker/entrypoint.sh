#!/bin/sh
# Chuẩn bị cgroup v2 cho sandbox (container chạy privileged, có cgroup namespace riêng).
set -e
CG=/sys/fs/cgroup
# cgroup v2 không cho bật controller cho con khi cgroup gốc còn tiến trình: dời hết sang /init.
mkdir -p $CG/init
for p in $(cat $CG/cgroup.procs); do echo "$p" > $CG/init/cgroup.procs 2>/dev/null || true; done
echo "+cpuset +memory +pids" > $CG/cgroup.subtree_control
mkdir -p $CG/sandbox
echo "+memory +pids" > $CG/sandbox/cgroup.subtree_control
exec /usr/local/bin/worker
