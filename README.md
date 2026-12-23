# Twiggy Genie
Food ordering over MCP, with a chat agent. Live: https://twiggy-genie-24en.onrender.com

## Run
`npm install`, set `LLM_API_KEY` (Gemini), then `npm start` (Node 20+).
Optional: `DATABASE_URL` (Postgres), `LLM_MODEL`, `LLM_BASE_URL`, `SIM_STEP_SECONDS`.

## MCP
Endpoint `/mcp` (Streamable HTTP), header `Authorization: Bearer <token>`. Get a test token:

    curl -X POST https://twiggy-genie-24en.onrender.com/api/eval/token -H "Content-Type: application/json" -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

## Test and evaluate
With the server running: `npm test`, `npm run eval` (set `BASE_URL` to target another server).

## Eval results

Run 2026-12-23T06:11:59.580Z against http://localhost:3000

| Metric | Result |
|---|---|
| Intents run | 25 |
| Task success | 23/25 |
| Constraint violations | 0 |
| Average tool calls | 2.5 |
| Average latency (first reply) | 5.5 s |
| Average tokens | 4774.8 |
| Cost per intent | $0 billed (free tier) |

- #9 "jain food, gluten free": nothing added to cart
- #23 "jain food, gluten free": nothing added to cart
