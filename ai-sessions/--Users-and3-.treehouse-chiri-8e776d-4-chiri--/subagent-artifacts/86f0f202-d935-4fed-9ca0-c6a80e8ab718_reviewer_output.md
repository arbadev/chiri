**Round 2 clear.** No remaining concrete blocker found at `2e8a0ff4` against `e2d61f2c`.

**W1 is resolved.** Disconnect aborts ordinary requests after launching the bounded hide flush; reopening installs a fresh signal. The regression test reproduces the old `reconnecting` stall and checks recovery in both directions: B receives `XYZ`, then A receives B’s `!`, **before** the obsolete ACK is released.

Exact-head logs record 20/20 rejoin repetitions, 100/100 isolated cases overall, 42/42 collaboration cases, 1,098/1,098 unit tests, 413/413 browser tests, zero scan hits and a successful build. No dependency change or test weakening found.