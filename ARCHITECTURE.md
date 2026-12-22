# Architecture

One Node/TypeScript service (Express) on Render with Postgres on Neon.

    Browser (public/index.html) -> /api/chat -> agent.ts -> LLM
                                                   | MCP (in memory)
    Claude / Cursor / Inspector -> /mcp --------> mcp.ts -> commerce.ts -> Postgres
    REST clients                -> /api/* --------------------^

## Decisions
- **One rule set.** MCP, REST and the agent all go through `commerce.ts`, so guardrails cannot be skipped.
- **Allergen and diet** checks live in `blockReason`, applied on search, menu, add, preview and order.
- **Confirmation id** is stored in the database: single use, 5 minute expiry, tied to the user and exact cart.
- **The Genie model has no `place_order` tool.** Code places the order when the user replies yes to a preview, and asks twice above ₹2,000.
- **Prompt injection:** restaurant descriptions are never returned by any tool.
- **Order simulator:** status is computed from elapsed time, so restarts do not lose progress.
- **ETA:** prep time + straight-line distance at 25 km/h, from the city centre if the user has no coordinates.

## Data
restaurants, dishes, users (scrypt password hashes), tokens (SHA-256 hashes), cart_items, confirmations, orders.

## Known limits
- External MCP clients set `confirm_high_value` themselves; the server cannot prove a human agreed.
- Chat memory and the catalogue cache are in process memory.
- Tokens do not expire. `/api/eval/token` is open because the test contract requires it.
- Opening hours are enforced only with `ENFORCE_HOURS=true`; `is_open` is always enforced.
