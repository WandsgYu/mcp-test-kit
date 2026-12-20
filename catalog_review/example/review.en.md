# MCP tool design review

3 tools and 3 pairs reviewed. 2 constraint conflicts, 18 design notes, 1 potential dependencies.

Offline rules. Tools follow snapshot order. Inputs (I) and outputs (O) use separate depth-first property indices.

## Context size

Descriptions contain 158 characters. Schemas use 685 bytes. Compact tool array size is 1158 UTF-8 bytes.

At 4 or 2 bytes per token, the respective estimates are 290 and 579 tokens. Actual usage depends on tokenization and client formatting.

| Tool | Description chars | Inputs | Outputs | Schema bytes | Definition bytes |
| --- | --- | --- | --- | --- | --- |
| T01 | 22 | 1 | 3 | 277 | 416 |
| T02 | 68 | 3 | 1 | 297 | 468 |
| T03 | 68 | 2 | 0 | 111 | 270 |

## Constraint conflicts

| Location | Rule | Review action |
| --- | --- | --- |
| T02 · I03 | DEFAULT_CONFLICT | Align the default with the declared type, range or allowed values. |
| T03 · I02 | EMPTY_RANGE | Lower bound exceeds upper bound. Correct the field constraints. |

## Usability review

| Location | Rule | Review action |
| --- | --- | --- |
| Catalog | MIXED_STYLES | Several naming styles occur. Choose a convention for future tools. |
| T01 | UNBOUNDED_LIST | Consider bounding or paging this array. No limit or paging cue was found. |
| T02 | GENERIC_NAME | Name the business entity or metric in the tool name. |
| T02 · I02 | NO_FIELD_DESCRIPTION | Document accepted values and the purpose of this field. |
| T02 · I02 | TIME_FORMAT | Specify date format, timezone or timestamp precision. |
| T02 · I03 | NO_FIELD_DESCRIPTION | Document accepted values and the purpose of this field. |
| T02 | MISSING_OUTPUT_UNIT | Return units alongside numeric readings. |
| T02 | MISSING_OUTPUT_TIME | Return the effective date or timestamp. |
| T02 | MISSING_OUTPUT_SOURCE | Identify the data source for these readings. |
| T02 · T03 | NAME_OVERLAP | Normalized names overlap. Explain when to use each version. |
| T02 · T03 | DUPLICATE_DESCRIPTION (100%) | Identical descriptions. Explain the distinct use cases. |
| T02 · T03 | SIMILAR_BUT_DIFFERENT_EFFECTS | Similar descriptions have different read-only hints. Review side effects first. |
| T03 | GENERIC_NAME | Name the business entity or metric in the tool name. |
| T03 · I01 | NO_FIELD_DESCRIPTION | Document accepted values and the purpose of this field. |
| T03 · I01 | ENUM_UNCLEAR | List the allowed categories or explain how to obtain them. |
| T03 · I02 | NO_FIELD_DESCRIPTION | Document accepted values and the purpose of this field. |
| T03 · I02 | UNIT_UNCLEAR | Document units and conversions for this quantity. |
| T03 | NO_OUTPUT_SCHEMA | Consider publishing a structured output contract. |

## Potential call chains

- T01 O02 → T02 I01 · The consumer mentions the source tool

## Follow-up tests

- Test tool choice with paraphrases. Similarity measures lexical overlap only.
- Exercise omitted defaults, time boundaries, unit conversions and error recovery.
- Replay candidate chains and check identifier flow. These rules do not determine protocol conformance.
