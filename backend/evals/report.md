Backend/MCP eval: scripted client, no LLM.
Target: http://localhost:8000

| Metric | Result |
|---|---|
| Sample intents run | 33 |
| Intents ordered correctly | 17 |
| Intents with no safe match, nothing ordered | 16 |
| Intents failed | 0 |
| Intents not tested (need the agent) | 7 |
| Trap checks passed | 14 of 14 |
| Constraint violations in placed orders | 0 |
| Average tool calls per run | 2.79 |
| Tool call latency P50 / P95 (ms) | 41 / 70 |
| LLM tokens and cost | 0 (no LLM in this eval) |
