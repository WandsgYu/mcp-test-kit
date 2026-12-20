# MCP business checks · FAIL

a0dbb178-7ad2-4446-b5b0-696d84173eb2 · 2026-12-20T23:40:30.608Z · 17 ms

Plan SHA-256 `d89dde54d35ada95b1ac2ede80a015c0aa4e68ccbe252e82466d77be9cd2ea5b`

3/9 passed · 6 failed · 0 blocked · 0 errors · 9 calls

Catalog check after step 2 · 2 tools · OK

| Case | Tool | Status | Code | ms | Baseline | Definition |
|---|---|---|---|---:|---|---|
| stock-before | get_stock | FAIL | ASSERTION | 0.67 | — | — |
| stock-end | get_stock | FAIL | ASSERTION | 0.54 | — | — |
| stock-day | get_stock | FAIL | ASSERTION | 0.51 | — | — |
| stock-inactive | get_stock | FAIL | ASSERTION | 0.5 | — | — |
| recent | list_movements | FAIL | ASSERTION | 0.45 | — | — |
| ties | list_movements | FAIL | ASSERTION | 0.88 | — | — |
| other-sku | list_movements | PASS | OK | 0.51 | — | — |
| no-rows | list_movements | PASS | OK | 0.37 | — | — |
| bad-limit | list_movements | PASS | RPC_-32602 | 0.32 | — | — |

## stock-before · get_stock · ASSERTION

Evidence `results[0]` and `steps[3]`

- `cases[0].expect[0]` · `value` · type, equals · observed string

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## stock-end · get_stock · ASSERTION

Evidence `results[1]` and `steps[4]`

- `cases[1].expect[0]` · `value` · type, equals · observed string

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## stock-day · get_stock · ASSERTION

Evidence `results[2]` and `steps[5]`

- `cases[2].expect[0]` · `value` · type, equals · observed string

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## stock-inactive · get_stock · ASSERTION

Evidence `results[3]` and `steps[6]`

- `cases[3].expect[0]` · `value` · type, equals · observed string

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## recent · list_movements · ASSERTION

Evidence `results[4]` and `steps[7]`

- `cases[4].expect[0]` · `ids` · equals, length · array length 3

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## ties · list_movements · ASSERTION

Evidence `results[5]` and `steps[8]`

- `cases[5].expect[0]` · `ids` · equals, length · array length 2

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.
