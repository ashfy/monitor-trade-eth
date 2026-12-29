# Uji setup otomatis (28 Des 2026)

**Kesimpulan: tidak layak dipakai dengan uang. Setup otomatis tidak diaktifkan.**

Data: ETHUSDT Futures 15M, 1 Jan 2024 – 19 Des 2026 (arsip Binance, branch `backtest-data`). Fee 0,05% per sisi, slippage SL 0,02%, funding tidak dihitung. 1R = risiko satu trade (50rb).

| | Trade | Win rate | Total | Rata-rata per trade |
|---|---|---|---|---|
| 2024–2025 | 175 | 37,7% | −14,1R | −0,08R |
| 2026 | 92 | 34,8% | −14,5R | −0,16R |
| Total | 267 | 36,7% | −28,6R (≈ −1,43 juta) | −0,11R |

- Kalah beruntun terpanjang: 13. Modal 500rb habis pada 8 Mei 2024.
- 108 variasi aturan dicoba pada 2024–2025. Delapan yang terbaik semuanya rugi pada 2026.
- Kode: `assets/autosetup.js`, `scripts/backtest.mjs`.

# Uji ikut tren harian (28 Des 2026)

Delapan aturan tren umum (tembus 20/55 hari, rata-rata 50/100/200, silang 20/100, momentum 30/90), digabung rata. Spot, beli saja, tanpa leverage, biaya 0,12% per perubahan posisi. Sinyal dari penutupan harian, dipakai hari berikutnya.

| ETH | Gabungan tren | Beli & simpan |
|---|---|---|
| Agu 2020 – 2023 | +557%, turun terdalam 52% | +559%, turun terdalam 79% |
| 2024 – 26 Des 2026 | +65%, turun terdalam 36% | −31%, turun terdalam 72% |

BTC 2024–2026: +52% (turun 29%) dibanding +16% (turun 65%).

Batasan: hanya ±6 tahun data dan aset yang selamat, pajak tidak dihitung, tahun 2022 (−31%) dan 2026 (−7%) tetap rugi. Belum diuji berjalan. Kode: `scripts/backtest-tren.py`.

# Uji versi D: TP dari support/resistance harian (29 Des 2026)

**Kesimpulan: menjanjikan, tetapi belum terbukti. Aturan levelnya dipilih setelah melihat hasil, jadi angkanya cenderung terlalu bagus.**

Data: ETHUSDT Futures 15M dari arsip Binance. Biaya sama seperti uji di atas. Posisi diikuti sampai SL atau TP, paling lama 180 hari. Versi B di sini memakai ADX di atas 25.

| Periode | Versi | Trade | Win rate | Total | Kalah beruntun | Turun terdalam |
|---|---|---|---|---|---|---|
| Jul 2020 – 2023 | B | 174 | 37,4% | −13,1R | 12 | 21,0R |
| | D | 72 | 26,4% | +13,4R | 9 | 12,1R |
| 2024 – 19 Des 2026 | B | 163 | 41,1% | +1,5R | 6 | 14,3R |
| | D | 84 | 26,2% | +30,8R | 11 | 12,7R |

- Hasil D bertumpu pada sedikit trade besar. Tanpa 3 trade terbaik: −5,8R (2020–2023) dan +0,5R (2024–2026). Nilai t 0,71 dan 1,21, jadi belum bisa dibedakan dari kebetulan.
- Dengan funding, D menjadi +9,5R dan +29,8R.
- Satu short dari 12 Mei 2022 tidak menyentuh SL atau TP dalam 180 hari dan tidak ikut dihitung. Selama itu D tidak membuka trade lain.

Delapan variasi yang dicoba (total R untuk D):

| Aturan | 2020–2023 | 2024–2026 |
|---|---|---|
| Rancangan pertama: puncak 3 hari, 180 hari ke belakang | +0,4 | −11,5 |
| Puncak 5 hari | +3,9 | −7,3 |
| Puncak 10 hari | +0,7 | −1,8 |
| 90 hari ke belakang | +7,3 | +16,3 |
| **Puncak 10 hari, 90 hari ke belakang (dipakai)** | **+13,4** | **+30,8** |
| Rasio minimal 1:1,3 | −6,2 | −19,4 |
| Penggabungan level 1 ATR | +0,4 | −11,5 |
| Level yang terlalu dekat dilompati, bukan dilewati | −8,8 | +11,8 |

Kode: `assets/versid.js`, `scripts/backtest-d.mjs`.

# Mencari SL dan TP terbaik (29 Des 2026)

**Kesimpulan: tidak ada angka optimal yang terbukti. SL 1,5 ATR dengan TP level harian (versi D) tetap jadi pilihan karena paling konsisten di empat koin.**

55 kombinasi SL (1–3 ATR) dan cara keluar (TP tetap, SL naik ke entry, trailing, level harian) dengan entry versi B di ETH, Jul 2020 – Des 2026. Yang terbaik di ETH: SL 2 ATR, TP 1:6, SL ke entry setelah untung 2R. Aturan yang sama lalu dicoba di koin yang tidak dipakai memilih. Angka total R:

| | ETH | BTC | BNB | SOL (sejak Jul 2021) |
|---|---|---|---|---|
| Versi B | −11,6 | +29,3 | +17,8 | +35,2 |
| Versi D | +46,1 | +71,4 | +39,0 | +26,0 |
| SL 2 ATR, 1:6, SL ke entry | +56,0 | +38,4 | +36,0 | −7,1 |

Harga koin-koin ini sering bergerak bersama, jadi buktinya tidak sekuat empat uji terpisah. Setelah 2024, versi D di BNB hanya +0,6R dan di SOL −4,2R. Funding tidak dihitung. Kode: `scripts/uji-tpsl.mjs`.

## Versi D dengan SL digeser ke entry (29 Des 2026)

Total R, periode dan koin sama seperti tabel di atas. **Tidak dipakai:** jumlah empat koin selalu lebih rendah daripada SL tetap.

| SL ke entry setelah untung | ETH | BTC | BNB | SOL | Jumlah |
|---|---|---|---|---|---|
| Tidak digeser | +46,1 | +71,4 | +39,0 | +26,0 | +182,5 |
| 1R | +19,5 | +33,5 | +29,6 | +18,1 | +100,7 |
| 1,5R | +25,5 | +27,7 | +34,0 | +23,3 | +110,5 |
| 2R | +45,9 | +40,2 | +37,2 | +15,6 | +138,9 |
| 3R | +34,1 | +53,1 | +38,8 | +22,9 | +148,9 |
| 4R | +39,2 | +54,9 | +36,9 | +20,4 | +151,4 |

# Uji versi E: trade harian (29 Des 2026)

**Kesimpulan: tidak layak dipasang. Tidak ada aturan yang untung di kedua periode.**

Entry 07.00–21.00 WIB dari chart 15 menit dan 1 jam, maksimal 1 trade per hari, posisi ditutup paksa 23.00 WIB. Data ETHUSDT Futures 15M arsip Binance. Fee 0,05% per sisi, slippage 0,02% saat SL dan tutup paksa, funding dihitung (Desember 2026 memakai perkiraan 0,01%). Aturan dipilih di Jul 2020 – 2023, lalu dicek di 2024 – 27 Des 2026.

120 variasi dalam dua putaran. Putaran kedua dirancang setelah melihat hasil putaran pertama, termasuk periode cek.

| | Variasi | Untung 2020–2023 | Untung 2024–2026 | Untung di keduanya |
|---|---|---|---|---|
| Putaran 1: pullback, tembus rentang pagi, tembusan gagal, RSI jenuh; SL 1–2,5 ATR 1 jam | 96 | 19 | 0 | 0 |
| Putaran 2: SL 0,4–0,8 ATR harian, hanya searah tren kuat | 24 | 10 | 1 | 0 |

| Aturan | 2020–2023 | 2024–2026 |
|---|---|---|
| Terbaik putaran 1: tembusan gagal + tren 4H, SL 1,5 ATR, 1:2,5 | +7,7R (223 trade) | −61,9R (206 trade) |
| Terbaik putaran 2: tembusan gagal + ADX>25, SL 0,4 ATR harian, tutup malam | +22,5R (131 trade) | −10,2R (106 trade) |
| Sering trade dan paling dekat impas: tembus rentang pagi + tren harian, SL 0,8 ATR harian, 1:1 | +4,5R (616 trade) | −2,6R (543 trade) |

- Aturan terakhir di koin lain, 2024–2026: BTC −20,3R, BNB −8,6R, SOL −15,7R.
- Putaran 1 memakan biaya sekitar 0,1R per trade. Dengan fee maker 0,02% untuk entry dan TP, tetap tidak ada yang untung di keduanya pada putaran 1, dan 2 dari 24 pada putaran 2 (tipis).
- Sebagian variasi putaran 1 dicocokkan dengan `assets/engine.js`: 4.356 trade yang selesai lewat SL atau TP, semuanya sama.

Kode: `scripts/backtest-e.mjs`.

## Perbaikan kandidat versi E (29 Des 2026)

**Kesimpulan: versi tutup malam tetap tidak untung. Versi menginap untung di ETH, tetapi gagal di lima koin baru.**

Kandidat: tembus rentang 07.00–11.00 searah tren harian. 13 perubahan tunggal dan 4 gabungan dinilai dari ETH, BTC, BNB, dan SOL Jul 2020 – 2023. XRP, ADA, DOGE, LTC, dan LINK tidak dipakai memilih. Total R, 2020–2023 / 2024–2026:

| Aturan | ETH | ETH, BTC, BNB, SOL | Lima koin baru |
|---|---|---|---|
| Awal: SL 0,8 ATR harian, 1:1, tutup 23.00 | +4,5 / −2,6 | −2,6 / −47,1 | −81,5 / −63,6 |
| **Terpilih:** entry sampai 17.00, tembus 0,1 ATR lebih jauh, SL 0,5 ATR, 1:2, tutup 23.00 | +9,0 / −1,2 | +29,8 / −1,6 | −58,6 / −46,0 |
| Menginap: entry sama, SL 0,8 ATR, tanpa TP, tutup 07.00 besok | +8,9 / +24,8 | +19,4 / +38,1 | −10,8 / −9,7 |

- Versi menginap bukan yang terpilih. Ia menonjol setelah periode 2024–2026 dilihat, jadi angkanya cenderung terlalu bagus. Nilai t di ETH 0,72 dan 1,56. Tanpa 3 trade terbaik, ETH 2024–2026 menjadi +7,2R.
- Kedua versi hasil perbaikan membuka sekitar 6 trade sebulan di ETH, bukan tiap hari.

Kode: `scripts/refine-e.mjs`.

## Trade tiap hari, 1:1, mengejar win rate (29 Des 2026)

**Kesimpulan: tidak ada penentu arah yang win rate-nya cukup di atas 50% untuk menutup biaya.**

Wajib masuk tiap hari pukul 07.00, 14.00, atau 21.00 WIB. SL 0,3 atau 0,6 ATR harian, TP sama jauh, ditutup paksa setelah 24 jam. 12 penentu arah × 3 jam × 2 SL = 72 kombinasi di ETH.

- Untung di 2020–2023: 0. Untung di 2024–2026: 1. Untung di keduanya: 0.
- Win rate tertinggi 2020–2023: 52,4% (lawan RSI 15 menit, 07.00, SL 0,3 ATR). Aturan yang sama di 2024–2026: 47,1%.
- Regresi logistik dengan 14 ciri (gerak harga, tren, RSI, ADX, funding, BTC), dilatih ulang tiap tahun hanya dari data sebelumnya di 9 koin: win rate ETH 2022–2026 46–50%, rugi di keenam kombinasi jam dan SL.
- TP didekatkan (07.00, tren harian, SL 0,6 ATR, 2024–2026): win rate naik dari 48,6% (1:1) ke 88,6% (TP 0,1 × SL), hasilnya tetap −15,9R sampai −41,3R.

Kode: `scripts/harian-e.mjs`.

## Menyaring hari untuk aturan 21.00 (29 Des 2026)

**Kesimpulan: di ETH kira-kira impas, belum bisa dibedakan dari membuang hari secara acak.**

Dasar: masuk 21.00 WIB searah tren harian (EMA20), SL 0,6 ATR harian, 1:1, paling lama 24 jam. 16 saringan tunggal, 6 gabungan, dan 1 variasi TP 1:2 dinilai dari ETH, BTC, BNB, SOL Jul 2020 – 2023. Terpilih: ADX 4 jam di atas 25 dan funding tidak ramai ke arah yang sama (funding searah posisi di bawah 0,015% per 8 jam).

| | 2020–2023 | 2024–2026 |
|---|---|---|
| ETH tanpa saringan | −4,6R (1.279 trade) | −6,0R (1.091 trade) |
| ETH disaring | +7,9R (498 trade, win 48,0%) | +1,8R (512 trade, win 49,2%) |
| ETH, BTC, BNB, SOL disaring, per trade | +0,020R | −0,025R |
| XRP, ADA, DOGE, LTC, LINK disaring, per trade | −0,018R | −0,017R |

- Membuang hari secara acak menghasilkan angka ETH yang sama bagus atau lebih baik dalam 24% (2020–2023) dan 36% (2024–2026) percobaan.
- Turun terdalam di ETH sekitar 16,5R.

Kode: `scripts/saring-e.mjs`.

## Aturan 21.00 dengan untung dibiarkan jalan (29 Des 2026)

**Kesimpulan: arah terbaik sejauh ini dari semua uji versi E, tetapi belum terbukti dan bukan aturan ber-win rate tinggi.**

Entry 21.00 WIB searah EMA20 harian, tanpa TP. Keluar saat SL kena atau tren harian berbalik. 16 variasi (SL 0,6–3 ATR harian, SL tetap atau mengikuti harga, dengan atau tanpa saringan ADX dan funding). Dipilih dari ETH, BTC, BNB, SOL 2020–2023 menurut nilai t bulanan: SL 2 ATR yang mengikuti harga, dengan saringan.

| Terpilih | 2020–2023 | 2024–2026 |
|---|---|---|
| ETH | +9,4R (125 trade, win 37,6%) | +11,0R (108 trade, win 34,3%) |
| ETH, BTC, BNB, SOL | +67,7R (510 trade) | +33,3R (457 trade, win 33,9%, turun terdalam 21,4R) |
| XRP, ADA, DOGE, LTC, LINK | +13,0R | +1,0R (turun terdalam sekitar 33R) |

- 15 dari 16 variasi untung di empat koin pada kedua periode, dan 16 dari 16 untung di ETH pada kedua periode. Jadi hasilnya tidak bergantung pada satu pilihan angka.
- Nilai t bulanan empat koin: 2,44 lalu 1,29. Untung empat koin 2024–2026 hampir semuanya dari 2026 (2024 −2,5R, 2025 +3,6R, 2026 +31,6R).
- ETH 2024–2026 tanpa 3 trade terbaik: −1,2R. Posisi rata-rata bertahan sekitar 7 hari.
- Koin dan periode ini sudah dipakai menilai ide lain, jadi bukan data uji yang bersih.
- Fee maker 0,02% pada aturan 1:1 yang disaring: ETH +13,9R dan +8,5R, empat koin +61,8R dan −19,9R. Angka ini menganggap semua limit terisi.

Kode: `scripts/jalan-e.mjs`.

# Uji versi F: bagian sideways (29 Des 2026)

**Kesimpulan: tidak layak dipasang. Tidak satu pun dari 96 variasi untung di 2020–2023, dan tidak ada yang untung di kedua periode.**

Ide Zaenal: saat tren posisi ditahan (versi E), saat sideways main kecil bolak-balik di dalam rentang. Sideways = ADX 4 jam rendah. Long 10% dari batas bawah rentang, short 10% dari batas atas, SL di luar rentang, target minimal 1% dari harga, paling lama 7 hari. Biaya sama seperti uji versi E.

96 variasi: rentang 1/3/7 hari, limit di tepi atau tunggu harga memantul, SL 0,15/0,4 × lebar rentang di luar batas, TP di tengah atau di 80% rentang, ADX di bawah 20/25, ditutup atau tidak saat ADX naik di atas 25. Dipilih dari ETH, BTC, BNB, SOL Jul 2020 – 2023 menurut nilai t bulanan. Terpilih: rentang 7 hari, tunggu pantulan, SL 0,15, TP 80%, ADX di bawah 20.

| Terpilih, berdiri sendiri | 2020–2023 | 2024 – 27 Des 2026 |
|---|---|---|
| ETH | +7,8R (157 trade) | +11,0R (132 trade, win 35,6%) |
| ETH, BTC, BNB, SOL | −54,0R (595 trade) | +0,8R (525 trade, win 32,4%, turun terdalam 47,3R) |
| XRP, ADA, DOGE, LTC, LINK | −92,1R | −87,1R |

- Untung di empat koin: 0 dari 96 variasi (2020–2023), 1 dari 96 (2024–2026). Tanpa biaya pun tidak ada yang untung di keduanya, jadi masalahnya bukan hanya fee.
- ETH untung di kedua periode pada 4 dari 96 variasi. Itu sedikit dan tidak berulang di koin lain.
- Saringan ADX memang mengurangi rugi: aturan yang sama tanpa saringan −212,1R / −163,8R, hanya saat ADX di atas 25 −181,2R / −124,3R.

Digabung dengan versi E (sideways hanya saat koin itu tidak punya posisi tren, ditutup kalau posisi tren dibuka). Tren 25rb, sideways 15rb per trade, empat koin:

| | 2020–2023 | 2024–2026 |
|---|---|---|
| Tren saja | +1.686rb, turun terdalam 286rb | +833rb, turun terdalam 535rb |
| Sideways saja | −57rb (315 trade) | +363rb (302 trade), turun terdalam 361rb |
| Gabungan | +1.629rb, turun terdalam 300rb | +1.197rb, turun terdalam 610rb |

- Dalam bentuk gabungan, 2 dari 96 variasi untung di kedua periode pada empat koin, dan 0 dari 96 pada lima koin lain. Nilai t bulanan bagian sideways terpilih: −0,14 lalu 0,84.
- Dicek dengan hitungan terpisah untuk dua variasi di ETH: 927 trade, semuanya sama. Entry acak dengan jarak SL dan TP yang sama menghasilkan kira-kira nol sebelum biaya.
- Periode dan koin ini sudah berkali-kali dilihat, jadi bukan data uji yang bersih.

Kode: `scripts/sideways-f.mjs` (perlu keluaran `scripts/jalan-e.mjs`).
