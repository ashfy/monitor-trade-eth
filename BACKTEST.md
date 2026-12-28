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
