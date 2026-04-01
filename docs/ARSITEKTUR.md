# Arsitektur Aplikasi

Dokumen ini membahas arsitektur internal project dari sudut pandang developer yang akan melakukan maintenance, menambah fitur, atau merapikan codebase.

## Tujuan Arsitektur

Codebase ini dirancang untuk memisahkan empat concern utama:

- `app`
  Lapisan orchestration UI dan state aplikasi.
- `features/multiset`
  Integrasi ke service eksternal Multiset.
- `features/navigation`
  Domain navigasi, layout point, dan visual route.
- `styles`
  Global style aplikasi.

Pemisahan ini penting karena aplikasi punya dua karakter sekaligus:

- aplikasi authoring/editor untuk desktop
- aplikasi navigasi AR untuk mobile

Kalau semua logic ditaruh di satu file, perubahan kecil di UI bisa berisiko merusak flow localization atau route rendering.

## Peta Modul

### `src/app/App.tsx`

File ini adalah composition root.

Tanggung jawab utamanya:

- menentukan mode awal aplikasi
- mengelola state React lintas feature
- menginisialisasi renderer, scene, camera, controls, dan AR session
- menghubungkan hasil localization ke transform mesh di scene
- menghubungkan UI studio dan UI navigasi ke domain navigation

Aturan praktis:

- business rule spesifik navigasi sebaiknya tidak bertambah terus di file ini
- helper yang bisa berdiri sendiri sebaiknya dipindahkan ke `features/*`
- kalau JSX makin panjang, pecah ke komponen presentational

### `src/features/multiset`

Folder ini membungkus semua hal yang spesifik ke integrasi Multiset.

#### `config.ts`

Berisi credential dan endpoint.

#### `api.ts`

Berisi fungsi request ke API:

- download file
- fetch detail map
- kirim query localization

#### `camera.ts`

Berisi utility untuk:

- membaca projection matrix XR
- mengubah texture kamera menjadi image blob
- menyusun intrinsics kamera

#### `types.ts`

Berisi kontrak data dari sisi Multiset.

### `src/features/navigation`

Folder ini membungkus domain navigasi.

#### `navigationPoints.ts`

Sumber data point default.

Isi utamanya:

- daftar point bawaan
- key point
- helper posisi default

#### `navigationLayout.ts`

Lapisan persistence dan normalisasi.

Tanggung jawab:

- parse payload dari URL
- baca layout dari `localStorage`
- normalisasi posisi point
- normalisasi custom point
- normalisasi konfigurasi label
- menyusun runtime navigation points dari data default + override

Secara praktis, file ini adalah jembatan antara `data mentah` dan `state siap pakai`.

#### `navigationScene.ts`

Helper untuk object-level scene.

Tanggung jawab:

- dispose material dan object 3D
- generate label sprite berbasis canvas
- sederhanakan waypoint route
- buat object point navigasi di scene

File ini sengaja terpisah supaya logika pembuatan object Three.js tidak menumpuk di `App.tsx`.

#### `navigationRoute.ts`

Builder visual route.

Tanggung jawab:

- menerima waypoint hasil pathfinding
- membangun geometri dan material route
- membuat beam, rail, chevron, arrow helper, portal ring, marker, dan destination label

Kalau nanti visual route mau diganti total, perubahan utamanya sebaiknya tetap terpusat di file ini.

## Alur Data End-to-End

### 1. Startup

Saat aplikasi dibuka:

- mode awal dihitung dari query param atau ukuran layar
- layout point dibaca dari URL payload atau `localStorage`
- React state dibangun dari layout tersebut
- renderer Three.js dan scene diinisialisasi

### 2. Authoring / Studio

Saat mode studio aktif:

- app mencoba autentikasi ke Multiset
- app mengambil `mapDetails`
- mesh hasil mapping diunduh dan dimuat ke scene
- navmesh dimuat ke pathfinding zone
- point navigasi dibangun ke content space
- studio menampilkan preview route berdasarkan `editorStartPoint` dan `selectedDestination`

### 3. Navigasi AR

Saat mode navigasi aktif:

- user masuk ke session AR
- user melakukan capture untuk localization
- texture kamera dibaca dan dikirim ke API query
- response pose dipakai untuk menghitung transform antara tracker space dan mesh space
- meshGroup diposisikan ke scene AR berdasarkan pose tersebut
- route dihitung dari posisi user menuju target aktif
- route dirender dan diperbarui berkala

## Lifecycle Rendering

Ada tiga lifecycle rendering penting:

### Mesh lifecycle

- map details didapat
- URL mesh didapat dari file download API
- mesh di-load lewat `GLTFLoader`
- mesh ditambahkan ke `meshGroup`

### Navmesh lifecycle

- navmesh di-load lewat `GLTFLoader`
- geometry navmesh diubah menjadi zone data untuk `Pathfinding`
- scene menampilkan navmesh sebagai overlay opsional

### Route lifecycle

- path didapat dari `three-pathfinding`
- waypoint disederhanakan
- visual path dibangun sebagai `Group`
- route lama dibersihkan sebelum route baru dipasang

## State yang Paling Penting

Beberapa state berikut sangat sentral terhadap perilaku aplikasi:

- `appMode`
  Menentukan apakah UI bertindak sebagai studio atau navigasi.
- `accessToken`
  Menentukan apakah request ke Multiset bisa dijalankan.
- `poseResult`
  Menentukan apakah mesh bisa disejajarkan ke dunia AR.
- `navmeshReady`
  Menentukan apakah pathfinding bisa dilakukan.
- `selectedDestination`
  Menentukan tujuan navigasi aktif.
- `navigationPointPositions`
  Menyimpan posisi point aktual setelah edit.
- `navigationPointLabelConfigs`
  Menyimpan override label dan offset label.
- `routeVisualizationSettings`
  Menyimpan konfigurasi visual route.

Kalau ada bug aneh di route, hampir selalu masalahnya akan berhubungan dengan salah satu state di atas.

## Prinsip Maintenance

### 1. Jangan campur concern render dan concern data

Contoh baik:

- parsing dan normalisasi layout tetap di `navigationLayout.ts`
- pembuatan object 3D tetap di `navigationScene.ts`
- visual route tetap di `navigationRoute.ts`

### 2. Hindari menambah conditional besar di `App.tsx`

Kalau sebuah blok:

- hanya terkait studio
- hanya terkait navigasi
- atau hanya terkait HUD tertentu

lebih baik dipindah ke komponen terpisah.

### 3. Anggap `App.tsx` sebagai orchestrator, bukan dumping ground

`App.tsx` masih cukup besar. Target refactor berikutnya yang sehat biasanya:

- pisahkan panel studio
- pisahkan HUD navigasi
- pisahkan launch mobile screen

## Risiko Teknis Saat Ini

### 1. Credential masih hardcoded

`CLIENT_ID` dan `CLIENT_SECRET` masih ada di `src/features/multiset/config.ts`.

Untuk local development ini praktis, tetapi untuk repository publik atau production ini bukan pola yang aman.

### 2. `App.tsx` masih memegang terlalu banyak state

Walaupun helper sudah dipisah, file ini masih menjadi pusat banyak lifecycle sekaligus:

- auth
- localization
- mesh loading
- editor state
- navigation HUD
- AR session state

Ini masih wajar untuk prototype yang berkembang, tetapi untuk skala tim lebih besar sebaiknya dibagi lagi.

### 3. Bundle masih besar

Hasil build terakhir menunjukkan chunk JavaScript masih besar. Penyebab utamanya kemungkinan berasal dari Three.js, loader, dan logic scene yang seluruhnya dibawa ke main bundle.

## Refactor yang Paling Bernilai Berikutnya

Kalau tim ingin melanjutkan perapihan, urutan yang saya sarankan:

1. ekstrak `StudioPanel` dari `App.tsx`
2. ekstrak `NavigationHud` dari `App.tsx`
3. pindahkan credential ke `.env`
4. buat layer service untuk auth dan query agar `App.tsx` tidak tahu detail request
5. pertimbangkan splitting bundle untuk studio vs mobile navigation

## Checklist Saat Menambah Fitur Baru

Sebelum menambah fitur, cek:

- apakah fitur ini domain `multiset`, `navigation`, atau `app`
- apakah logic baru murni UI atau ada business rule
- apakah perubahan ini butuh persistence
- apakah perubahan ini hanya relevan untuk studio atau juga untuk mobile navigation
- apakah route/path lama perlu dibersihkan saat state berubah

## Referensi Internal

File yang paling sering jadi titik masuk saat debugging:

- `src/app/App.tsx`
- `src/features/multiset/api.ts`
- `src/features/multiset/camera.ts`
- `src/features/navigation/navigationLayout.ts`
- `src/features/navigation/navigationRoute.ts`
- `src/features/navigation/navigationScene.ts`

Kalau bug terlihat di visual route, mulai dari `navigationRoute.ts`.
Kalau bug terlihat di penyimpanan layout, mulai dari `navigationLayout.ts`.
Kalau bug terlihat di hasil localization, mulai dari `camera.ts`, `api.ts`, lalu `processPoseResult` di `App.tsx`.
