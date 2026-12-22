# hashmarks

Viewer bookmark pribadi. Satu sumber (Chrome akun utama) diubah jadi `bookmarks.json`, lalu ditampilkan di halaman statis yang nyaman dipakai dengan remote Android TV maupun HP.

## Alur

```
Raindrop (akun 2) --export HTML, import ke Chrome utama--> folder "Raindrop" di Chrome utama
Chrome utama --Export bookmarks (HTML)--> convert.html --> bookmarks.json --> index.html (viewer)
```

Raindrop hanya perantara. Source of truth tetap Chrome akun utama. `bookmarks.json` adalah hasil turunan, boleh dihapus dan dibuat ulang kapan saja.

## Konvensi judul

Tag dan kategori ditulis di judul bookmark:

```
Plotly Documentation #data #viz #c-work
```

- `#c-<nama>` adalah kategori (awalan `c-` bisa diubah di halaman converter)
- `#<nama>` adalah tag
- keduanya dibuang dari judul tampilan dan diubah ke huruf kecil
- `C#` dan `#1` tidak dianggap tag

## Membuat bookmarks.json

1. Chrome desktop, akun utama: Bookmark manager, menu titik tiga, **Export bookmarks**.
2. Buka `convert.html`, pilih file HTML itu (file `Bookmarks` dari folder profil Chrome juga bisa).
3. Periksa ringkasan (duplikat, tanpa kategori, tag yang hanya dipakai sekali untuk cek typo), lalu unduh `bookmarks.json`.
4. Taruh di folder `data/` tempat viewer dihosting.

Duplikat digabung berdasarkan URL (tanpa `www.`, fragment, garis miring akhir, dan parameter `utm_*`). Bookmark di bawah folder bernama `Raindrop` ditandai sumber `raindrop`. Rename folder hasil import Raindrop di Chrome menjadi `Raindrop`. Sebelum import ulang, hapus dulu folder lama supaya tidak menumpuk.

Semua diproses di browser, tidak ada yang diunggah.

## Menjalankan lokal

Cukup file statis. Dari folder repo:

```
python -m http.server 8000
```

lalu buka `http://localhost:8000`. Tanpa `data/bookmarks.json`, viewer menampilkan `data/bookmarks.json.example` dengan pemberitahuan data contoh. Filter tersimpan di URL, jadi tombol Back dari bookmark kembali ke tampilan yang sama.

## Deploy

Repo ini tidak terikat ke satu host. `scripts/build.js` menyiapkan folder `dist/` dan menulis `config.js` dari satu environment variable:

| Variabel | Arti |
| --- | --- |
| `HASHMARKS_DATA_URL` | Alamat lengkap `bookmarks.json` di tempat lain. Kosong = viewer membaca `data/bookmarks.json` di sebelahnya. |

```
HASHMARKS_DATA_URL=https://host.example/jalur/bookmarks.json node scripts/build.js
```

Publikasikan isi `dist/` di host statis mana pun (Cloudflare Pages, Netlify, GitHub Actions, dll).

**Cloudflare Pages:** hubungkan repo ini, lalu isi

- Build command: `node scripts/build.js`
- Build output directory: `dist`
- Environment variable: `HASHMARKS_DATA_URL` (Settings, Variables and Secrets)

**Syarat server data:** HTTPS, dan mengirim header `Access-Control-Allow-Origin` (alamat situs viewer atau `*`). Tanpa itu browser memblokir permintaan, dan viewer menampilkan pesan error yang menyebut CORS.

**Alternatif tanpa variabel:** taruh viewer dan data di satu tempat (folder yang sama). Jalankan `node scripts/build.js` tanpa variabel, salin isi `dist/` ke host, lalu taruh `bookmarks.json` di `data/`. Semua path relatif, jadi tidak ada CORS dan tidak ada variabel.

## Privasi

- `data/*.json` ada di `.gitignore` supaya bookmark asli tidak ikut ter-commit.
- `config.js` adalah file publik di situs yang di-deploy. Siapa pun yang bisa membuka situs bisa membaca alamat data. Anggap alamat situs dan alamat data sebagai satu rahasia: pakai nama proyek atau domain yang tidak mudah ditebak, dan alamat data yang tidak mudah ditebak.
- Ini perlindungan lewat alamat, bukan login. Cocok untuk data yang hanya "tidak nyaman kalau dibagikan", bukan data sensitif.
- Halaman memakai `noindex` dan `no-referrer`.

## Tes

```
node tests/core.test.js
node tests/build.test.js
```

Lisensi: MIT
