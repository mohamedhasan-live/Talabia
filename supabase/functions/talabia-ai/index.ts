// رشيد on the web (1.7.132, phase 2): a relay between the web page and the AI services, so their keys never reach a browser.
//
// The page (src/web/desktop-web.js) runs the desktop's own ai.js; each request ai.js would send to a service is sent here
// instead, without its key. This function:
//   - answers only a signed-in account that is a member of the shop (the same check as the app: rpc talabia_me),
//   - forwards only to the services below, only over https, only to that service's own host,
//   - adds that service's key from this project's secrets (TALABIA_<SERVICE>_KEY), and returns the answer as it comes
//     (streamed), with the limit headers ai.js reads (retry-after, x-ratelimit-*).
// GET lists the services that have a key here (no key is ever returned).
//
// Deploy and keys: tools/enable-web-ai.ps1 (the owner runs it once; the keys go from the desktop's encrypted store to the
// project's secrets, never shown on screen).

const SERVICES: Record<string, { host: string; env: string }> = {
  gemini: { host: "generativelanguage.googleapis.com", env: "TALABIA_GEMINI_KEY" },
  groq: { host: "api.groq.com", env: "TALABIA_GROQ_KEY" },
  openrouter: { host: "openrouter.ai", env: "TALABIA_OPENROUTER_KEY" },
  github: { host: "models.github.ai", env: "TALABIA_GITHUB_KEY" },
  openai: { host: "api.openai.com", env: "TALABIA_OPENAI_KEY" },
};
const PASS_BACK = ["content-type", "retry-after", "x-ratelimit-limit-tokens", "x-ratelimit-remaining-tokens", "x-ratelimit-reset-tokens",
  "x-ratelimit-limit-requests", "x-ratelimit-remaining-requests", "x-ratelimit-reset-requests"];
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Expose-Headers": PASS_BACK.join(", "),
};
const json = (status: number, o: unknown) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const MAX_BODY = 400_000;
// a member's answer is kept a minute per token (each of رشيد's steps would otherwise ask the database again)
const MEMBERS = new Map<string, number>();

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const auth = req.headers.get("Authorization") || "";
  if (!/^Bearer\s+\S+/.test(auth)) return json(401, { error: "signin" });
  // a member of the shop, as the app itself asks
  const base = Deno.env.get("SUPABASE_URL") || "", anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!((MEMBERS.get(auth) || 0) > Date.now())) {
    let me: { member?: boolean } | null = null;
    try {
      const r = await fetch(base + "/rest/v1/rpc/talabia_me", { method: "POST", headers: { apikey: anon, Authorization: auth, "Content-Type": "application/json" }, body: "{}" });
      me = r.ok ? await r.json() : null;
    } catch (_e) { me = null; }
    if (!me || me.member !== true) return json(403, { error: "not a member" });
    if (MEMBERS.size > 500) MEMBERS.clear();
    MEMBERS.set(auth, Date.now() + 60_000);
  }

  if (req.method === "GET") return json(200, { ok: true, providers: Object.keys(SERVICES).filter((p) => !!Deno.env.get(SERVICES[p].env)) });
  if (req.method !== "POST") return json(405, { error: "method" });

  const raw = await req.text();
  if (raw.length > MAX_BODY) return json(413, { error: { message: "too large" } });
  let o: { provider?: string; url?: string; method?: string; headers?: Record<string, string>; body?: string | null };
  try { o = JSON.parse(raw); } catch (_e) { return json(400, { error: { message: "bad request" } }); }
  const s = SERVICES[String(o.provider || "")];
  if (!s) return json(400, { error: { message: "unknown service" } });
  const key = Deno.env.get(s.env);
  if (!key) return json(401, { error: { message: "no key for this service on the web" } });
  let u: URL;
  try { u = new URL(String(o.url || "")); } catch (_e) { return json(400, { error: { message: "bad address" } }); }
  if (u.protocol !== "https:" || u.host !== s.host) return json(400, { error: { message: "address not allowed" } });
  const method = o.method === "GET" ? "GET" : "POST";
  const headers: Record<string, string> = { Authorization: "Bearer " + key };
  const h = o.headers || {};
  for (const k of Object.keys(h)) if (/^(content-type|accept)$/i.test(k)) headers[k] = String(h[k]);
  let res: Response;
  try { res = await fetch(u.toString(), { method, headers, body: method === "POST" ? (o.body ?? null) : undefined }); }
  catch (_e) { return json(502, { error: { message: "the service could not be reached" } }); }
  const out: Record<string, string> = { ...CORS };
  for (const k of PASS_BACK) { const v = res.headers.get(k); if (v) out[k] = v; }
  return new Response(res.body, { status: res.status, headers: out });
});
