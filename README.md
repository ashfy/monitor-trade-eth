# Monitor Trade ETH

Web app untuk memantau setup trading ETH/USDT futures harian: chart live dengan level setup, deteksi trigger otomatis, hitung ukuran posisi, jurnal dan statistik, plus notifikasi Telegram.

App ini **hanya memantau dan mencatat**. Order tetap dipasang sendiri di Binance, jadi tidak ada API key trading yang disimpan.

## Isi project

```
index.html              Web app (GitHub Pages)
assets/engine.js        Mesin aturan trade (dipakai web app dan monitor)
assets/app.js           Logika web app
assets/style.css        Tampilan
scripts/monitor.mjs     Monitor server, dijalankan GitHub Actions tiap 5 menit
.github/workflows/      Jadwal monitor
data/config.json        Aturan trading (risiko, kurs, leverage, rasio minimal, dst.)
data/setup.json         Setup hari ini (diisi dari web app)
data/journal.json       Jurnal trade (sudah berisi 6 trade 9–14 Nov)
data/state.json         Status terakhir dari monitor server
tests/                  Tes mesin aturan (npm test)
```

## Aturan yang dijalankan mesin

1. **Rejection:** harga harus masuk zona dulu, lalu candle 15M tutup kembali melewati trigger.
2. **Breakout / breakdown:** candle 15M tutup menyeberangi trigger. Kalau harga sudah di seberang trigger sejak awal, tidak dihitung.
3. **Entry:** limit di harga tutup candle konfirmasi (bisa diganti ke level trigger di tab Atur).
4. **Rasio minimal 1:1,3** dihitung ulang dari harga entry. Di bawah itu, setup dilewati.
5. **Jendela isi 30 menit** (2 candle). Tidak terisi berarti batal.
6. **Satu trade per hari.** Setelah satu order terisi, setup lain tidak dipakai.
7. **Batas trigger 23.00 WIB.** Posisi yang sudah terbuka tetap dipantau sampai kena SL atau TP.
8. Kalau SL dan TP tersentuh di candle yang sama, hasilnya dihitung **SL** (konservatif). Di candle tempat limit terisi, hanya SL yang dicek.
9. Ukuran posisi = risiko ÷ jarak SL. Fee 0,05% per sisi.

## Cara pasang (sekali saja)

1. **Buat repo baru** di GitHub, misalnya `monitor-trade-eth`, dengan visibilitas **Public**. GitHub Pages dan menit Actions gratis hanya untuk repo publik di akun gratis.
2. **Upload semua isi folder ini** ke repo (tombol *Add file → Upload files*, atau `git push`).
3. **Aktifkan GitHub Pages:** *Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`*. Web app akan ada di `https://<username>.github.io/monitor-trade-eth/`.
4. **Izinkan Actions menulis ke repo:** *Settings → Actions → General → Workflow permissions → Read and write permissions*.
5. **Buat token untuk web app:** *Settings akun → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token*. Pilih *Only select repositories* → repo ini, lalu *Repository permissions → Contents: Read and write*. Tempel token di tab **Atur** web app. Token hanya disimpan di browser itu.
6. **Notifikasi Telegram (opsional):**
   - Chat `@BotFather`, kirim `/newbot`, simpan token bot.
   - Kirim pesan apa saja ke bot barumu, buka `https://api.telegram.org/bot<TOKEN>/getUpdates`, catat angka `chat.id`.
   - Di repo: *Settings → Secrets and variables → Actions → New repository secret*: `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_CHAT_ID`.
7. **Tes monitor:** tab *Actions → Monitor trade → Run workflow*. Kalau hijau, monitor sudah jalan otomatis tiap 5 menit.

## Pemakaian harian

1. Buka tab **Setup**, isi tanggal dan level setup A / B, lalu **Simpan ke GitHub**.
2. Tab **Pantau** menampilkan chart, status, dan kejadian. Saat trigger terpenuhi, kartu status memberi tahu harga limit, SL, TP, dan ukuran posisi yang harus dipasang di Binance. Telegram juga mengirim pesan yang sama.
3. Saat TP atau SL kena, trade otomatis masuk ke **Jurnal**. Kalau hasil di Binance berbeda, tekan **ubah** dan isi P/L sebenarnya.

## Batasan yang perlu diketahui

- **Jadwal GitHub Actions tidak tepat waktu.** Cron 5 menit sering telat 5–15 menit, kadang lebih saat GitHub sibuk. Web app yang sedang dibuka di HP menghitung ulang tiap 15 detik, jadi untuk momen penting lebih cepat lihat di app.
- **Binance Futures menolak server di AS**, termasuk server GitHub Actions. Monitor server otomatis memakai harga **spot** Binance (`data-api.binance.vision`), yang biasanya selisih beberapa dolar dari perp. Web app mencoba Futures dulu, lalu pindah ke Spot kalau Futures tidak bisa diakses dari jaringanmu. Sumber data selalu ditulis di pesan Telegram dan di app.
- **Repo publik berarti jurnal juga publik.** Token dan secret Telegram tidak ikut terlihat.
- **GitHub mematikan jadwal workflow** kalau repo tidak ada aktivitas selama 60 hari. Menyimpan setup dari web app sudah dihitung sebagai aktivitas.
- Hasil di app adalah simulasi dari candle 15M. Pucuk harga di Binance bisa berbeda, terutama kalau SL atau TP hanya tersentuh tipis. Selalu cocokkan dengan Order History.
- Ini alat bantu disiplin, bukan nasihat keuangan.

## Tes

```bash
npm test
```

Tes memakai candle nyata 15 Nov 2026 dan beberapa kasus buatan (long breakout, rasio kurang, tidak menyeberang, SL dan TP di candle yang sama, lewat batas waktu).
