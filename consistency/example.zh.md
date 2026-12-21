# MCP 返回通道一致性

判定 FAIL · DIFFERENT · MISMATCH

差异 5 项，精度提示 1 项。

先确认权威数据和各通道允许公开的字段，再从同一快照生成两种表示。

| 匿名位置 | 问题 | 文本类型 | 结构化类型 | 来源 |
| --- | --- | --- | --- | --- |
| $.k1 | ARRAY_ORDER | array | array | both |
| $.k2 | STRUCTURED_ONLY | absent | string | structuredContent |
| $.k3 | NUMBER | number | number | both |
| $.k4.k1 | UNIT | string | string | both |
| $.k4.k2 | NUMBER | number | number | both |
| $.k4.k2 | PRECISION | number | number | text |

## 复核建议

- ARRAY_ORDER · 数组成员与重复次数相同，顺序不同。约定稳定的排序键和并列规则。
- STRUCTURED_ONLY · 字段仅见于结构化对象。检查文本投影和可公开字段范围。
- NUMBER · 数值不同。核对聚合范围、取整顺序与舍入规则。
- UNIT · 单位或币种不同。统一单位标识，核对换算时点与换算比例。
- PRECISION · 数字可能超出客户端精度。保留 JSON 原文对照。长编号和精确金额可按契约改用字符串。
