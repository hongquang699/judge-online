FROM rust:1-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo test --release --locked && cargo build --release --locked \
    && cp target/release/judge-worker /worker && cp target/release/sandbox /sandbox

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends gcc g++ fp-compiler python3 ca-certificates \
    && rm -rf /var/lib/apt/lists/*     && ln -s /usr/lib/x86_64-linux-gnu/fpc/$(ls /usr/lib/x86_64-linux-gnu/fpc | head -1) /usr/local/fpc
# /usr/local/fpc: Free Pascal không qua /etc/alternatives và /etc/fpc.cfg (sandbox không có /etc).
# JDK Temurin tự chứa (conf nằm trong thư mục JDK, không cần /etc — sandbox không mount /etc).
COPY --from=eclipse-temurin:21-jdk /opt/java/openjdk /usr/local/jdk
ADD --checksum=sha256:70683174e7e4d99a5ee46d47aa4fa2d12fc85631443181a12a2e5023152397f0 https://raw.githubusercontent.com/MikeMirzayanov/testlib/4f3df1d02ff0d5c8c29195b3c7dbec6db45118df/testlib.h /opt/testlib/testlib.h
# Tăng tốc biên dịch: PCH cho bits/stdc++.h và kho lớp cho javac. Cờ đọc từ languages.rs vì lệch cờ là GCC/JVM bỏ qua âm thầm;
# hai lệnh grep -q làm build dừng nếu không dùng được.
RUN --mount=type=bind,source=src/languages.rs,target=/languages.rs set -e; mkdir /t; cd /t; \
    cmd() { sed -n "s/^const $1:.*&\[\"\(.*\)\"\];.*/\1/p" /languages.rs | sed 's/", "/ /g'; }; \
    CXX="$(cmd CPP_COMPILE | sed 's/ -o main main.cpp$//')"; JAVAC="$(cmd JAVA_COMPILE)"; \
    H=$(echo /usr/include/x86_64-linux-gnu/c++/*/bits/stdc++.h); $CXX -x c++-header -o "$H.gch" "$H"; \
    echo '#include <bits/stdc++.h>' > a.cpp; $CXX -H -c a.cpp 2>&1 | grep -q '^! .*stdc++.h.gch'; \
    echo 'import java.util.*;import java.util.stream.*;import java.io.*;public class Main{record P(int a,long b){}static <T extends Comparable<T>> T mx(List<T> l){return Collections.max(l);}public static void main(String[] z)throws IOException{Scanner s=new Scanner(System.in);var r=new BufferedReader(new InputStreamReader(System.in));Map<String,List<Integer>> m=new TreeMap<>();for(int i=0;i<3;i++)m.computeIfAbsent("k"+i,k->new ArrayList<>()).add(i);PriorityQueue<P> q=new PriorityQueue<>((x,y)->Long.compare(x.b(),y.b()));q.add(new P(1,2L));System.out.println(m.values().stream().flatMap(List::stream).map(x->x*2).collect(Collectors.toList())+""+mx(List.of(1,2))+switch(q.size()){case 1->"a";default->"b";});}}' > Main.java; \
    $(echo "$JAVAC" | sed 's/SharedArchiveFile=/ArchiveClassesAtExit=/') -J-Xlog:disable; \
    $(echo "$JAVAC" | sed 's/javac /javac -J-Xlog:class+load /') > log; grep -q 'com.sun.tools.javac.*source: shared objects file (top)' log; \
    cd /; rm -r /t
COPY --from=build /worker /usr/local/bin/worker
COPY --from=build /sandbox /usr/local/bin/sandbox
COPY entrypoint.sh /entrypoint.sh
# Phiên bản để máy chấm phụ biết mình có giống máy chủ không (worker, sandbox và các trình biên dịch).
RUN chmod +x /entrypoint.sh && { sha256sum /usr/local/bin/worker /usr/local/bin/sandbox; g++ --version; python3 --version; /usr/local/fpc/ppcx64 -iV; cat /usr/local/jdk/release; } | sha256sum | cut -c1-16 > /etc/judge-version
ENTRYPOINT ["/entrypoint.sh"]
