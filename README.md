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

## Menjalankan viewer

Cukup file statis, tanpa build. Coba lokal:

```
python -m http.server 8000
```

lalu buka `http://localhost:8000`. Tanpa `data/bookmarks.json`, viewer menampilkan `data/bookmarks.json.example` dengan pemberitahuan data contoh. Filter tersimpan di URL, jadi tombol Back dari bookmark kembali ke tampilan yang sama.

## Privasi

`data/*.json` ada di `.gitignore` supaya bookmark asli tidak ikut ter-commit. Halaman memakai `noindex` dan `no-referrer`. Kalau di-host publik, anggap isinya terlihat oleh siapa pun yang tahu URL-nya.

## Tes

```
node tests/core.test.js
```

Lisensi: MIT
