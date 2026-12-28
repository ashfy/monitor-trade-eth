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
