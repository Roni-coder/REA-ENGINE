---
title: REA APK Studio
emoji: 🔍
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
---

# REA APK Studio

Web app untuk menganalisis file APK menggunakan **REA**, **JADX**, pembaca simbol native (`nm`), dan **Gemini AI** untuk menyusun alur workflow dalam Bahasa Indonesia.

## Menjalankan di Hugging Face Spaces
1. Buat Space baru di [huggingface.co/new-space](https://huggingface.co/new-space) dengan SDK **Docker**.
2. Unggah isi folder `apk-studio/` ke Space tersebut (termasuk `Dockerfile`, `package.json`, `server.js`, `public/index.html`, dan `README.md` ini).
3. Opsional: buka **Settings → Variables and secrets**, lalu tambahkan secret **`GEMINI_API_KEY`** agar pengguna tidak perlu mengisi API key secara manual di browser.
4. Tunggu build Docker selesai, lalu buka URL publik Space Anda.
