# Website Analysis — Mahjong Ways Research

## Tujuan & Ruang Lingkup

Dokumen ini mencatat hasil inspeksi website referensi publik untuk penelitian **Mahjong Ways (PG Soft)**. Semua temuan dipisahkan dengan label `VERIFIED`, `OBSERVED`, `INFERRED`, dan `UNKNOWN`. Tidak ada upaya melewati autentikasi, Cloudflare bot challenge, atau proteksi akses.

## Target Website

| Target | URL | Status Akses Langsung | Status Konten Publik |
| --- | --- | --- | --- |
| BigWinBoard | `https://www.bigwinboard.com/mahjong-ways-pg-soft-slot-review/` | `HTTP/2 403` (`cf-mitigated: challenge`) | Terbaca via `google:browse` |
| SlotCatalog | `https://slotcatalog.com/en/slots/Mahjong-Ways` | `HTTP/2 403` (`cf-mitigated: challenge`) | Terbaca via `google:browse` |
| PG Soft PDF (Ref) | `https://www.pgsoft.com/uploads/Games/Pdf/MahjongWays_Gameinformation_EN.pdf` | `HTTP 200` (`application/pdf`, `24,646,622` bytes) | Terunduh lokal di `/tmp/` |

## Temuan BigWinBoard

- **Status Proteksi (`VERIFIED`):** Permintaan `curl` dan navigasi browser sandbox sama-sama menerima respons `HTTP/2 403` dari `cloudflare` dengan header `cf-mitigated: challenge`, `x-frame-options: SAMEORIGIN`, dan halaman berjudul *"Just a moment..."*.
- **Struktur Halaman (`OBSERVED`):** Halaman review menampilkan navigasi utama (Slots, Bonuses, Crypto, Rankings, Providers, Live Casino, Big Wins, Forum, News, Tournaments), panel status/demo (`Free Play`, counter pemain aktif), panel statistik game (RTP, Max Win, Volatility, Layout, Min/Max bet), bagian ulasan editorial, serta bagian komentar pengguna.
- **Indikasi CMS (`INFERRED`):** URL gambar unggulan menggunakan pola path `/wp-content/uploads/2025/12/Mahjong-Ways-slot-feat.jpg`, yang mengindikasikan penggunaan WordPress.
- **Framework Frontend, CSS, JS, dan Iframe Demo (`UNKNOWN`):** Tidak dapat diverifikasi langsung karena DOM mentah terhalang Cloudflare challenge. Penggunaan React, Canvas, atau WebGL tidak disimpulkan tanpa bukti.

## Temuan SlotCatalog

- **Status Proteksi (`VERIFIED`):** Permintaan `curl` menerima `HTTP/2 403` dari `cloudflare` dengan header `cf-mitigated: challenge` dan `x-frame-options: SAMEORIGIN`.
- **Struktur Halaman (`OBSERVED`):** Halaman menampilkan metadata ringkas (Provider, RTP, Variance, Max Win, Betways, Release Date, SlotRank), tombol *Play Demo for free*, tabel atribut teknis lengkap, ulasan mekanisme permainan, galeri tangkapan layar (Start Screen, Reel Screen, Win Screen 1–3), serta daftar ketersediaan negara.
- **Framework Frontend, CSS, JS, dan Iframe Demo (`UNKNOWN`):** DOM mentah, bundle script, stylesheet, dan URL `iframe` demo tidak dapat diverifikasi langsung.

## Keterbatasan

- Inspeksi DOM, `<script>`, `<link>`, dan network trace runtime pada kedua website review tidak dapat diselesaikan dari VM remote tanpa melewati Cloudflare bot check.
- Untuk melengkapi audit DOM/iframe, diperlukan file `.har` atau *Save Page As* dari sesi browser pengguna lokal yang sah.
