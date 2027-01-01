# React Architecture — Mahjong Ways Reconstruction & Research App

## Peringatan Penting

> **Simulation Disclaimer:** Seluruh engine simulasi dalam arsitektur ini adalah **simulasi lokal mandiri** berbasis aturan publik yang terverifikasi. Engine ini **bukan** RNG asli PG Soft dan tidak terhubung ke server atau API rahasia mana pun.

## Stack yang Direncanakan

- **React** + **TypeScript** + **Vite**
- Antarmuka responsif (mendukung orientasi mobile portrait & desktop dashboard)
- Dataset JSON lokal (termasuk label status verifikasi `VERIFIED` / `OBSERVED` / `UNKNOWN`)
- Aset visual SVG/CSS prosedural buatan sendiri (bukan aset proprietary PG Soft)

## Pemisahan Lapisan (Separation of Concerns)

1. **`src/data/`** — Dataset JSON lokal: katalog simbol, konfigurasi multiplier, metadata discrepancy, evidence log, dan placeholder paytable.
2. **`src/rules/`** — Aturan permainan murni (*pure functions*): evaluasi `1,024 ways` kiri-ke-kanan, aturan transformasi Gold-Plated → Wild, aturan pemicu & retrigger Free Spins.
3. **`src/simulation/`** — Engine simulasi mandiri (berlabel *local simulation*): pembangkit grid acak lokal, pelacakan state putaran, cascade step generator, dan replay recorder.
4. **`src/components/`** — Lapisan visual & UI React modular yang tidak menyimpan logika perhitungan kemenangan di dalam komponen.

## Rencana Modul & Komponen

### Komponen Visual & UI
- **`GameBoard`** — Render grid `5x4` (`20` posisi sel), highlight kombinasi menang, dan indikator cascade.
- **`MahjongTile`** — Komponen ubin Mahjong prosedural dengan state normal, `gold-plated`, `wild`, `scatter`, `winning`, dan `clearing`.
- **`SymbolLibrary`** — Galeri dokumentasi seluruh simbol (`8` reguler, Wild, Scatter) beserta label status verifikasi.
- **`WinAnalyzer`** — Panel rincian kombinasi menang per way, jumlah simbol, nilai dasar, multiplier aktif, dan total pembayaran.
- **`PaytableViewer`** — Penampil paytable yang secara eksplisit menandai nilai `UNKNOWN` dan `OBSERVED`.
- **`SpinHistory`** — Daftar riwayat spin simulasi beserta ringkasan cascade, multiplier puncak, dan status Free Spins.
- **`ReplaySystem`** — Pemutar ulang langkah demi langkah untuk setiap spin & rangkaian cascade yang tersimpan di riwayat lokal.
- **`ResearchDashboard`** — Dashboard utama yang menyatukan panel simulasi, dokumentasi mekanisme, discrepancy sumber, dan evidence log.

### Engine Logika & Simulasi (Non-UI)
- **`SpinEngine`** — Mengatur siklus satu spin lokal (Base Game atau Free Spin), taruhan simulasi, dan pembentukan grid awal.
- **`CascadeEngine`** — Menjalankan loop penghapusan simbol menang, transformasi Gold-Plated → Wild pada reel 2–4, gravitasi jatuh, dan pengisian sel kosong.
- **`MultiplierEngine`** — Mengelola progresi multiplier Base Game (`x1, x2, x3, x5`) dan Free Spins (`x2, x4, x6, x10`) beserta aturan reset.
- **`FreeSpinEngine`** — Mendeteksi `3+` Scatter, memberikan `12` Free Spins (`+2` per Scatter tambahan), serta mengelola retrigger.
