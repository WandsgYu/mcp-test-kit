# Acceptance plan review

3 tools, 6 cases and 9 assertions. 4 confirmed findings and 9 suggestions.

C identifies the case and R the assertion within it. Both start at 1. Coverage notes point to the first case for the tool.

## Conflicts and duplicates

- **C1 · R2 · R1** · DUPLICATE_RULE · The same assertion appears twice. Keep one and use the other to check a value or unit.
- **C2 · R2 · R1** · DUPLICATE_RULE · The same assertion appears twice. Keep one and use the other to check a value or unit.
- **C2 · C1** · DUPLICATE_CASE · The tool, arguments and assertions repeat. Keep separate runs for stability testing or use a different sample.
- **C5 · R2 · R1** · CONFLICT · Two assertions cannot hold on one result. Check parent fields, array positions, types and values against the fixture.

## Review suggestions

- **C1** · TYPE_ONLY · Only types are checked. Add an exact reference value or justified lower and upper bounds.
- **C2** · TYPE_ONLY · Only types are checked. Add an exact reference value or justified lower and upper bounds.
- **C4** · ONE_SIDED · Only one side of each numeric range is bounded. Add the other bound where justified or compare with a reference value.
- **C4 · R1 · C3 · R1** · SAMPLE_CONFLICT · Identical inputs expect incompatible outcomes for a single result. Pin time, identity and data version before reconciling them.
- **C6** · CONTEXT_ONLY · Only context such as unit, date or source is checked. Add a reading or record check if the business result is in scope.
- **C6** · SUBSTRING_ONLY · Only substrings and types are checked. Test negated phrases and lookalikes. Prefer an exact structured status.
- **C6 · C1** · REPEATED_CALL · The same input is checked in separate calls. Combine assertions if one snapshot suffices to reduce requests.
- **C5** · NO_NEGATIVE · Only success cases are covered. If the API specifies an error code, try an invalid input in a separate test environment.
- **C5** · CHECK_BOUNDARY · A numeric argument uses only one value. Consult its schema and add checks at the permitted lower and upper limits.

Offline plan analysis. Interpret coverage against the business contract.
