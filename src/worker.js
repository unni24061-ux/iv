const DEFAULTS = {
  title: "Industrial Visit", feeDue: 0,
  items: [{ id: "consent", label: "Consent form" }, { id: "idcard", label: "ID card" }, { id: "transport", label: "Transport" }]
};
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const enc = new TextEncoder();
function same(a, b) {
  const A = enc.encode(a), B = enc.encode(b);
  return A.length === B.length && crypto.subtle.timingSafeEqual(A, B);
}
const toStudent = (r) => ({ id: String(r.id), name: r.name, roll: r.roll, fee: r.fee, notes: r.notes, checks: JSON.parse(r.checks || "{}") });

export default {
  async fetch(req, env) {
    const p = new URL(req.url).pathname;
    if (!p.startsWith("/api/")) return env.ASSETS.fetch(req);
    if (!env.APP_PASSWORD || !same(req.headers.get("X-Pass") || "", env.APP_PASSWORD)) return J({ error: "unauthorized" }, 401);
    const db = env.DB;
    try {
      if (p === "/api/data" && req.method === "GET") {
        const rows = (await db.prepare("select * from students order by name collate nocase").all()).results;
        const sr = await db.prepare("select v from settings where k='main'").first();
        return J({ settings: sr ? JSON.parse(sr.v) : DEFAULTS, students: rows.map(toStudent) });
      }
      if (p === "/api/students" && req.method === "POST") {
        const b = await req.json();
        const st = (b.lines || [])
          .map((l) => [String(l.name || "").trim().slice(0, 120), String(l.roll || "").trim().slice(0, 40)])
          .filter((x) => x[0])
          .map((x) => db.prepare("insert into students(name,roll) values(?,?)").bind(x[0], x[1]));
        if (st.length) await db.batch(st);
        return J({ ok: true });
      }
      if (p === "/api/settings" && req.method === "PUT") {
        const b = await req.json();
        const s = {
          title: String(b.title || "").slice(0, 100),
          feeDue: Math.max(0, parseInt(b.feeDue) || 0),
          items: (b.items || []).map((i) => ({ id: String(i.id), label: String(i.label).slice(0, 60) }))
        };
        await db.prepare("insert or replace into settings(k,v) values('main',?)").bind(JSON.stringify(s)).run();
        return J({ ok: true });
      }
      const m = p.match(/^\/api\/students\/(\d+)$/);
      if (m && req.method === "DELETE") {
        await db.prepare("delete from students where id=?").bind(m[1]).run();
        return J({ ok: true });
      }
      if (m && req.method === "PATCH") {
        const b = await req.json();
        const r = await db.prepare("select * from students where id=?").bind(m[1]).first();
        if (!r) return J({ error: "not found" }, 404);
        const s = toStudent(r);
        if ("fee" in b) s.fee = Math.max(0, parseInt(b.fee) || 0);
        if ("notes" in b) s.notes = String(b.notes).slice(0, 2000);
        if ("name" in b && String(b.name).trim()) s.name = String(b.name).trim().slice(0, 120);
        if ("roll" in b) s.roll = String(b.roll).slice(0, 40);
        if (b.checks && typeof b.checks === "object") for (const k in b.checks) s.checks[k] = !!b.checks[k];
        await db.prepare("update students set name=?,roll=?,fee=?,notes=?,checks=? where id=?")
          .bind(s.name, s.roll, s.fee, s.notes, JSON.stringify(s.checks), m[1]).run();
        return J({ ok: true });
      }
      return J({ error: "not found" }, 404);
    } catch (e) {
      return J({ error: "server error" }, 500);
    }
  }
};
