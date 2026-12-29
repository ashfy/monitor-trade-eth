import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pivots, levelsAhead, pickTarget, applyTargets, TARGET_DEFAULT as T } from "../assets/versid.js";
import { stepForward } from "../assets/forward.js";

const D = 864e5, json = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const long = { id: "B", name: "Long breakout", side: "long", trigger: 1580, sl: 1540 }; // risiko 40
const short = { ...long, name: "Short breakdown", side: "short", sl: 1620 };
const pick = (s, prices, adx, atr = 60) => pickTarget(s, prices, atr, adx, T); // buffer 6, batas 240 / 480

test("tren biasa ke level terdekat, tren kuat ke level kedua", () => {
  assert.deepEqual(pick(long, [1700, 1820, 1500], 30), { tp: 1694, rr: 2.85, target: "resistance harian terdekat", level: 1700 });
  assert.equal(pick(long, [1700, 1820], 36).tp, 1814);
  assert.equal(pick(long, [1700, 1820], 35).tp, 1694, "tepat 35 belum kuat");
  assert.equal(pick(short, [1460, 1340, 1700], 30).tp, 1466);
  assert.equal(pick(short, [1460, 1340], 40).tp, 1346);
});
test("level terdekat di bawah 1:1,7 dilewati, juga saat tren kuat", () => {
  assert.match(pick(long, [1650, 1820], 50).skip, /terlalu dekat/);
  assert.match(pick(short, [1520], 30).skip, /support/);
});
test("batas ATR: level kedua terlalu jauh kembali ke level terdekat", () => {
  assert.equal(pick(long, [1700, 2200], 40).tp, 1694);
});
test("jalur bebas: 1:6 atau 1:12, dipotong batas ATR", () => {
  assert.deepEqual(pick(long, [1500], 30), { tp: 1820, rr: 6, target: "jalur bebas" });
  assert.equal(pick(long, [], 40).rr, 12);
  assert.equal(pick(long, [], 30, 40).rr, 4);
  assert.equal(pick(long, [1950], 30).rr, 6, "level di luar jangkauan = jalur bebas");
  assert.match(pick(long, [], 30, 10).skip, /terlalu jauh/);
});
test("puncak/dasar dan penggabungan level", () => {
  const c = [1, 2, 3, 9, 3, 2, 1, 2, 3, 8, 4].map((h) => ({ h, l: h - 0.5 }));
  assert.deepEqual(pivots(c, 3), [9, 0.5, 8], "hari ke-10 cukup 1 hari konfirmasi, hari terakhir tidak dihitung");
  assert.deepEqual(levelsAhead([120, 100, 110, 90, 131], 95, "long", 15), [100, 120]);
  assert.deepEqual(levelsAhead([120, 100, 110], 125, "short", 15), [120, 100]);
});

// Harga buatan seperti forward.test.mjs.
const M15 = 9e5, t0 = Date.parse("2026-09-01T00:00:00Z");
const c15 = Array.from({ length: 96 * 160 }, (_, i) => {
  const p = (k) => 3000 - k * 0.05 + 90 * Math.sin(k / 300) + 45 * Math.sin(k / 37) + 20 * Math.sin(k / 7);
  const o = p(i), c = p(i + 1);
  return { t: t0 + i * M15, o, c, h: Math.max(o, c) + 3, l: Math.min(o, c) - 3 };
});
const daily = [];
for (let i = 0; i < c15.length; i += 96) {
  const x = c15.slice(i, i + 96);
  daily.push({ t: x[0].t, o: x[0].o, h: Math.max(...x.map((c) => c.h)), l: Math.min(...x.map((c) => c.l)), c: x.at(-1).c });
}
test("30 hari: entry dan SL sama dengan tanpa TP level, hanya candle harian yang sudah tutup dipakai", () => {
  const d = json("forward-d.json"), b = { ...d, rules: { ...d.rules, tpMode: undefined }, active: true, start: null, setup: null, journal: [] };
  Object.assign(d, { active: true, start: null, setup: null, journal: [] });
  let used = 0, days = 0;
  for (let k = 0; k < 30; k++) {
    const now = Date.parse("2026-12-29T07:01:00+07:00") + k * D, c = c15.filter((x) => x.t <= now && x.t >= now - 26 * D);
    const B = stepForward(b, c, now, "", "B").fwd.setup;
    const r = stepForward(d, c, now, "", "D", null, daily), S = r.fwd.setup;
    assert.deepEqual([S.trend, S.adx, S.sideways], [B.trend, B.adx, B.sideways]);
    assert.equal(S.setups.length + (S.skipped?.length || 0), B.setups.length);
    for (const s of S.setups) {
      const x = B.setups.find((y) => y.id === s.id);
      assert.deepEqual([s.trigger, s.sl, s.zone], [x.trigger, x.sl, x.zone]);
      assert.ok(s.rr >= 1.7);
      used++;
    }
    const future = daily.map((x) => (x.t + D > now ? { ...x, h: 9e5, l: 1 } : x));
    assert.deepEqual(stepForward(d, c, now, "", "D", null, future).fwd.setup, S, "tidak mengintip masa depan");
    assert.ok(r.messages.every((m) => m.key.startsWith("simD|") && !/undefined|NaN/.test(m.text)));
    days += B.setups.length > 0;
  }
  assert.ok(days >= 2 && used > 0, `${days} hari, ${used} setup`);
});
test("data harian kosong atau basi: gagal, bukan memakai TP asal", () => {
  const at = Date.parse("2026-12-29T07:00:00+07:00"), built = { setups: [long], adx: 30 };
  assert.throws(() => applyTargets(built, null, at), /harian belum lengkap/);
  assert.throws(() => applyTargets(built, daily.filter((c) => c.t < at - 2 * D), at), /harian belum lengkap/);
});
