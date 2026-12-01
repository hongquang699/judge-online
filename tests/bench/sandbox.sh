#!/bin/bash
# Phần A của benchmark: đo sandbox này và isolate trên cùng chương trình tĩnh, chạy xen kẽ trong container `bench`.
# Mỗi lần chạy in một dòng: <bên> <chương trình> <giờ thực µs> <CPU s từ meta> <cg-mem KB từ meta>
O=/var/lib/jsandbox/900 I=/var/local/lib/isolate/0 W=/tmp/bw
cleanup() { sandbox -b 900 --cleanup; isolate --cg -b 0 --cleanup; rm -rf $W /tmp/mo /tmp/mi; } >/dev/null 2>&1
trap cleanup EXIT
fail() { echo "$*" >&2; exit 1; }

cleanup # box cũ còn sót từ lần trước
sandbox -b 900 --init >/dev/null || fail "không init được box sandbox"
isolate --cg -b 0 --init >/dev/null || fail "không init được box isolate"

mkdir -p $W && cd $W
echo 'int main(){return 0;}' > nop.c
echo '#include <stdio.h>
#include <string.h>
static char b[1<<20];
int main(){memset(b,32,sizeof b);for(int i=0;i<60;i++)fwrite(b,1,sizeof b,stdout);return 0;}' > out60.c
# volatile để trình biên dịch không bỏ phần chạm bộ nhớ
echo '#include <stdlib.h>
int main(){long n=50L<<20;volatile char*p=malloc(n);for(long i=0;i<n;i+=4096)p[i]=1;return 0;}' > mem50.c
for p in nop out60 mem50; do
  gcc -O2 -static -o $p $p.c || fail "gcc $p"
  cp $p $O/box/ && cp $p $I/box/ || fail "chép $p vào box"
done

run() { # <bên> <chương trình>
  local meta t0 t1
  if [ "$1" = ours ]; then
    meta=/tmp/mo; rm -f $meta; t0=${EPOCHREALTIME/[.,]/}
    sandbox -b 900 --meta=$meta --time=5 --mem=262144 --processes=4 --fsize=65536 --stdout=$O/io/o --run -- ./$2 >/dev/null 2>&1
    t1=${EPOCHREALTIME/[.,]/}
  else
    meta=/tmp/mi; rm -f $meta; t0=${EPOCHREALTIME/[.,]/}
    isolate --cg -b 0 -M $meta --cg-mem=262144 -t 5 -w 16 -f 65536 -p4 --stdout=o --run -- ./$2 >/dev/null 2>&1
    t1=${EPOCHREALTIME/[.,]/}
  fi
  grep -qx 'exitcode:0' $meta 2>/dev/null || fail "$1 $2: meta thiếu exitcode:0: $(cat $meta 2>&1 | tr '\n' ' ')"
  [ $((t1 - t0)) -le 5000000 ] || fail "máy ngủ hoặc quá tải, bỏ kết quả"
  echo "$1 $2 $((t1 - t0)) $(sed -n 's/^time://p' $meta) $(sed -n 's/^cg-mem://p' $meta)"
}
pair() { # <chương trình> <lần>: đổi thứ tự mỗi lần
  if [ $(($2 % 2)) = 0 ]; then run ours $1; run isolate $1; else run isolate $1; run ours $1; fi
}

for i in $(seq 1 200); do pair nop $i; done
# isolate giữ cgroup từ --init nên đỉnh bộ nhớ cộng dồn qua các lần chạy: dựng lại box trước mỗi lần.
fresh() { isolate --cg -b 0 --cleanup && isolate --cg -b 0 --init >/dev/null && cp nop out60 mem50 $I/box/ || fail "không dựng lại được box isolate"; }
for p in nop out60 mem50; do for i in 1 2 3 4 5; do fresh; run ours $p | sed 's/ / mem-/'; run isolate $p | sed 's/ / mem-/'; done; done
