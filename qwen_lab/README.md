# Qwen Code 0.30.9

[Hosted run](https://github.com/WandsgYu/mcp-test-kit/actions/runs/50710971272) · [Field notes](https://mcpservertest.com/en/reports/qwen-code/)

Run `node qwen_lab/verify.mjs` from the kit root. It checks 21 hosted sessions and two sets of seven local observations. Each set includes a list command, a default-permission attempt and five calls against a synthetic inventory fixture. The model endpoint is a script that asks the CLI to search for get_inventory and invoke the resulting tool. The five calls use automatic approval in a temporary, credential-free profile with fixed loopback endpoints. Keep automatic approval confined to this fixture.

- trace records the incoming MCP method names.
- chain records the scripted responses. A call request can be refused by the client before the server receives it.
- sent lists the text value followed by the structured value. received preserves the order of JSON lines in the tool result shown to the model.
- auxiliary records extra requests outside the search and invocation chain. In first.jsonl the initial harness failed its default-permission check because it expected only the main conversation. The revised harness records the additional schema and completion requests separately. The refusal and zero business calls persisted.

The workflow uses disposable GitHub-hosted runners. Local execution requires the pinned package under qwen_lab/node_modules and a compatible macOS sandbox with a system-wide Node installation. Offline verification has no npm dependency.
