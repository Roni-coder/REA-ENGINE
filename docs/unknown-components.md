# Unknown Components — Mahjong Ways Research

Daftar komponen dan fakta yang **belum diketahui** dan **tidak boleh dikarang**.

| ID | Komponen / Fakta | Status | Alasan Belum Diketahui | Cara Memverifikasi Secara Sah |
| --- | --- | --- | --- | --- |
| `UNK-01` | Paytable eksak 3/4/5-of-a-kind per simbol | `UNKNOWN` | Tabel angka belum diekstrak dari PDF resmi PG Soft | Ekstrak teks/gambar dari `MahjongWays_Gameinformation_EN.pdf` |
| `UNK-02` | Identifikasi rinci 7 simbol reguler selain ubin hijau tertinggi | `UNKNOWN` | Halaman review tidak merinci nama tiap ubin | Periksa paytable resmi PG Soft |
| `UNK-03` | DOM, CSS, JS, dan URL `iframe` demo BigWinBoard & SlotCatalog | `UNKNOWN` | Diblokir Cloudflare bot challenge (`HTTP 403`) | Capture `.har` / *Save Page As* dari browser pengguna |
| `UNK-04` | Daftar sprite sheets, audio, fonts, dan JSON config game client | `UNKNOWN` | Bundle runtime HTML5 tidak diakses | Inspeksi capture sah dari sesi demo publik |
| `UNK-05` | Penyelesaian discrepancy `Release Date` (`2019-12-04` vs `2022-02-25`) | `UNKNOWN` | Perbedaan antar situs review | Konfirmasi metadata resmi PG Soft |
| `UNK-06` | Penyelesaian discrepancy `Max Win` (`25,000x` vs `2,893x`) | `UNKNOWN` | Perbedaan antar situs review | Konfirmasi dari PDF/rules resmi PG Soft |
| `UNK-07` | Bobot simbol (reel strips) dan peluang kemunculan Gold-Plated Symbols | `UNKNOWN` | Parameter internal server-side | Tidak dapat diperoleh dari observasi publik |
| `UNK-08` | Algoritma RNG internal & backend API | `UNKNOWN` | Bersifat server-side dan proprietary | Di luar ruang lingkup (tidak diakses) |
