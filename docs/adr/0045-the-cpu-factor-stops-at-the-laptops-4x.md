---
status: accepted
---

# The CPU factor stops at the laptop's 4x

`tests/lhci/calibrate.mjs` scores the runner with Lighthouse's benchmark, and Lighthouse slows its CPU by the factor that makes it the phone the rows mean: the score over 750, to a tenth, and never under 1x (the old repo's ADR-128). From lesson 44 the factor is also never over 4x, the factor the rows were set at on a laptop that scores about 3,000. `slowdownFor` in `tests/lhci/budgets.cjs` gives it, and this amends ADR 0026. The owner chose this on 30 November 2026.

## Why

GitHub runs the check on runners of different speeds: over the 18 attempts since lesson 32 they scored 1,421 to 4,437. TBT went past its 200 ms line on two attempts only, at 5.7x and 5.9x, on the two runners that scored 4,239 and 4,437. There the shop read 172 to 400 ms. On the owner's Mac, which scores about 3,000, the shop at 5.9x read 54 to 92 ms. So on those runners the benchmark promises more speed than the page's own work gets, and the factor slows them past the phone.

4x is also Lighthouse's own default. Its docs say that 4x moves a high-end desktop into the mid-tier mobile bracket.

## Considered options

- Stop at 4x, chosen.
- Keep the calibration as it was.

## Consequences

- A runner faster than the laptop is measured as the laptop slowed 4x. On the fastest runner seen, that is a phone about half again as fast as the rows mean. Bytes, images, fonts and layout shift don't depend on the factor.
- The cap doesn't explain every TBT failure. Pull request 113's first attempt failed the piece's TBT at 3.6x (258 and 264 ms), on a runner that scored 2,665. Lesson 44's Issue keeps it.
- `calibrate.mjs` prints the factor, and that it never goes over 4x.
