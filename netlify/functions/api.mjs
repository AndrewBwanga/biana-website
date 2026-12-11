import { getStore } from "@netlify/blobs";
import { timingSafeEqual } from "node:crypto";

export const config = { path: "/api/*" };

const J = (o, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function allowed(req) {
  const pw = Netlify.env.get("ADMIN_PASSWORD") || "";
  const given = req.headers.get("x-admin-password") || "";
  const a = Buffer.from(pw), b = Buffer.from(given);
  return pw.length >= 8 && a.length === b.length && timingSafeEqual(a, b);
}

export default async (req) => {
  const path = new URL(req.url).pathname.replace(/^\/api\/?/, "");
  const store = getStore({ name: "biana", consistency: "strong" });

  if (req.method === "GET" && path === "data") {
    return J((await store.get("data", { type: "json" })) || {});
  }
  if (req.method === "GET" && path.startsWith("img/")) {
    const id = path.slice(4);
    if (!/^[a-f0-9-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
    const r = await store.getWithMetadata("img-" + id, { type: "arrayBuffer" });
    if (!r) return new Response("Not found", { status: 404 });
    return new Response(r.data, {
      headers: { "content-type": (r.metadata && r.metadata.type) || "image/jpeg", "cache-control": "public, max-age=31536000, immutable" },
    });
  }
  if (req.method === "POST") {
    if (!allowed(req)) { await sleep(900); return J({ error: "Wrong password" }, 401); }
    if (path === "login") return J({ ok: true });
    if (path === "data") {
      const text = await req.text();
      if (text.length > 600000) return J({ error: "Too big" }, 413);
      let d; try { d = JSON.parse(text); } catch { return J({ error: "Bad data" }, 400); }
      if (!d || !Array.isArray(d.products)) return J({ error: "Bad data" }, 400);
      await store.setJSON("data", d);
      return J({ ok: true });
    }
    if (path === "upload") {
      const type = req.headers.get("content-type") || "";
      if (!/^image\/(jpeg|png|webp)$/.test(type)) return J({ error: "Photos only (JPG, PNG, WebP)" }, 415);
      const buf = await req.arrayBuffer();
      if (buf.byteLength > 5 * 1024 * 1024) return J({ error: "Photo too big" }, 413);
      const id = crypto.randomUUID();
      await store.set("img-" + id, buf, { metadata: { type } });
      return J({ url: "/api/img/" + id });
    }
  }
  return J({ error: "Not found" }, 404);
};
