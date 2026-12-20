# Client checks on one plan

Plan SHA-256 acbbdbd21ffbc27955ee9852ed7f4cbffb27a92bafd4603f5ee92d08892972d7

Upstream protocol 2025-11-25

Both passed 0 / 3 cases. Visibility differences 1, server failures 3, client failures 3, format issues 1. Categories may overlap.

| Client | Start UTC | Pages read / available | Calls | Passed | Total ms |
| --- | --- | --- | --- | --- | --- |
| Pi 1.10.0 | 2026-12-20T22:59:47.701Z | 2 / 2 | 3 | 0 | 4547 |
| WorkBuddy Code CLI 2.191.3 | 2026-12-20T22:59:52.249Z | 1 / 2 | 2 | 0 | 6336 |

Server and client-return checks are separate. Numbers in parentheses refer to failed assertions, starting at 1.

| Case | Pi server | Pi return | WorkBuddy server | WorkBuddy return |
| --- | --- | --- | --- | --- |
| 1 | ASSERTION (1) | ASSERTION (1) | ASSERTION (1) | ASSERTION (1) |
| 2 | ASSERTION (1) | ASSERTION (1) | ASSERTION (1) | CLIENT_FORMAT |
| 3 | ASSERTION (1) | ASSERTION (1) | No call | Tool hidden |

## Follow-up checks

- Case 3 · Only one client declared the tool. Check page counts, name mapping and exposure settings.
- Cases 1, 2, 3 · A server result failed. Check the numbered assertions against the fixture.
- Cases 1, 2, 3 · A client return failed. Compare the corresponding server assertions.
- Case 2 · A single result could not be evaluated. Inspect error messages and content blocks.
- Case 2 · Client assessments differ. Check text parsing and output contracts.

A fixed script drove the CLIs. Times include isolated startup. The digest aligns inputs. Verify report provenance independently.
