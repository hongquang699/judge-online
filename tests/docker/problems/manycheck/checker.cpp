#include "testlib.h"

int main(int argc, char* argv[]) {
    registerTestlibCmd(argc, argv);
    long long want = ans.readLong(), got = ouf.readLong();
    if (got == -999) quitf(_fail, "loi checker");
    if (got != want) quitf(_wa, "mong doi %lld, nhan %lld", want, got);
    quitf(_ok, "%lld", got);
}
