# AR Navigasi WebXR

Project ini adalah aplikasi React + Three.js + WebXR untuk:

- melakukan localization AR menggunakan API Multiset
- menampilkan mesh hasil mapping dan navmesh
- mengelola target navigasi dari mode studio/editor
- menjalankan pengalaman AR navigation di perangkat mobile

Dokumen ini ditulis untuk membantu developer baru masuk ke codebase dengan cepat tanpa harus menebak-nebak alur aplikasi.

## Gambaran Singkat

Aplikasi punya dua mode utama:

- `Studio`
  Untuk authoring. Developer atau operator bisa melihat mesh hasil mapping, navmesh, target point, preview path, dan mengatur posisi point navigasi.
- `Navigasi`
  Untuk pengalaman AR di mobile. User memilih tujuan, melakukan localization, lalu mengikuti path yang dirender di scene AR.

Secara teknis, aplikasi ini menggabungkan empat domain:

- `WebXR` untuk session AR dan akses kamera
- `Three.js` untuk scene, mesh, material, dan rendering
- `Multiset VPS API` untuk autentikasi, localization, dan map details
- `three-pathfinding` untuk route di atas navmesh

## Fitur Utama

- Localization AR berbasis hasil tangkapan kamera perangkat
- Loading mesh hasil mapping dari Multiset
- Loading navmesh untuk area yang bisa dilewati
- Authoring target point langsung dari mode studio
- Preview route A* di editor
- AR navigation dengan pemilihan tujuan secara realtime
- Penyimpanan layout point ke `localStorage`
- Share layout navigasi dari desktop ke mobile lewat URL
- Branding terpisah untuk `Studio` dan `Navigasi`

## Stack Teknologi

- `React 19`
- `TypeScript`
- `Vite`
- `Three.js`
- `three-pathfinding`
- `Axios`
- `Tailwind CSS v4`

## Struktur Project

Struktur `src/` saat ini dibagi berdasarkan concern:

```text
src/
  app/
    App.tsx
    App.css
    brand.ts
    components/
      BrandMark.tsx
  assets/
  features/
    multiset/
      api.ts
      camera.ts
      config.ts
      index.ts
      types.ts
    navigation/
      index.ts
      navigationLayout.ts
      navigationPoints.ts
      navigationRoute.ts
      navigationScene.ts
  styles/
    index.css
  main.tsx
```

Penjelasan singkat:

- `src/app/App.tsx`
  Entry point utama aplikasi. Mengorkestrasi mode studio, mode navigasi, state global UI, session AR, localization, loading mesh, dan rendering route.
- `src/app/brand.ts`
  Konfigurasi branding untuk studio dan mobile navigation.
- `src/features/multiset/api.ts`
  Wrapper request ke endpoint Multiset.
- `src/features/multiset/camera.ts`
  Utility untuk membaca kamera WebXR dan mengubah texture kamera menjadi image blob.
- `src/features/navigation/navigationLayout.ts`
  Normalisasi layout point, parsing payload, dan persistence layout.
- `src/features/navigation/navigationPoints.ts`
  Definisi point default dan helper posisi awal.
- `src/features/navigation/navigationRoute.ts`
  Builder visual route di Three.js.
- `src/features/navigation/navigationScene.ts`
  Helper object scene seperti label sprite, point object, dan disposal geometry/material.

## Alur Aplikasi

### 1. Inisialisasi

Saat aplikasi hidup:

- `App.tsx` menentukan mode awal berdasarkan query param `mode` atau ukuran layar
- renderer Three.js, camera, controls, gizmo, dan pathfinding diinisialisasi
- `ARButton` dibuat oleh WebXR dan dipasang ke container navigasi

### 2. Mode Studio

Saat mode studio aktif:

- app akan mengautentikasi ke Multiset
- detail map diambil dari API
- mesh hasil mapping diunduh dan ditampilkan
- navmesh dimuat
- target point dan preview route dirender di scene

Studio dipakai untuk:

- menambah target baru
- memindahkan point
- mengganti label
- mengatur offset label
- melihat preview route
- membagikan layout ke mobile

### 3. Mode Navigasi

Saat mode navigasi aktif:

- app menyiapkan token akses
- user masuk ke session AR
- user menekan tombol capture untuk localization
- hasil localization dipakai untuk menyelaraskan mesh ke dunia AR
- route dihitung dari posisi user ke target aktif
- route dirender di scene dan diperbarui berkala

## Setup Development

### 1. Install dependency

```bash
npm install
```

### 2. Isi konfigurasi Multiset

Edit file `src/features/multiset/config.ts`:

```ts
export const CLIENT_ID = "YOUR_CLIENT_ID";
export const CLIENT_SECRET = "YOUR_CLIENT_SECRET";
export const CURRENT_MAP_TYPE = "map";
export const CODE = "YOUR_MAP_CODE";
```

Nilai penting:

- `CLIENT_ID`: kredensial client dari Multiset
- `CLIENT_SECRET`: secret client dari Multiset
- `CURRENT_MAP_TYPE`: `map` atau `map-set`
- `CODE`: kode map atau map-set yang akan dipakai

### 3. Jalankan development server

```bash
npm run dev -- --host
```

Catatan:

- WebXR butuh konteks aman (`https` atau localhost yang didukung browser)
- untuk pengujian mobile, buka URL dari perangkat yang mendukung WebXR

### 4. Build production

```bash
npm run build
```

### 5. Preview build

```bash
npm run preview
```

## Konfigurasi yang Sering Diubah

### Branding

Ubah di `src/app/brand.ts`:

- nama studio/client
- label mode studio
- label mode navigasi
- judul navigasi mobile
- logo atau inisial brand

### Target Point Default

Ubah di `src/features/navigation/navigationPoints.ts`:

- label default
- hint default
- warna marker
- posisi awal target

### Parameter Visual Route

Di runtime, beberapa parameter bisa diubah dari panel studio, misalnya:

- opacity navmesh
- offset path dari lantai
- ketebalan route
- chevron gap
- reroute threshold
- redraw threshold

## Persistence dan Share Layout

Layout navigasi disimpan dalam dua cara:

- `localStorage`
  Untuk penyimpanan lokal saat development atau authoring cepat
- query param `layout`
  Untuk membagikan hasil layout dari desktop ke mobile

Payload layout dikelola oleh `src/features/navigation/navigationLayout.ts`.

## Catatan Penting Soal Keamanan

Saat ini kredensial masih dibaca dari `src/features/multiset/config.ts`.

Ini aman untuk development lokal, tetapi tidak ideal untuk repository publik atau deployment production. Untuk environment yang lebih aman, langkah yang direkomendasikan:

- pindahkan `CLIENT_ID` dan `CLIENT_SECRET` ke environment variable
- buat `.env.example`
- baca nilai credential lewat `import.meta.env`
- jangan commit secret ke GitHub

## Scripts

- `npm run dev`
  Menjalankan Vite dev server
- `npm run build`
  Build TypeScript + Vite production bundle
- `npm run preview`
  Menjalankan preview hasil build
- `npm run lint`
  Menjalankan ESLint

## Troubleshooting

### AR button tidak muncul

Periksa hal berikut:

- browser mendukung WebXR
- perangkat memberi izin kamera
- halaman dibuka lewat konteks aman

### Mesh tidak tampil

Kemungkinan penyebab:

- `CODE` salah
- token gagal didapat
- `mapDetails` tidak valid
- `fileDownload` gagal menghasilkan URL mesh

### Localization gagal

Periksa:

- pencahayaan lingkungan
- kamera mengarah ke area yang sudah dipetakan
- map code benar
- koneksi internet stabil

### Route tidak muncul

Periksa:

- `poseResult` sudah ada
- navmesh berhasil dimuat
- target point berada di area walkable
- posisi user masih berada di navmesh

## Dokumen Lanjutan

Untuk penjelasan arsitektur yang lebih detail, baca:

- `docs/ARSITEKTUR.md`
