import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stepE, maju, hasil, kebutuhan, cekTertunda, libur } from "../assets/versie.js";

const D = 864e5, M = 9e5, json = () => ({ ...JSON.parse(readFileSync(new URL("../data/forward-e.json", import.meta.url))), start: null, lastCheck: null, lastText: undefined, positions: [], journal: [], active: true });
const AT = Date.parse("2026-12-30T14:00:00Z"); // 21.00 WIB
const S = json().config.symbols;
// Tren lurus: harga naik (dir 1) atau turun (dir -1) terus, ADX tinggi.
const bar = (t, len, dir) => { const p = (x) => 1000 + (dir * (x - AT)) / D * 2; return { t, o: p(t), c: p(t + len), h: Math.max(p(t), p(t + len)) + 0.5, l: Math.min(p(t), p(t + len)) - 0.5 }; };
const seri = (from, to, len, dir) => { const o = []; for (let t = Math.floor(from / len) * len; t + len <= to; t += len) o.push(bar(t, len, dir)); return o; };
const pasar = (fwd, now, dir = 1, rate = 0.0001) => Object.fromEntries(S.map((s) => { const k = kebutuhan(fwd, s, now); if (!k) return [s, null]; const funding = []; for (let t = Math.ceil(k.funding / 288e5) * 288e5; t <= now; t += 288e5) funding.push({ t, rate }); return [s, { candles: seri(k.from, now, M, dir), funding, daily: k.daily && seri(k.daily, now, D, dir), h4: k.h4 && seri(k.h4, now, 144e5, dir) }]; }));

test("hari pertama hanya mulai tepat pukul 21.00 WIB", () => {
  assert.deepEqual(cekTertunda(json(), AT + 6e4), [AT]);
  assert.deepEqual(cekTertunda(json(), AT - 6e4), []);
  assert.deepEqual(cekTertunda(json(), AT + 16 * 6e4), []);
  const r = stepE(json(), {}, AT - 36e5);
  assert.equal(r.status, "menunggu 21.00 WIB");
  assert.deepEqual(r.fwd, json(), "file tidak berubah");
});
test("tren naik membuka long di 4 koin, sekali saja, dan pesan tetap sama", () => {
  const f = json(), r = stepE(f, pasar(f, AT + 6e4), AT + 6e4);
  assert.equal(r.fwd.positions.length, 4);
  assert.ok(r.fwd.positions.every((p) => p.side === "long" && Math.abs(p.entry - 1000) < 1e-6 && Math.abs(p.entry - p.sl - p.jarak) < 1e-9));
  const r2 = stepE(r.fwd, pasar(r.fwd, AT + 6 * 6e4), AT + 6 * 6e4);
  assert.deepEqual(r2.fwd, r.fwd, "tidak ada penyimpanan di antara jam cek");
  assert.deepEqual(r2.messages, r.messages);
});
test("posisi bertahan, SL ikut naik, lalu ditutup dan berbalik saat tren berbalik", () => {
  let f = json(); f = stepE(f, pasar(f, AT + 6e4), AT + 6e4).fwd;
  const awal = f.positions[0].stop;
  f = stepE(f, pasar(f, AT + D + 6e4), AT + D + 6e4).fwd;
  assert.equal(f.positions.length, 4);
  assert.ok(f.positions[0].stop > awal);
  const now = AT + 2 * D + 6e4, d = pasar(f, now), turun = pasar(f, now, -1);
  for (const s of S) { d[s].daily = turun[s].daily; d[s].h4 = turun[s].h4; }
  const r = stepE(f, d, now);
  assert.ok(r.fwd.journal.length === 4 && r.fwd.journal.every((j) => j.result === "tren"));
  assert.ok(r.fwd.positions.length === 4 && r.fwd.positions.every((p) => p.side === "short"));
});
test("SL dihitung di harga buka kalau harga melompat, dan SL tidak mundur", () => {
  const p = { symbol: "ETHUSDT", side: "long", entry: 100, sl: 90, jarak: 10, stop: 90, best: 100, funding: 0, upto: 0 };
  const c = [{ t: 0, o: 100, h: 112, l: 99, c: 110 }, { t: M, o: 110, h: 111, l: 103, c: 104 }, { t: 2 * M, o: 95, h: 96, l: 94, c: 95 }];
  const q = maju(p, c, [{ t: M, rate: 0.001 }], 3 * M);
  assert.equal(q.stop, 102); assert.equal(q.exit, 95); assert.equal(q.closedAt, 2 * M); assert.ok(Math.abs(q.funding - 0.11) < 1e-12);
  assert.throws(() => maju(p, c.slice(1), [], 3 * M), /belum lengkap/);
});
test("rugi penuh 1R sekitar 25rb ditambah biaya", () => {
  const cfg = json().config, p = { side: "short", entry: 1000, jarak: 50, funding: 0 };
  assert.ok(Math.abs(hasil(p, 1050, cfg) + 25000 + (2050 * 0.0005 + 1050 * 0.0002) / 50 * 25000) < 1e-6);
});
test("saringan ADX dan funding", () => {
  const r = json().rules;
  assert.match(libur({ adx: 25, funding: 0, arah: 1 }, r), /ADX/);
  assert.match(libur({ adx: 30, funding: 0.00015, arah: 1 }, r), /ramai/);
  assert.equal(libur({ adx: 30, funding: 0.00015, arah: -1 }, r), null);
});
test("setelah 30 hari tidak membuka posisi baru, lalu selesai", () => {
  const f = { ...json(), start: "2026-11-30", lastCheck: new Date(AT - D).toISOString() };
  const r = stepE(f, pasar(f, AT + 6e4), AT + 6e4);
  assert.equal(r.fwd.positions.length, 0); assert.equal(r.fwd.active, false); assert.equal(r.status, "selesai");
});
