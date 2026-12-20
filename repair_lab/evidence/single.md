# MCP business checks · PASS

08e732a9-a0d3-41f0-a1ee-3d00971f8dbd · 2026-12-20T23:45:41.735Z · 19 ms

Plan SHA-256 `d89dde54d35ada95b1ac2ede80a015c0aa4e68ccbe252e82466d77be9cd2ea5b`

9/9 passed · 0 failed · 0 blocked · 0 errors · 9 calls

Catalog check after step 2 · 2 tools · OK

Baseline `a0dbb178-7ad2-4446-b5b0-696d84173eb2`

| Case | Tool | Status | Code | ms | Baseline | Definition |
|---|---|---|---|---:|---|---|
| stock-before | get_stock | PASS | OK | 0.9 | RECOVERED | same |
| stock-end | get_stock | PASS | OK | 0.77 | RECOVERED | same |
| stock-day | get_stock | PASS | OK | 0.6 | RECOVERED | same |
| stock-inactive | get_stock | PASS | OK | 0.58 | RECOVERED | same |
| recent | list_movements | PASS | OK | 1.01 | RECOVERED | same |
| ties | list_movements | PASS | OK | 0.53 | RECOVERED | same |
| other-sku | list_movements | PASS | OK | 0.55 | UNCHANGED | same |
| no-rows | list_movements | PASS | OK | 0.36 | UNCHANGED | same |
| bad-limit | list_movements | PASS | RPC_-32602 | 0.31 | UNCHANGED | same |
