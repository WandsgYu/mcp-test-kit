# MCP business checks · FAIL

e05874cb-5a61-4940-a072-11cd17525e59 · 2026-12-20T23:40:30.626Z · 8 ms

Plan SHA-256 `cebb20e45c949708819f164bfb246289f874388b0d97287e7298d5efc04a4bdc`

3/20 passed · 17 failed · 0 blocked · 0 errors · 20 calls

Catalog check after step 2 · 2 tools · OK

| Case | Tool | Status | Code | ms | Baseline | Definition |
|---|---|---|---|---:|---|---|
| balance-18 | get_stock | FAIL | ASSERTION | 0.34 | — | — |
| rows-18-1 | list_movements | PASS | OK | 0.33 | — | — |
| rows-18-3 | list_movements | PASS | OK | 0.32 | — | — |
| rows-18-20 | list_movements | PASS | OK | 0.54 | — | — |
| balance-19 | get_stock | FAIL | ASSERTION | 0.23 | — | — |
| rows-19-1 | list_movements | FAIL | ASSERTION | 0.22 | — | — |
| rows-19-3 | list_movements | FAIL | ASSERTION | 0.26 | — | — |
| rows-19-20 | list_movements | FAIL | ASSERTION | 0.28 | — | — |
| balance-20 | get_stock | FAIL | ASSERTION | 0.25 | — | — |
| rows-20-1 | list_movements | FAIL | ASSERTION | 0.26 | — | — |
| rows-20-3 | list_movements | FAIL | ASSERTION | 0.25 | — | — |
| rows-20-20 | list_movements | FAIL | ASSERTION | 0.26 | — | — |
| balance-21 | get_stock | FAIL | ASSERTION | 0.24 | — | — |
| rows-21-1 | list_movements | FAIL | ASSERTION | 0.24 | — | — |
| rows-21-3 | list_movements | FAIL | ASSERTION | 0.24 | — | — |
| rows-21-20 | list_movements | FAIL | ASSERTION | 0.22 | — | — |
| balance-22 | get_stock | FAIL | ASSERTION | 0.23 | — | — |
| rows-22-1 | list_movements | FAIL | ASSERTION | 0.26 | — | — |
| rows-22-3 | list_movements | FAIL | ASSERTION | 0.23 | — | — |
| rows-22-20 | list_movements | FAIL | ASSERTION | 0.22 | — | — |

## balance-18 · get_stock · ASSERTION

Evidence `results[0]` and `steps[3]`

- `cases[0].expect[0]` · `value` · type, equals · observed string

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## balance-19 · get_stock · ASSERTION

Evidence `results[4]` and `steps[7]`

- `cases[4].expect[0]` · `value` · type, equals · observed string

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## rows-19-1 · list_movements · ASSERTION

Evidence `results[5]` and `steps[8]`

- `cases[5].expect[0]` · `ids` · equals · array length 0

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## rows-19-3 · list_movements · ASSERTION

Evidence `results[6]` and `steps[9]`

- `cases[6].expect[0]` · `ids` · equals · array length 0

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## rows-19-20 · list_movements · ASSERTION

Evidence `results[7]` and `steps[10]`

- `cases[7].expect[0]` · `ids` · equals · array length 0

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## balance-20 · get_stock · ASSERTION

Evidence `results[8]` and `steps[11]`

- `cases[8].expect[0]` · `value` · type, equals · observed string

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## rows-20-1 · list_movements · ASSERTION

Evidence `results[9]` and `steps[12]`

- `cases[9].expect[0]` · `ids` · equals · array length 1

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## rows-20-3 · list_movements · ASSERTION

Evidence `results[10]` and `steps[13]`

- `cases[10].expect[0]` · `ids` · equals · array length 1

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## rows-20-20 · list_movements · ASSERTION

Evidence `results[11]` and `steps[14]`

- `cases[11].expect[0]` · `ids` · equals · array length 1

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## balance-21 · get_stock · ASSERTION

Evidence `results[12]` and `steps[15]`

- `cases[12].expect[0]` · `value` · type, equals · observed string

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## rows-21-1 · list_movements · ASSERTION

Evidence `results[13]` and `steps[16]`

- `cases[13].expect[0]` · `ids` · equals · array length 1

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## rows-21-3 · list_movements · ASSERTION

Evidence `results[14]` and `steps[17]`

- `cases[14].expect[0]` · `ids` · equals · array length 3

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## rows-21-20 · list_movements · ASSERTION

Evidence `results[15]` and `steps[18]`

- `cases[15].expect[0]` · `ids` · equals · array length 3

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## balance-22 · get_stock · ASSERTION

Evidence `results[16]` and `steps[19]`

- `cases[16].expect[0]` · `value` · type, equals · observed string

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## rows-22-1 · list_movements · ASSERTION

Evidence `results[17]` and `steps[20]`

- `cases[17].expect[0]` · `ids` · equals · array length 1

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## rows-22-3 · list_movements · ASSERTION

Evidence `results[18]` and `steps[21]`

- `cases[18].expect[0]` · `ids` · equals · array length 3

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.

## rows-22-20 · list_movements · ASSERTION

Evidence `results[19]` and `steps[22]`

- `cases[19].expect[0]` · `ids` · equals · array length 6

Compare the failing paths with the private plan. Preserve unit, type and array order. Add a regression case for every mismatch.
