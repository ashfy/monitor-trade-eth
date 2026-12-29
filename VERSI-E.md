# Versi E: ikut tren harian di 4 koin

Simulasi 30 hari di ETH, BTC, BNB, dan SOL. Risiko 25rb per trade, modal simulasi 500rb. Aturan dikunci sejak hari pertama. Hasil backtest ada di `BACKTEST.md`; belum terbukti untung.

1. **Cek sekali sehari pukul 21.00 WIB.** Maksimal satu posisi per koin, jadi paling banyak empat posisi bersamaan (risiko awal 100rb).
2. **Arah:** long kalau penutupan harian terakhir di atas EMA20 harian, short kalau di bawah.
3. **Libur** kalau ADX 4 jam tidak di atas 25, atau funding searah posisi 0,015% ke atas.
4. **Entry** di harga penutupan candle 15M pukul 21.00.
5. **SL** 2 × ATR(14) harian dari entry, lalu mengikuti harga terbaik dengan jarak yang sama. SL tidak pernah mundur.
6. **Tanpa TP.** Keluar saat SL kena, atau saat cek 21.00 menunjukkan tren harian berbalik. Kalau tren berbalik, posisi arah baru bisa langsung dibuka di cek yang sama. Kalau SL kena, tunggu cek berikutnya.
7. **Biaya:** fee 0,05% per sisi, slippage 0,02% saat keluar, dan funding.
8. Setelah 30 hari tidak ada posisi baru. Posisi yang masih terbuka diikuti sampai selesai.

Kode: `assets/versie.js`, status dan jurnal di `data/forward-e.json`.
