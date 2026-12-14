// Ngôn ngữ hỗ trợ. Worker Rust có bảng tương ứng trong worker/src/languages.rs.
// timeFactor: hệ số nhân giới hạn thời gian (worker Rust dùng cùng giá trị).
export type Lang = { name: string; file: string; compile: [string, string[]] | null; run: [string | null, string[]]; timeFactor?: number };

const EXT = new Map(Object.entries({ cpp: 'cpp', cc: 'cpp', cxx: 'cpp', c: 'c', pas: 'pas', pp: 'pas', py: 'py', java: 'java' }));
export const langOfFile = (name: string): string | undefined => EXT.get(/\.([a-z]+)$/i.exec(name)?.[1].toLowerCase() ?? '');

export const LANGS: Record<string, Lang> = {
  cpp: { name: 'C++17', file: 'main.cpp', compile: ['g++', ['-O2', '-std=c++17', '-o', 'main.exe', 'main.cpp']], run: [null, []] },
  c: { name: 'C11', file: 'main.c', compile: ['gcc', ['-O2', '-std=c11', '-o', 'main.exe', 'main.c', '-lm']], run: [null, []] },
  pas: { name: 'Pascal (FPC)', file: 'main.pas', compile: ['fpc', ['-O2', '-XS', '-omain.exe', 'main.pas']], run: [null, []] },
  py: { name: 'Python 3', file: 'main.py', compile: null, run: ['python', ['main.py']] },
  java: { name: 'Java 21', file: 'Main.java', compile: ['javac', ['-encoding', 'UTF-8', 'Main.java']], run: ['java', ['-cp', '.', 'Main']], timeFactor: 2 },
};
