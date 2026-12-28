import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stepForward } from "../assets/forward.js";

const base = JSON.parse(readFileSync(new URL("../data/forward.json", import.meta.url)));
const fresh = () => ({ ...structuredClone(base), active: true, start: null, setup: null, journal: [] });
const M15 = 9e5;
// Harga buatan: turun bergelombang supaya tren 4H jelas turun.
const t0 = Date.parse("2026-11-20T00:00:00Z");
const candles = Array.from({ length: 96 * 75 }, (_, i) => {
  const p = (k) => 3000 - k * 0.12 + 45 * Math.sin(k / 37) + 20 * Math.sin(k / 7);
  const o = p(i), c = p(i + 1);
  return { t: t0 + i * M15, o, c, h: Math.max(o, c) + 3, l: Math.min(o, c) - 3 };
});
const upTo = (now) => candles.filter((c) => c.t <= now);

test("sebelum 07.00 WIB belum ada setup", () => {
  const now = Date.parse("2026-12-29T06:50:00+07:00");
  const r = stepForward(fresh(), upTo(now), now);
  assert.equal(r.fwd.setup, null);
  assert.equal(r.messages.length, 0);
});

test("simulasi penuh: satu setup per hari, tidak ada trade tumpang tindih, berhenti setelah 30 hari", () => {
  let fwd = fresh(), done = null;
  const sent = new Map();
  for (let now = Date.parse("2026-12-29T06:30:00+07:00"); now < Date.parse("2027-02-01T00:00:00+07:00"); now += 5 * 60000) {
    const before = JSON.stringify(fwd);
    const r = stepForward(fwd, upTo(now), now);
    assert.equal(JSON.stringify(fwd), before, "input tidak boleh berubah");
    for (const m of r.messages) if (!sent.has(m.key)) sent.set(m.key, m.text);
    fwd = r.fwd;
    if (!fwd.active) { done = now; break; }
  }
  assert.equal(fwd.start, "2026-12-29");
  assert.ok(done, "harus selesai");
  if (![...sent.values()].at(-1).includes("habis")) assert.ok(done >= Date.parse("2027-01-28T07:00:00+07:00"));
  assert.ok(fwd.journal.length > 3, `trade: ${fwd.journal.length}`);
  for (let i = 1; i < fwd.journal.length; i++) assert.ok(Date.parse(fwd.journal[i].openedAt) >= Date.parse(fwd.journal[i - 1].closedAt));
  for (const j of fwd.journal) assert.ok(Date.parse(j.openedAt) >= Date.parse(`${j.date}T07:00:00+07:00`));
  assert.ok([...sent.keys()].filter((k) => k.endsWith("|setup")).length <= 30);
  assert.ok(sent.has("sim|selesai"));
  assert.equal(stepForward(fwd, upTo(done), done).messages.length, 0);
});

test("dipasang terlambat: trigger sebelum setup terbit tidak dihitung", () => {
  const now = Date.parse("2026-12-29T13:07:00+07:00");
  const r = stepForward({ ...fresh(), start: "2026-12-20" }, upTo(now), now);
  assert.equal(r.fwd.setup.activeFrom, "2026-12-29T06:00:00.000Z");
  assert.equal(r.fwd.journal.length, 0);
});

test("data kurang: gagal, bukan membuat setup asal", () => {
  const now = Date.parse("2026-12-29T07:01:00+07:00");
  assert.throws(() => stepForward(fresh(), upTo(now).slice(-500), now), /belum lengkap/);
});

test("hari pertama terlewat: mulai besok pagi", () => {
  const now = Date.parse("2026-12-29T09:00:00+07:00"), next = Date.parse("2026-12-30T07:01:00+07:00");
  assert.equal(stepForward(fresh(), upTo(now), now).fwd.setup, null);
  assert.equal(stepForward(fresh(), upTo(next), next).fwd.start, "2026-12-30");
});

test("versi B: libur saat ADX di bawah batas, sama dengan A saat di atas", () => {
  const now = Date.parse("2026-12-29T07:01:00+07:00");
  const a = stepForward(fresh(), upTo(now), now).fwd.setup;
  const v = (minAdx) => stepForward({ ...fresh(), rules: { ...base.rules, minAdx } }, upTo(now), now, "", "B");
  assert.ok(a.setups.length > 0 && a.adx > 0);
  const off = v(a.adx + 1), on = v(a.adx - 1);
  assert.equal(off.fwd.setup.setups.length, 0);
  assert.match(off.messages[0].text, /versi B[^]*libur/);
  assert.deepEqual(on.fwd.setup.setups, a.setups);
  assert.ok(on.messages.every((m) => m.key.startsWith("simB|")));
});

test("versi C: setup Claude diperiksa, dikunci, dan hanya trigger sesudah terbit yang dihitung", async () => {
  const { checkSetupC, buildMarket } = await import("../assets/versic.js");
  const now = Date.parse("2026-12-30T07:20:30+07:00"), c = upTo(now), p = c.at(-2).c;
  const f = { ...fresh(), rules: { manual: true } };
  const good = { date: "2026-12-30", trend: "turun", reason: "Puncak 4H makin rendah, harga dekat support terakhir.", setups: [{ id: "B", name: "Short breakdown", side: "short", kind: "breakout", trigger: p - 5, sl: p + 25, tp: p - 60 }] };
  assert.equal(checkSetupC(good, "2026-12-30"), null);
  for (const bad of [{ sl: p - 40 }, { tp: p - 20 }, { trigger: "1" }, { kind: "rejection" }, { sl: p - 4 }])
    assert.ok(checkSetupC({ ...good, setups: [{ ...good.setups[0], ...bad }] }, "2026-12-30"), JSON.stringify(bad));
  assert.equal(stepForward(f, c, now, "", "C", null).fwd.setup, null);
  assert.equal(stepForward(f, c, now, "", "C", { ...good, date: "2026-12-29" }).fwd.setup, null);
  const r = stepForward(f, c, now, "", "C", good);
  assert.equal(r.fwd.setup.activeFrom, "2026-12-30T00:15:00.000Z");
  assert.equal(r.fwd.start, "2026-12-30");
  assert.match(r.messages[0].text, /versi C[^]*Puncak 4H/);
  const later = stepForward(r.fwd, upTo(now + 6e5), now + 6e5, "", "C", { ...good, setups: [] });
  assert.deepEqual(later.fwd.setup.setups, good.setups, "setup terkunci");
  assert.equal(stepForward(f, c, now, "", "C", { ...good, setups: [] }).fwd.setup.setups.length, 0);
  const m = buildMarket(c, Date.parse("2026-12-30T07:00:00+07:00"), "2026-12-30", true, "tes");
  assert.equal(m.m15.at(-1)[0], "12-30 06:45");
  assert.ok(JSON.stringify(m).length < 16000);
});
