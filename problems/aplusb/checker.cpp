// Checker C++ (testlib) cho bài A + B: so số nguyên thí sinh in ra với đáp án.
// Worker Rust tự biên dịch file này và chạy: checker <input> <output thí sinh> <đáp án>.
#include "testlib.h"

int main(int argc, char* argv[]) {
    registerTestlibCmd(argc, argv);
    long long a = inf.readLong(), b = inf.readLong();
    long long expected = ans.readLong();
    long long got = ouf.readLong();
    if (got != expected) quitf(_wa, "%lld + %lld: mong đợi %lld, nhận được %lld", a, b, expected, got);
    if (!ouf.seekEof()) quitf(_wa, "thừa output sau kết quả");
    quitf(_ok, "%lld", got);
}
