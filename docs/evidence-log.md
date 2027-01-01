# Evidence Log — Mahjong Ways Research

Setiap entri mencatat sumber, URL, jenis bukti, status verifikasi, dan keterbatasan.

| ID | Sumber | URL | Jenis Bukti | Status | Keterbatasan |
| --- | --- | --- | --- | --- | --- |
| `EV-01` | BigWinBoard | `https://www.bigwinboard.com/mahjong-ways-pg-soft-slot-review/` | Ekstraksi konten publik (`google:browse`) | `OBSERVED` | Akses langsung `curl`/browser terhalang Cloudflare `403` |
| `EV-02` | BigWinBoard HTTP | `https://www.bigwinboard.com/mahjong-ways-pg-soft-slot-review/` | Respons HTTP langsung (`curl -D`) | `VERIFIED` | Hanya header `403 cf-mitigated: challenge` |
| `EV-03` | BigWinBoard Browser | `https://www.bigwinboard.com/mahjong-ways-pg-soft-slot-review/` | Navigasi browser sandbox | `VERIFIED` | Berhenti di halaman *"Just a moment..."* Cloudflare |
| `EV-04` | SlotCatalog | `https://slotcatalog.com/en/slots/Mahjong-Ways` | Ekstraksi konten publik (`google:browse`) | `OBSERVED` | Akses langsung `curl` terhalang Cloudflare `403` |
| `EV-05` | SlotCatalog HTTP | `https://slotcatalog.com/en/slots/Mahjong-Ways` | Respons HTTP langsung (`curl -D`) | `VERIFIED` | Hanya header `403 cf-mitigated: challenge` |
| `EV-06` | PG Soft Official PDF | `https://www.pgsoft.com/uploads/Games/Pdf/MahjongWays_Gameinformation_EN.pdf` | Unduhan HTTP langsung (`200`, `24,646,622` bytes) | `VERIFIED` | Isi teks/tabel di dalam PDF belum diekstrak |
| `EV-07` | PG Soft Legacy PDF | `https://www.pgsoft.com/uploads/GamesResource/ab4466ec-4093-4994-b68f-be7ce48f68fa.pdf` | Snippet hasil pencarian (Desember 2019) | `OBSERVED` | Belum diunduh penuh |
| `EV-08` | Casino City | `https://online.casinocity.com/slots/game/mahjong-ways/` | Snippet hasil pencarian publik | `OBSERVED` | Sumber sekunder |

## Klasifikasi Label

- **`VERIFIED`**: Terkonfirmasi langsung dari respons HTTP/metadata resmi atau konsisten di lintas sumber utama.
- **`OBSERVED`**: Teramati dari konten halaman publik atau snippet pencarian, namun belum diverifikasi langsung dari file primer.
- **`INFERRED`**: Kesimpulan logis dari pola yang diamati (misalnya `/wp-content/` → WordPress).
- **`UNKNOWN`**: Belum tersedia buktinya; tidak boleh diasumsikan atau dikarang.
