import crypto from "crypto";
import express, { NextFunction, Request, Response, Express } from "express";

/**
 * Đăng nhập bằng tài khoản Google của trường (OAuth 2.0 + OpenID Connect, có PKCE).
 * Phiên đăng nhập nằm trong cookie đã ký HMAC, máy chủ không lưu dữ liệu người dùng.
 *
 * Biến môi trường: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SESSION_SECRET, APP_URL,
 * ALLOWED_EMAIL_DOMAINS (mặc định kbis.edu.vn, gồm cả tên miền con).
 */
export interface SessionUser {
  email: string;
  name: string;
  picture?: string;
}

const SESSION_COOKIE = "kbis_exam_session";
const FLOW_COOKIE = "kbis_exam_oauth";
const SESSION_SECONDS = 7 * 24 * 3600;
const FLOW_SECONDS = 10 * 60;

const b64 = (data: Buffer | string) => Buffer.from(data).toString("base64url");

export function isAllowedEmail(email: string, domains: string[]): boolean {
  const m = /^[^\s@]+@([^\s@]+)$/.exec(String(email || "").trim().toLowerCase());
  return !!m && domains.some((d) => m[1] === d || m[1].endsWith(`.${d}`));
}

export function sign(payload: object, secret: string, seconds: number, now = Date.now()): string {
  const body = b64(JSON.stringify({ ...payload, exp: Math.floor(now / 1000) + seconds }));
  return `${body}.${crypto.createHmac("sha256", secret).update(body).digest("base64url")}`;
}

export function verify<T>(token: string | undefined, secret: string, now = Date.now()): T | null {
  const [body, mac] = String(token || "").split(".");
  if (!body || !mac) return null;
  const expected = crypto.createHmac("sha256", secret).update(body).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return data.exp > now / 1000 ? (data as T) : null;
  } catch {
    return null;
  }
}

function readCookie(req: Request, name: string): string | undefined {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

/** Chỉ cho quay lại đường dẫn trong chính ứng dụng */
export function safeReturnPath(value: unknown): string {
  const s = String(value || "/");
  return /^\/(?![/\\])[^\s\\]*$/.test(s) && !s.startsWith("/auth/") && !s.startsWith("/login") ? s : "/";
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function loginPage(domains: string[], next: string, error?: string): string {
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Đăng nhập – Trộn đề thi KBIS</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f5f4;color:#1c1917;font:16px/1.5 system-ui,"Segoe UI",Roboto,sans-serif;padding:16px}
main{background:#fff;border:1px solid #e7e5e4;border-radius:16px;padding:32px;max-width:400px;width:100%}
h1{font-size:22px;margin:0 0 4px}p{margin:0 0 20px;color:#57534e}
a.btn{display:block;text-align:center;background:#1c1917;color:#fff;text-decoration:none;font-weight:600;padding:12px;border-radius:10px}
a.btn:hover{background:#44403c}a.btn:focus-visible{outline:3px solid #f59e0b;outline-offset:2px}
.err{background:#fef2f2;color:#991b1b;border:1px solid #fecaca;border-radius:10px;padding:10px 12px}
</style></head><body><main><h1>Trộn đề thi KBIS</h1>
<p>Đăng nhập bằng email ${domains.map((d) => `@${escapeHtml(d)}`).join(", ")}.</p>
${error ? `<p class="err" role="alert">${escapeHtml(error)}</p>` : ""}
<a class="btn" href="/auth/google?next=${encodeURIComponent(next)}">Đăng nhập bằng Google</a></main></body></html>`;
}

export function setupAuth(app: Express): void {
  const production = process.env.NODE_ENV === "production";
  const disabled = process.env.AUTH_DISABLED === "true" && !production;
  const clientId = process.env.GOOGLE_CLIENT_ID || "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || "";
  const appUrl = (process.env.APP_URL || "").replace(/\/+$/, "");
  const domains = (process.env.ALLOWED_EMAIL_DOMAINS || "kbis.edu.vn")
    .split(",").map((d) => d.trim().toLowerCase().replace(/^@|^\*\./, "")).filter(Boolean);
  let secret = process.env.SESSION_SECRET || "";
  if (secret && secret.length < 32) throw new Error("SESSION_SECRET cần ít nhất 32 ký tự ngẫu nhiên.");
  if (!secret) {
    // Không đặt riêng thì suy ra từ Client Secret, nên khởi động lại không làm mọi người bị đăng xuất.
    // Chưa có cả hai thì chưa ai đăng nhập được, khóa tạm là đủ.
    secret = clientSecret
      ? crypto.createHmac("sha256", clientSecret).update("kbis-exam/session/v1").digest("hex")
      : crypto.randomBytes(32).toString("hex");
  }
  if (production && !/^https?:\/\//.test(appUrl)) throw new Error("Thiếu APP_URL, ví dụ https://exam.kbis.edu.vn");

  const secure = appUrl.startsWith("https://");
  const redirectUri = `${appUrl}/auth/google/callback`;
  const cookie = (maxAge: number) => ({
    httpOnly: true, secure, sameSite: "lax" as const, path: "/", maxAge: maxAge * 1000,
  });
  const fail = (res: Response, status: number, message: string, next = "/") =>
    res.status(status).type("html").send(loginPage(domains, next, message));

  const router = express.Router();
  router.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  router.get("/login", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.type("html").send(loginPage(domains, safeReturnPath(req.query.next)));
  });

  router.get("/auth/google", (req, res) => {
    const next = safeReturnPath(req.query.next);
    if (!clientId || !clientSecret) {
      return fail(res, 503, "Máy chủ chưa được cấu hình đăng nhập Google. Vui lòng báo bộ phận CNTT.", next);
    }
    const flow = {
      state: crypto.randomBytes(24).toString("base64url"),
      nonce: crypto.randomBytes(24).toString("base64url"),
      verifier: crypto.randomBytes(48).toString("base64url"),
      next,
    };
    res.cookie(FLOW_COOKIE, sign(flow, secret, FLOW_SECONDS), cookie(FLOW_SECONDS));
    res.setHeader("Cache-Control", "no-store");
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: "openid email profile",
      state: flow.state, nonce: flow.nonce, prompt: "select_account", hd: domains[0],
      code_challenge: crypto.createHash("sha256").update(flow.verifier).digest("base64url"),
      code_challenge_method: "S256",
    })}`);
  });

  router.get("/auth/google/callback", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const flow = verify<{ state: string; nonce: string; verifier: string; next: string }>(readCookie(req, FLOW_COOKIE), secret);
    res.clearCookie(FLOW_COOKIE, { path: "/" });
    if (!flow || typeof req.query.code !== "string" || req.query.state !== flow.state) {
      return fail(res, 400, "Phiên đăng nhập đã hết hạn hoặc bị hủy. Vui lòng thử lại.");
    }
    try {
      const r = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code: req.query.code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri,
          grant_type: "authorization_code", code_verifier: flow.verifier,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const tokens: any = await r.json();
      if (!r.ok || !tokens.id_token) throw new Error(tokens.error || `HTTP ${r.status}`);
      // id_token nhận trực tiếp từ Google qua TLS (OIDC Core 3.1.3.7) nên chỉ cần kiểm tra nội dung
      const claims = JSON.parse(Buffer.from(String(tokens.id_token).split(".")[1], "base64url").toString("utf8"));
      const issuerOk = claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com";
      if (!issuerOk || claims.aud !== clientId || claims.nonce !== flow.nonce || claims.exp < Date.now() / 1000) {
        throw new Error("id_token không hợp lệ");
      }
      // hd chỉ có ở tài khoản Google Workspace: chặn tài khoản Google cá nhân đăng ký bằng email trường
      const hosted = String(claims.hd || "").toLowerCase();
      if (claims.email_verified !== true || !hosted || !isAllowedEmail(claims.email, domains)) {
        return fail(res, 403, `Tài khoản ${claims.email} không được phép. Hãy dùng email của trường.`, flow.next);
      }
      const user: SessionUser = { email: String(claims.email).toLowerCase(), name: claims.name || claims.email, picture: claims.picture };
      res.cookie(SESSION_COOKIE, sign(user, secret, SESSION_SECONDS), cookie(SESSION_SECONDS));
      res.redirect(flow.next);
    } catch (err: any) {
      console.error("Lỗi đăng nhập Google:", err?.message);
      fail(res, 502, "Không hoàn tất được đăng nhập với Google. Vui lòng thử lại.", flow.next);
    }
  });

  router.post("/auth/logout", (_req, res) => {
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.json({ success: true });
  });

  router.get("/api/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // Mọi thứ phía dưới (giao diện, tệp tĩnh, API) đều cần đăng nhập
  router.use((req: Request, res: Response, next: NextFunction) => {
    const user = disabled
      ? { email: "dev@kbis.edu.vn", name: "Dev" }
      : verify<SessionUser>(readCookie(req, SESSION_COOKIE), secret);
    if (user && isAllowedEmail(user.email, domains)) {
      res.locals.user = user;
      return next();
    }
    if (req.path.startsWith("/api/")) {
      return res.status(401).json({ error: "Phiên đăng nhập đã hết hạn. Vui lòng tải lại trang và đăng nhập." });
    }
    if (req.method === "GET" && String(req.headers.accept || "").includes("text/html")) {
      return res.redirect(`/login?next=${encodeURIComponent(safeReturnPath(req.originalUrl))}`);
    }
    res.status(401).end();
  });

  router.get("/api/me", (_req, res) => {
    const { email, name, picture } = res.locals.user;
    res.setHeader("Cache-Control", "no-store");
    res.json({ email, name, picture });
  });

  app.use(router);
}
