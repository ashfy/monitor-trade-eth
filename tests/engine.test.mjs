import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateDay, describeEvent } from "../assets/engine.js";
import { candles, setupDoc } from "./fixtures/2026-11-15.mjs";

const now = Date.parse("2026-11-15T23:30:00+07:00");
const T = (s) => Date.parse(`2026-11-15T${s}:00+07:00`);

test("15 Nov, dua setup, limit di harga tutup: B terpicu duluan lalu kena SL", () => {
  const r = evaluateDay(setupDoc, candles, {}, now);
  assert.equal(r.status, "sl");
  assert.equal(r.trade.setupId, "B");
  assert.equal(r.trade.entry, 1817.08);
  assert.equal(r.trade.filledAt, T("00:15"));
  assert.ok(r.trade.pnlIdr < -45000 && r.trade.pnlIdr > -60000, String(r.trade.pnlIdr));
  assert.equal(r.setups.find((s) => s.id === "A").phase, "tidak_dipakai");
  for (const e of r.events) assert.ok(describeEvent(e, setupDoc).length > 0);
});

test("15 Nov, limit di level trigger (aturan lama): B tetap terisi dan kena SL", () => {
  const r = evaluateDay(setupDoc, candles, { entryMode: "trigger" }, now);
  assert.equal(r.trade.setupId, "B");
  assert.equal(r.trade.entry, 1820);
  assert.equal(r.status, "sl");
});

test("15 Nov, hanya setup A: limit 1.849,9 terisi lalu kena TP", () => {
  const doc = { ...setupDoc, setups: [setupDoc.setups[0]] };
  const r = evaluateDay(doc, candles, {}, now);
  assert.equal(r.status, "tp");
  assert.equal(r.trade.entry, 1849.9);
  assert.equal(r.trade.filledAt, T("00:45"));
  assert.equal(r.trade.closedAt, T("03:45"));
  assert.ok(r.trade.pnlIdr > 60000, String(r.trade.pnlIdr));
});

test("hanya setup A dengan aturan lama: limit 1.852 tidak terisi, batal", () => {
  const doc = { ...setupDoc, setups: [setupDoc.setups[0]] };
  const r = evaluateDay(doc, candles, { entryMode: "trigger" }, now);
  assert.equal(r.trade, null);
  assert.equal(r.setups[0].phase, "batal");
  assert.equal(r.status, "tidak_ada_trade");
});

// Data sintetis
const mk = (rows, startIso = "2026-12-01T09:00:00+07:00") => {
  const s = Date.parse(startIso);
  return rows.map(([o, h, l, c], i) => ({ t: s + i * 900000, o, h, l, c }));
};
const day = "2026-12-01";

test("long breakout: konfirmasi, terisi, TP", () => {
  const doc = { date: day, setups: [{ id: "A", name: "Long", side: "long", kind: "breakout", trigger: 100, sl: 95, tp: 110 }] };
  const c = mk([[98, 99, 97, 98], [98, 101.5, 98, 101], [101, 101.5, 100.5, 101.2], [101, 111, 100.8, 110.5]]);
  const r = evaluateDay(doc, c, {}, Date.parse("2026-12-01T12:00:00+07:00"));
  assert.equal(r.trade.entry, 101);
  assert.equal(r.status, "tp");
});

test("rasio di bawah minimum: dilewati", () => {
  const doc = { date: day, setups: [{ id: "B", name: "Short", side: "short", kind: "breakout", trigger: 100, sl: 105, tp: 92 }] };
  const c = mk([[101, 102, 100.5, 101], [101, 101, 93, 94]]); // tutup 94 -> TP cuma 2, SL 11
  const r = evaluateDay(doc, c, {}, Date.parse("2026-12-01T12:00:00+07:00"));
  assert.equal(r.setups[0].phase, "dilewati");
  assert.equal(r.trade, null);
});

test("tidak menyeberang: harga sudah di bawah trigger sejak awal, tidak terpicu", () => {
  const doc = { date: day, setups: [{ id: "B", name: "Short", side: "short", kind: "breakout", trigger: 100, sl: 105, tp: 90 }] };
  const c = mk([[98, 99, 97, 98], [98, 99, 96, 97]]);
  const r = evaluateDay(doc, c, {}, Date.parse("2026-12-01T10:00:00+07:00"));
  assert.equal(r.status, "menunggu");
});

test("TP dan SL tersentuh di candle yang sama: dihitung SL", () => {
  const doc = { date: day, setups: [{ id: "B", name: "Short", side: "short", kind: "breakout", trigger: 100, sl: 105, tp: 90 }] };
  const c = mk([[101, 102, 100.5, 101], [101, 101, 98, 99], [99, 99.5, 98.5, 99], [99, 106, 89, 95]]);
  const r = evaluateDay(doc, c, {}, Date.parse("2026-12-01T12:00:00+07:00"));
  assert.equal(r.status, "sl");
  assert.equal(r.trade.ambiguous, true);
});

test("lewat batas 23.00: tidak ada trigger baru", () => {
  const doc = { date: day, setups: [{ id: "B", name: "Short", side: "short", kind: "breakout", trigger: 100, sl: 105, tp: 90 }] };
  const c = mk([[101, 102, 100.5, 101], [101, 101, 98, 99]], "2026-12-01T22:45:00+07:00");
  const r = evaluateDay(doc, c, {}, Date.parse("2026-12-01T23:30:00+07:00"));
  assert.equal(r.status, "tidak_ada_trade");
  assert.equal(r.setups[0].phase, "kedaluwarsa");
});
