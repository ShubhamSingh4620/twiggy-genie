# Twiggy Genie

## Run
`npm install` then `npm start` (Node 20+). Set DATABASE_URL for Postgres.

## Test token
    curl -X POST http://localhost:3000/api/eval/token -H "Content-Type: application/json" -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

MCP endpoint: `/mcp` (Streamable HTTP), header `Authorization: Bearer <token>`.
