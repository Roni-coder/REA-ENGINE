# Game Analysis — Mahjong Ways (PG Soft)

## Ringkasan Game

**Mahjong Ways** adalah video slot bertema ubin Mahjong Tiongkok yang dikembangkan oleh **PG Soft (Pocket Games Soft)**. Analisis ini menggunakan data publik terverifikasi dan memisahkan secara tegas antara fakta, observasi, inferensi, dan hal yang belum diketahui.

## Spesifikasi Teknis

| Parameter | Nilai | Status | Sumber |
| --- | --- | --- | --- |
| Provider | PG Soft (Pocket Games Soft) | `VERIFIED` | PG Soft PDF, SlotCatalog, BigWinBoard |
| Release Date | `2019-12-04` vs `2022-02-25` | `VERIFIED` (discrepancy) | SlotCatalog / BigWinBoard |
| Technology | `JS, HTML5` | `OBSERVED` | SlotCatalog |
| Game Size | `10.3 MB` | `OBSERVED` | SlotCatalog |
| Grid / Layout | `5` reels × `4` rows (`5x4`) | `VERIFIED` | PG Soft PDF, SlotCatalog, BigWinBoard |
| Betways | `1,024` fixed ways (base bet `20`) | `VERIFIED` | PG Soft PDF, SlotCatalog, BigWinBoard |
| RTP | `96.92%` | `VERIFIED` | SlotCatalog, BigWinBoard |
| Volatility / Variance | `Medium` | `VERIFIED` | SlotCatalog, BigWinBoard |
| Max Win | `25,000x` vs `2,893x` | `VERIFIED` (discrepancy) | SlotCatalog / BigWinBoard |
| Hit Frequency | `28.54%` (~1 dalam 3.5 spin) | `OBSERVED` | SlotCatalog (`N/A` di BigWinBoard) |
| Bonus Frequency | ~1 dalam 204 spin | `OBSERVED` | SlotCatalog (`N/A` di BigWinBoard) |
| Bet Range | `0.10–100` (BigWinBoard), `0.2–50` / `€0.60–€180` (SlotCatalog) | `OBSERVED` | Bervariasi tergantung konfigurasi operator |
| Autoplay & Turbo | Mode Turbo + Autoplay `10–1,000` spin | `OBSERVED` | SlotCatalog |

## Source Discrepancy

| Bidang | BigWinBoard | SlotCatalog | Status Verifikasi | Catatan |
| --- | --- | --- | --- | --- |
| Release Date | `2022-02-25` | `2019-12-04` | Belum diselesaikan | PG Soft PDF lama bertanggal `2019-12-10`, menguatkan rilis awal akhir 2019 (`INFERRED`). |
| Max Win | `2,893x` | `25,000x` | Belum diselesaikan | Perlu verifikasi dari tabel teks resmi PDF PG Soft / informasi rules in-game. |

## Catatan Arsitektur Client-Server

- Permainan slot daring komersial menghitung hasil putaran (RNG) dan saldo di sisi server.
- Rekonstruksi React pada proyek ini **bukan** kloning RNG asli PG Soft, melainkan simulasi mekanisme lokal mandiri untuk tujuan dokumentasi dan visualisasi.
