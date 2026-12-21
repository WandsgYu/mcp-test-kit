# MCP result consistency

Gate FAIL · DIFFERENT · MISMATCH

Differences 5 · Precision warnings 1

Confirm the authoritative data and disclosure scope, then generate both representations from one snapshot.

| Location | Issue | Text type | Structured type | Source |
| --- | --- | --- | --- | --- |
| $.k1 | ARRAY_ORDER | array | array | both |
| $.k2 | STRUCTURED_ONLY | absent | string | structuredContent |
| $.k3 | NUMBER | number | number | both |
| $.k4.k1 | UNIT | string | string | both |
| $.k4.k2 | NUMBER | number | number | both |
| $.k4.k2 | PRECISION | number | number | text |

## Follow-up checks

- ARRAY_ORDER · Array members and multiplicities match but order differs. Define stable sort keys and tie breakers.
- STRUCTURED_ONLY · A field appears only in structured content. Check text projection and disclosure rules.
- NUMBER · Numeric values differ. Check aggregation scope and rounding order.
- UNIT · Units or currencies differ. Align labels and verify the conversion time and ratio.
- PRECISION · Client number conversion may lose precision. Compare raw JSON and consider strings for exact IDs or amounts.
