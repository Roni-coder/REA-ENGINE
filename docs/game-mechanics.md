# Game Mechanics — Mahjong Ways (PG Soft)

Dokumen ini memodelkan mekanisme permainan yang terverifikasi untuk menjadi spesifikasi engine simulasi mandiri pada Tahap 5.

## A. Game Board

- **Status:** `VERIFIED`
- **Grid:** `5` reels (kolom) × `4` rows (baris) = `20` posisi sel.
- **Sistem Ways:** `1,024` ways tetap (`4^5 = 1,024`).
- **Aturan Kemenangan:** Simbol yang sama (atau Wild) muncul pada minimal `3` reel berurutan dimulai dari reel paling kiri (reel 1 → 2 → 3 → 4 → 5).

## B. Cascading Mechanism

- **Status:** `VERIFIED`
- **Urutan per putaran:**
  1. Evaluasi semua kombinasi menang `1,024 ways` pada grid saat ini.
  2. Jika tidak ada kemenangan, putaran berakhir (reset multiplier untuk putaran berikutnya).
  3. Tandai semua simbol yang terlibat dalam kombinasi menang.
  4. Simbol **Gold-Plated** yang ikut menang ditransformasikan menjadi **Wild** (tidak langsung dihapus).
  5. Simbol pemenang biasa (dan Wild yang ikut menang pada cascade ini) dihapus dari grid.
  6. Simbol di atas setiap posisi kosong jatuh ke bawah mengisi celah.
  7. Posisi kosong paling atas diisi simbol baru.
  8. Naikkan tingkat multiplier sesuai tabel progresi, lalu ulangi evaluasi kemenangan.

## C. Multiplier Progression

- **Status:** `VERIFIED` (SlotCatalog & BigWinBoard)

| Tingkat Cascade | Base Game | Free Spins |
| --- | --- | --- |
| Win awal (cascade 0) | `x1` | `x2` |
| Cascade 1 | `x2` | `x4` |
| Cascade 2 | `x3` | `x6` |
| Cascade 3+ | `x5` (cap) | `x10` (cap) |

- Pada **Base Game**, multiplier di-reset ke `x1` saat spin baru dimulai.
- Pada **Free Spins**, multiplier di-reset ke `x2` saat free spin baru dimulai.

## D. Gold-Plated Symbols

- **Status:** `VERIFIED`
- **Lokasi Kemunculan:** Hanya pada **reel 2, 3, dan 4** (tiga reel tengah).
- **Transformasi:** Ketika simbol berlapis emas menjadi bagian dari kombinasi menang, simbol tersebut berubah menjadi **Wild (Gold Ingot)** untuk cascade berikutnya.
- **Perilaku Wild Berikutnya:** Apabila Wild hasil transformasi tersebut ikut dalam kombinasi menang pada cascade berikutnya, Wild dihapus seperti simbol reguler lainnya.

## E. Free Spins

- **Status:** `VERIFIED`
- **Pemicu:** `3` simbol **Scatter** muncul dalam satu spin atau dalam satu rangkaian cascade memicu **`12` free spins**.
- **Bonus Scatter Tambahan:** Setiap Scatter tambahan di atas 3 menambahkan **`+2` free spins** (sumber: SlotCatalog, Casino City).
- **Retrigger:** Free Spins dapat di-retrigger selama mode bonus berlangsung.
- **Efek Multiplier:** Seluruh nilai multiplier digandakan (`x2`, `x4`, `x6`, `x10`).
