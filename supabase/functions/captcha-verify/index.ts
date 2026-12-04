/* =========================================================
   BAILAN ID · Supabase Edge Function：captcha
   ---------------------------------------------------------
   路由：POST /functions/v1/captcha/verify
   用途：後端呼叫 Cloudflare Turnstile / Google reCAPTCHA siteverify
   環境變數：TURNSTILE_SECRET_KEY（turnstile 必填）
             CAPTCHA_PROVIDER（turnstile | recaptcha，預設 turnstile）
             RECAPTCHA_SECRET_KEY（recaptcha 必填）
             CAPTCHA_ALLOWED_HOSTNAMES（逗號分隔，選填）
   ⚠️ secret 只放在這裡，永遠不要進前端。
   ========================================================= */

const TURNSTILE_VERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const RECAPTCHA_VERIFY = "https://www.google.com/recaptcha/api/siteverify";
const ALLOWED_ACTIONS = new Set(["login", "register", "forgot"]);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  // 路徑路由：/captcha-verify/verify
  // 同時相容舊名 /captcha/verify
  const path = new URL(req.url).pathname.replace(/\/+$/, "");
  if (!path.endsWith("/verify")) return json(404, { error: "not_found", path });

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return json(400, { error: "invalid_json" });
  }

  const { token, action } = payload || {};

  if (!token || typeof token !== "string") {
    return json(400, { success: false, error: "missing_token" });
  }
  if (!ALLOWED_ACTIONS.has(action)) {
    return json(400, { success: false, error: "invalid_action" });
  }

  // 取得呼叫者身份（有登入則帶上，用於稽核）
  const authHeader = req.headers.get("Authorization") || "";
  let callerId: string | null = null;
  if (authHeader.startsWith("Bearer ")) {
    try {
      const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
        headers: {
          Authorization: authHeader,
          apikey: Deno.env.get("SUPABASE_ANON_KEY") || "",
        },
      });
      if (r.ok) {
        const user = await r.json();
        callerId = user?.id ?? null;
      }
    } catch {
      /* 身分查不到不影響驗證 */
    }
  }

  const provider = (Deno.env.get("CAPTCHA_PROVIDER") || "turnstile").toLowerCase();
  const isRecaptcha = provider === "recaptcha";
  const verifyUrl = isRecaptcha ? RECAPTCHA_VERIFY : TURNSTILE_VERIFY;
  const secret = isRecaptcha
    ? Deno.env.get("RECAPTCHA_SECRET_KEY")
    : Deno.env.get("TURNSTILE_SECRET_KEY");

  if (!secret) {
    return json(500, { success: false, error: "secret_not_configured", provider });
  }

  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  form.append("remoteip", req.headers.get("x-forwarded-for") || "");
  if (!isRecaptcha) form.append("action", action);

  let upstream: Response;
  try {
    upstream = await fetch(verifyUrl, { method: "POST", body: form });
  } catch {
    return json(502, { success: false, error: "verify_unreachable" });
  }

  const result: any = await upstream.json().catch(() => ({}));
  const ok = result?.success === true;

  if (ok && !isRecaptcha && result.action && result.action !== action) {
    return json(200, { success: false, error: "action_mismatch" });
  }

  const allowed = (Deno.env.get("CAPTCHA_ALLOWED_HOSTNAMES") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (ok && allowed.length && result.hostname && !allowed.includes(result.hostname)) {
    return json(200, { success: false, error: "hostname_not_allowed" });
  }

  return json(200, {
    success: ok,
    action,
    hostname: result?.hostname ?? null,
    cdata: result?.cdata ?? null,
    "error-codes": result?.["error-codes"] ?? [],
    caller: callerId,
  });
});
