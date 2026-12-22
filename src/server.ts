import express from "express";
import { randomBytes, randomUUID, scryptSync, createHash, timingSafeEqual } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { init, q } from "./db";
import { loadCatalog } from "./commerce";
import { buildMcp } from "./mcp";
import { api } from "./api";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const hashPw = (pw: string, salt = randomBytes(16).toString("hex")) => `${salt}:${scryptSync(pw, salt, 32).toString("hex")}`;
const Profile = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]), allergens: z.array(z.string()).default([]),
  city: z.string().optional(), budget: z.number().int().positive().default(500),
  address: z.string().optional(), lat: z.number().optional(), lng: z.number().optional()
});
const Login = z.object({ email: z.string().email(), password: z.string().min(8) });

async function createUser(p: z.infer<typeof Profile>, email: string, password: string) {
  const [u] = await q("insert into users(email,password,address,lat,lng,city,diet,allergens,budget) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id",
    [email, password, p.address ?? null, p.lat ?? null, p.lng ?? null, p.city ?? null, p.diet, p.allergens, p.budget]);
  return u.id as number;
}
async function issueToken(userId: number) {
  const token = randomBytes(32).toString("hex");
  await q("insert into tokens values($1,$2)", [sha(token), userId]);
  return { token };
}

const app = express();
app.use(express.json());

app.post("/api/signup", async (req, res) => {
  const { email, password } = Login.parse(req.body);
  res.json(await issueToken(await createUser(Profile.parse(req.body), email, hashPw(password))));
});
app.post("/api/login", async (req, res) => {
  const { email, password } = Login.parse(req.body);
  const [u] = await q("select * from users where email=$1", [email]);
  if (!u || !timingSafeEqual(Buffer.from(u.password), Buffer.from(hashPw(password, u.password.split(":")[0])))) return void res.status(401).json({ error: "Wrong email or password" });
  res.json(await issueToken(u.id));
});
app.post("/api/eval/token", async (req, res) => {
  res.json(await issueToken(await createUser(Profile.parse(req.body), `eval-${randomUUID()}@test.local`, "-")));
});

app.get("/health", (_req, res) => void res.send("ok"));
app.use(express.static("public"));

app.all("/mcp", async (req, res) => {
  const token = req.headers.authorization?.replace(/^Bearer /i, "") ?? "";
  const [u] = await q("select u.* from users u join tokens t on t.user_id=u.id where t.hash=$1", [sha(token)]);
  if (!u) return void res.status(401).json({ error: "Missing or invalid bearer token" });
  if (req.method !== "POST") return void res.status(405).end(); // stateless server
  const server = buildMcp(u);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});
app.use("/api", api);
app.use((e: any, _req: any, res: any, _next: any) => res.status(400).json({ error: e.message }));

await init();
await loadCatalog();
app.listen(Number(process.env.PORT ?? 3000), () => console.log("Twiggy running"));
