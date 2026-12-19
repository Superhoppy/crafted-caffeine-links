// Crafted Caffeine links page: private notes and Crafted Crew applications.
// Saves each submission to inbox.messages, then emails it through SMTP2GO.
// Recipients are fixed here, never taken from the visitor.
import { createClient } from "npm:@supabase/supabase-js@2";

const FROM = "Crafted Caffeine Links <links@hopitmailjump.com>";
const TO = { note: ["problems@craftedcaff.com"], application: ["erika@craftedcaff.com"] } as const;
const ORIGINS = [/^https:\/\/links\.craftedcaff\.com$/, /^https:\/\/superhoppy\.github\.io$/, /^http:\/\/localhost(:\d+)?$/];

const FIELDS: Record<string, [string, string, number, boolean][]> = {
  // key, label, max length, required
  note: [
    ["name", "Name", 80, false], ["contact", "Phone or email", 120, true], ["date", "Date of visit", 20, false],
    ["time", "Time of day", 20, false], ["location", "Location", 30, true], ["message", "Note", 3000, true],
  ],
  application: [
    ["name", "Name", 80, true], ["phone", "Phone", 30, true], ["email", "Email", 120, false],
    ["location", "Location", 40, true], ["why", "Why Crafted Caffeine", 2000, true],
    ["experience", "Work/life experience", 2000, true], ["references", "References", 1000, true],
    ["schedule", "Ideal schedule", 600, true], ["allshifts", "All shifts incl. weekends", 40, true],
    ["allshifts_note", "Shift notes", 400, false], ["jobs", "Last 3 jobs / why ended", 2000, false],
    ["activities", "School activities", 1000, true], ["dob", "Date of birth", 20, false],
  ],
};

function cors(origin: string | null) {
  const ok = origin && ORIGINS.some((r) => r.test(origin));
  return {
    "Access-Control-Allow-Origin": ok ? origin! : "https://links.craftedcaff.com",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
    "Vary": "Origin",
  };
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const emailRe = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const h = { ...cors(origin), "Content-Type": "application/json" };
  const out = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: h });
  if (req.method === "OPTIONS") return new Response(null, { headers: h });
  if (req.method !== "POST") return out(405, { error: "method" });
  if (!origin || !ORIGINS.some((r) => r.test(origin))) return out(403, { error: "origin" });

  let body: any;
  try { body = await req.json(); } catch { return out(400, { error: "json" }); }
  const kind = body?.kind;
  if (kind !== "note" && kind !== "application") return out(400, { error: "kind" });
  if (body.website) return out(200, { ok: true }); // honeypot: bots fill the hidden field

  const data: Record<string, string> = {};
  for (const [k, label, max, req1] of FIELDS[kind]) {
    const v = String(body[k] ?? "").trim().slice(0, max);
    if (req1 && !v) return out(400, { error: "missing", field: k, label });
    if (v) data[k] = v;
  }

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: id, error } = await db.rpc("inbox_save", { p_kind: kind, p_data: data, p_ip: ip });
  if (error) return out(error.message.includes("rate_limited") ? 429 : 500, { error: error.message.includes("rate_limited") ? "rate_limited" : "save" });

  // Email
  const key = Deno.env.get("SMTP2GO_API_KEY");
  let emailErr: string | null = null;
  if (!key) emailErr = "no SMTP2GO_API_KEY set";
  else {
    const rows = FIELDS[kind].filter(([k]) => data[k]).map(([k, label]) => [label, data[k]]);
    const title = kind === "note" ? "New private note" : "New Crafted Crew application";
    const who = data.name || "someone";
    const subject = kind === "note" ? `Private note from ${who} (${data.location})` : `Crew application: ${who} (${data.location})`;
    const text = `${title}\n\n` + rows.map(([l, v]) => `${l}: ${v}`).join("\n") + `\n\nSubmitted on links.craftedcaff.com · #${id}`;
    const html = `<div style="font-family:Arial,sans-serif;max-width:600px"><h2 style="color:#345487;margin:0 0 12px">${title}</h2>` +
      `<table style="border-collapse:collapse;width:100%">` +
      rows.map(([l, v]) => `<tr><td style="padding:8px 12px 8px 0;color:#666;vertical-align:top;width:34%;border-top:1px solid #eee">${esc(l)}</td><td style="padding:8px 0;white-space:pre-wrap;border-top:1px solid #eee">${esc(v)}</td></tr>`).join("") +
      `</table><p style="color:#999;font-size:12px;margin-top:16px">Submitted on links.craftedcaff.com · #${id}</p></div>`;
    const replyTo = [data.contact, data.email].find((v) => v && emailRe.test(v));
    const payload: any = { sender: FROM, to: TO[kind], subject, text_body: text, html_body: html };
    if (replyTo) payload.custom_headers = [{ header: "Reply-To", value: replyTo }];
    try {
      const r = await fetch("https://api.smtp2go.com/v3/email/send", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Smtp2go-Api-Key": key }, body: JSON.stringify(payload),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !(j?.data?.succeeded > 0)) emailErr = `smtp2go ${r.status} ${JSON.stringify(j?.data?.error ?? j?.data?.failures ?? "").slice(0, 300)}`;
    } catch (e) { emailErr = `smtp2go ${String(e).slice(0, 300)}`; }
  }
  await db.rpc("inbox_mark", { p_id: id, p_error: emailErr });
  return out(200, { ok: true });
});
