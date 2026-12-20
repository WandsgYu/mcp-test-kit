# MCP business checks · PASS

aa234388-b8ca-46f7-9a9f-552430c6592f · 2026-12-20T23:41:20.025Z · 17 ms

Plan SHA-256 `d89dde54d35ada95b1ac2ede80a015c0aa4e68ccbe252e82466d77be9cd2ea5b`

9/9 passed · 0 failed · 0 blocked · 0 errors · 9 calls

Catalog check after step 2 · 2 tools · OK

Baseline `a0dbb178-7ad2-4446-b5b0-696d84173eb2`

| Case | Tool | Status | Code | ms | Baseline | Definition |
|---|---|---|---|---:|---|---|
| stock-before | get_stock | PASS | OK | 0.76 | RECOVERED | same |
| stock-end | get_stock | PASS | OK | 0.57 | RECOVERED | same |
| stock-day | get_stock | PASS | OK | 0.48 | RECOVERED | same |
| stock-inactive | get_stock | PASS | OK | 0.43 | RECOVERED | same |
| recent | list_movements | PASS | OK | 0.4 | RECOVERED | same |
| ties | list_movements | PASS | OK | 0.83 | RECOVERED | same |
| other-sku | list_movements | PASS | OK | 0.53 | UNCHANGED | same |
| no-rows | list_movements | PASS | OK | 0.37 | UNCHANGED | same |
| bad-limit | list_movements | PASS | RPC_-32602 | 0.34 | UNCHANGED | same |
