# Membuat assets/huruf.js: huruf Inter (lisensi SIL OFL 1.1) dalam bentuk titik, untuk gambar chart Telegram.
# Jalankan hanya kalau ukuran atau daftar karakter berubah: python3 scripts/buat-huruf.py
import base64, json
from PIL import Image, ImageDraw, ImageFont
DIR = "/usr/share/fonts/opentype/inter/"
CH = [chr(c) for c in range(32, 127)] + list("–−·≈±→…")
out = {}
for nama, berkas, ukuran in [("judul", "Inter-Bold.otf", 46), ("tebal", "Inter-SemiBold.otf", 29), ("biasa", "Inter-Regular.otf", 27), ("kecil", "Inter-SemiBold.otf", 24), ("sumbu", "Inter-Regular.otf", 23)]:
    f = ImageFont.truetype(DIR + berkas, ukuran, layout_engine=ImageFont.Layout.BASIC)
    glyph, titik = {}, []
    for c in CH:
        x0, y0, x1, y1 = f.getbbox(c, anchor="ls")
        w, h = max(0, x1 - x0), max(0, y1 - y0)
        if c == " ": w = h = 0
        glyph[c] = [round(f.getlength(c), 2), x0, y0, w, h, len(titik)]
        if w and h:
            im = Image.new("L", (w, h)); ImageDraw.Draw(im).text((-x0, -y0), c, font=f, fill=255, anchor="ls")
            titik += [round(v / 17) for v in im.tobytes()]
    if len(titik) % 2: titik.append(0)
    data = bytes((titik[i] << 4) | titik[i + 1] for i in range(0, len(titik), 2))
    out[nama] = {"g": glyph, "d": base64.b64encode(data).decode()}
with open("assets/huruf.js", "w") as w:
    w.write("// Dibuat oleh scripts/buat-huruf.py, jangan diubah manual. Huruf Inter, lisensi SIL OFL 1.1 (https://github.com/rsms/inter).\n")
    w.write("// g: karakter -> [lebar maju, x, y, lebar, tinggi, awal data], d: tingkat terang 4 bit.\n")
    w.write("export const HURUF = " + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n")
