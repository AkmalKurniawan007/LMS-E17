# Tooling Midtrans Sandbox — operasi eksplisit Main, acceptance nyata belum dilakukan

Tool ini tidak menjalankan DB, account activation, tunnel, Dashboard atau pembayaran. Worker hanya menguji dummy/injected IO/process dan HTTP fake loopback. Operasi nyata menunggu review independen Main. `FORMAT_VALID`, `MIRROR_PREPARED`, dan `RUNTIME_LISTENING` bukan provider readiness atau izin settlement/placement.

## Trust boundary wajib

- Host Linux `/proc/self/fd`, source/dependency code lokal yang dipercaya, dan operator eksklusif: **jangan edit source, dependency, profil atau mirror bersamaan dengan operasi**. Ini bukan sandbox terhadap kode hostile dengan UID yang sama atau root; kode dengan akses key dapat mencurinya. Tidak ada klaim cross-process CAS yang tidak tersedia pada rename biasa.
- Source DrvFs/NTFS boleh bermode luas; tool tidak chmod source atau berpura-pura mode tersebut memberi isolasi Linux. Target baru harus di luar repo pada private Linux home, parent langsung0700 milik operator; seluruh ancestor root/operator-owned, tanpa group/other write atau symlink.
- Import/help offline. Tidak ada `.env` fallback, inherited provider env, auto-install/download, npm hooks, original-root Next, atau file env runtime secret. Source/dependency code tetap dapat memiliki side effect; hilangnya SMTP tidak membuktikan semua integrasi aman. Email service bisa mengembalikan simulated success.
- Jangan mencetak object profil, child env, secret, SQL berisi merchant, atau raw app logs. Child stdin/stdout/stderr dibuang. Secret hanya di memori dan file profil/temp binding privat yang memang diperlukan. Jangan masukkan key dalam argumen/chat/screenshot/evidence.

## CLI (hanya Main setelah review)

```text
node scripts/midtrans-sandbox/setup-cli.cjs --help
node scripts/midtrans-sandbox/setup-cli.cjs validate
node scripts/midtrans-sandbox/setup-cli.cjs prepare-account <private-observation.json> <NEW-private-plan.json>
node scripts/midtrans-sandbox/setup-cli.cjs bind-account <private-observation.json>
node scripts/midtrans-sandbox/setup-cli.cjs prepare-runtime <absolute-reviewed-source> <NEW-absolute-private-mirror>
node scripts/midtrans-sandbox/setup-cli.cjs start-runtime <absolute-reviewed-source> <private-mirror> <private-reviewed-dependency-receipt.json>
node scripts/midtrans-sandbox/setup-cli.cjs serve-proxy
```

Tidak ada aksi gabungan otomatis. Path secret profil tetap `/home/akmal/.config/e17course/midtrans-sandbox.env`, tidak menerima override dari CLI. Main API memiliki injected seams khusus pengujian; jangan memakai seam untuk melewati pemeriksaan nyata. Output JSON ringkas tanpa nilai key/merchant/SQL. Unknown error disanitasi. Jangan redirect raw aplikasi ke evidence.

## Profil

`validate` membaca hanya profil privat reguler single-link0600, parent0700, bounded32768bytes, seluruh ancestor descriptor-pinned nofollow. Parser `KEY=value` ASCII tanpa quotes/spasi/expansion, unknown/duplicate keys ditolak. Semua10 field wajib: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `MIDTRANS_SERVER_KEY`, `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY`, `MIDTRANS_MERCHANT_ID`, `MIDTRANS_GATEWAY_ACCOUNT_ID`, `MIDTRANS_IS_PRODUCTION`, `NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION`, `NEXT_PUBLIC_SITE_URL`.

Field tambahan server-only `MIDTRANS_SIGNATURE_SECRET_KEY` dikenali: credential-phase menerima legacy10 tanpa field ini atau new11 dengan field kosong, dan `validate` melaporkan `signatureConfigured:false`. Jika terisi, signature wajib1..256 printable ASCII nonwhitespace sesuai grammar literal profil (tanpa quote/escape/expansion); obvious `(SB-)?Mid-client-` pada slot signature ditolak. Kesamaan signature dengan ServerKey **eksplisit** diperbolehkan untuk merchant legacy yang belum rotasi, bukan fallback. `validate` hanya melaporkan boolean `signatureConfigured` (serta `runtimeBound`, `providerAuthenticated:false`), bukan runtime readiness. Full runtime wajib signature aktual nonblank **dan** gateway UUID valid sebelum spawn; tidak ada secret sintetis atau `undefined`.

Origin harus `https://qkvjkcakxwiwmevgrgku.supabase.co`, kedua production flag `false`, site `http://localhost:3100`. ServerKey tetap `SB-Mid-server-`; ClientKey menerima tepat `^(?:SB-)?Mid-client-[A-Za-z0-9_-]{1,242}$`. UUID lowercase; blank hanya sebelum binding. Anon/service JWT diperiksa struktur role/ref saja, bukan signature/authority; modern publishable/secret formats juga didukung. `FORMAT_VALID` tidak membuktikan key authentication atau ownership merchant.

## Import literal tetap (Main saja setelah review)

Helper `.superpowers/sdd/2026-11-15-midtrans-sandbox-setup/main-four-key-transfer.cjs` menyediakan hanya `transfer` (empat field lama), `transfer-with-merchant` (lima), dan **`transfer-with-signature`** (enam). CLI tidak menerima path override, daftar field, alias fallback `MIDTRANS_CLIENT_KEY`, atau opsi lain. Source tetap repo `.env.local`, target tetap profil privat di atas; import/help tidak membaca keduanya. Jangan jalankan operasi nyata sampai Main mereview source, menutup editor dan memastikan semua source assignments aktual serta tidak ada persisted attempt sebelumnya.

Enam field tepat: `MIDTRANS_SERVER_KEY`, `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `MIDTRANS_MERCHANT_ID`, `MIDTRANS_SIGNATURE_SECRET_KEY`. Semuanya wajib literal source aktual nonblank, tanpa duplicate/multiline/escape/interpolation/lexical-context ambigu. Semua target slot terpilih harus kosong; nilai nonblank yang sama pun ditolak. Hanya mode enam boleh menambahkan satu signature assignment yang absen dari exact legacy10, dalam **atomic replacement yang sama**, mempertahankan byte/comment/order/flag dan CRLF/LF serta EOF newline. Full actual merchant+signature divalidasi sebelum attempt/temp; tidak ada pending exception mode enam. Mode empat/lima tidak menyisipkan signature, tidak runtime-ready jika signature pending. Pending Merchant mode empat tidak dapat menyembunyikan signature invalid.

API test seam `transfer({withMerchant:false,withSignature:false,...})` memakai strict boolean; tipe lain atau kedua flag true ditolak sebelum IO. `withSignature:true` memilih6, `withMerchant:true` memilih5, default memilih4; bukan importer umum. Six completion `SIX_FIELD_TRANSFER_COMPLETE`, attempt `SIX_FIELD_TRANSFER_ATTEMPTED`; result completion hanya status, `merchantIdPending:false`, `providerAuthenticated:false`. Error tetap `FOUR_KEY_TRANSFER_REJECTED` sebelum rename, `FOUR_KEY_TRANSFER_OUTCOME_UNKNOWN` sejak rename dimulai. Semua mode berbagi namespace `.four-key-transfer-attempt.json`, `.four-key-transfer-temp-<id>`, `.four-key-transfer-complete.json`; tidak replay/cleanup otomatis, termasuk lintas mode. Private temps dapat memuat secret: jangan bagikan. Receipt hanya status/field names/boolean, tanpa nilai/hash key/raw error. FD/owner/mode/single-link/bounds/change/fsync/atomic rename guards tetap berlaku; exclusive trusted operator, bukan hostile-same-UID CAS.

## Account observation, plan dan binding

Main harus melakukan lookup native **nyata dan fresh** pada project terkonfirmasi, seluruh row provider Midtrans serta counts kedua activation tables. Simpan pemetaan hasil asli secara privat sebagai JSON dengan bentuk:

```text
kind: midtrans-account-observation-v1
projectRef: qkvjkcakxwiwmevgrgku
source: main-native-read-only
observedAt: timestamp ISO hasil observasi (<=15menit, bukan timestamp rekayasa)
scope: all-midtrans-and-activation
rows: seluruh hasil account Midtrans (bukan hanya merchant yang cocok)
gatewayActivationCount: count checkout_gateway_activation
midtransActivationCount: count checkout_midtrans_activation_v2
```

**JSON lokal tidak dapat membuktikan origin DB secara kriptografis.** Field `source` bukan approval. Main wajib benar-benar memperoleh hasil native, memastikan project/scope dan menyimpan receipt aslinya; jangan mengarang empty rows/ID/approval. Tool tidak memiliki DB client dan tidak mengeksekusi SQL.

`prepare-account` memerlukan blank gateway UUID, rows benar-benar kosong dan kedua count0. Menulis satu file JSON plan600 secara exclusive + fsync file/directory; existing target ditolak, tidak stdout SQL/merchant. Plan berisi transactional SQL inactive-only dan read-only lookup. Main meninjau plan sebelum submit sekali melalui jalur native yang disetujui terpisah. SQL mengunci account dan kedua activation tables, menolak existing Midtrans/activation, INSERT hanya provider Midtrans/environment Sandbox/is_active=false/channels tepat SNAP, UUID dan timestamps default server. Tidak ada keys, reuse/update account, atau activation writes. Jika outcome native tidak jelas: **inspeksi, jangan resubmit plan**.

Sesudah insert native nyata, ambil lookup fresh seluruh Midtrans lagi: persis satu row UUID/provider/env/merchant/inactive/SNAP yang cocok, kedua activation count tetap0. `bind-account` memverifikasi observation lalu hanya mengisi baris gateway kosong, mempertahankan semua byte lain termasuk CRLF. Nonblank/wrong UUID ditolak. Linux descriptor-pinned parent + regular600/single-link/bounded exact-read/change checks; exclusive600 temp, fsync file, immediate source metadata/content recheck, atomic rename dalam pinned parent, fsync directory. Tidak mengklaim cross-process CAS terhadap hostile same-uid actor.

Binding menyimpan `<profile>.bind-attempt.json` **sebelum** temp/rename, serta `<profile>.bind-complete.json` setelah sync berhasil. Tidak menghapus attempt/temp atau mengulang otomatis. Error sebelum replace `BIND_REJECTED`; rename/fsync sesudah mulai replace `BIND_OUTCOME_UNKNOWN`. Temp gagal mungkin mengandung key profil dan tetap privat: jangan bagikan/bersihkan otomatis. Main harus merekonsiliasi attempt, actual profile dan native observation sebelum keputusan recovery terpisah. Tidak ada built-in cleanup/replay switch.

## Mirror dan dependency/runtime

`prepare-runtime` tidak membaca key. Hanya allowlist root `package.json`, `package-lock.json`, `next.config.ts`, `tsconfig.json`, `postcss.config.mjs`, `next-env.d.ts`, serta `src`, `public`, `messages`; setiap root lain diabaikan tanpa membuka isinya. Dalam tree terpilih, `.env*` (case-insensitive), `.git/.pi/.superpowers/docs/backups/private/exports/credentials/auth-store` ditolak **sebelum open**, begitu pula symlink/nonregular/hardlinked files dan tipe file tak diizinkan. Bound128MiB/file,1GiB/total,10000files. Direktori/file source dibuka FD-relative O_NOFOLLOW/O_DIRECTORY/O_NONBLOCK, fstat/read/change checks; snapshot SHA256 + metadata/identity dibandingkan sebelum/copy/sesudah. Destination dibuat fresh exclusive, directory700/file600, durable. Tidak ada whole-repo-copy/delete. Satu link diperbolehkan: `node_modules` menuju existing source dependency directory, bukan install.

Scope source secara tetap **mengabaikan tepat empat path sebelum open/read/hash/copy**: `public/data_siswa_a.csv`, `public/data_siswa_b.xlsx`, `public/template_siswa.csv`, dan `public/template_siswa.xlsx`. Ini dataset/template bulk student import, tidak diperlukan oleh notification-only runtime; konten asli tidak dibaca atau diubah. Tidak ada pengecualian umum CSV/XLSX atau basename: nama sama di direktori lain, case variant, dan tipe file unsupported lain tetap ditolak. Keempat path berada di luar source inventory/identity dan boleh berubah tanpa membuat mirror invalid; semua snapshot source memakai scope tetap yang sama. **Destination tidak mendapat pengecualian ini**: file/link/directory pada salah satu empat path di mirror ditolak sebelum open. Marker mencatat `sourceExclusions` exact; verifier mencocokkannya dengan constant kode, tidak mempercayai marker untuk memperluas scope. Mirror lama tanpa scope marker ini tidak di-rebaseline; Main harus memakai root baru setelah review, tanpa cleanup/overwrite attempt lama. Asset tersebut dapat404 dalam mirror privat; ini bukan whole-UI acceptance.

Marker `.midtrans-sandbox-mirror.json` menyimpan provenance, hash file, identitas file source, dan daftar direktori yang masuk scope, termasuk direktori kosong. Start memverifikasi source dan mirror kembali; penambahan atau penghapusan direktori di dalam scope ditolak, sama seperti perubahan pada file. Marker lama tanpa daftar `directories` tidak memenuhi syarat start; pertahankan mirror lama dan gunakan root baru, jangan tulis ulang marker. Start-attempt append-only exclusive, tidak ada reuse setelah start/failure. Next kemudian boleh menghasilkan `.next`, `AGENTS.md`, `next-env.d.ts` **hanya dalam mirror itu**. Tree pasca-start tidak dibaseline ulang atau dipakai sebagai input start baru; siapkan root baru, pertahankan evidence lama. Dengan demikian artifact generated tidak menjadi exemption bagi dotenv atau source tampering.

Saat membuat direktori baru di tree mirror, penyalin menjalankan `fsync` pada direktori induk sebelum melanjutkan. Kegagalan sync menghentikan penyiapan dan mirror parsial dipertahankan; gunakan root baru untuk percobaan lain. Tes memeriksa urutan panggilan dan penanganan kegagalan, bukan ketahanan data saat host crash.

Main telah menyiapkan private Linux packages dan sanitized receipts terpisah; worker **tidak pernah membaca/load binary tersebut**. Main harus menyediakan private600 copy receipt provision yang telah direview sebagai argumen eksplisit (bukan env trust flag). Receipt `official_private_linux_native_dependencies` harus memuat complete=true, official registry, root/modules dan lima paket exact: SWC, oxide, lightningcss, sharp, libvips. Tool memverifikasi exact project-lock versions/integrities, parent JS optionalDependencies/version, private owner/mode/link/file inventories dan SHA256. Source JS prerequisites diperiksa. Jangan mengubah node_modules/lock/receipt untuk membuat mismatch lulus.

`start-runtime` melakukan **fresh native probe** di child scrubbed, bukan menganggap receipt ABI lama sebagai proof permanen. Probe langsung require existing wrappers/native packages tanpa Next loader; semua native package resolution harus ke explicit private modules. Worker tests menginjeksi probe dummy, bukan native require asli. File hashes diperiksa lagi setelah probe. Jika gagal, stop tanpa download/install. Default future real probe hanya Main setelah review; receipts sebelumnya adalah konteks, bukan readiness aplikasi.

Setelah validasi jumlah argumen, `start-runtime` membaca profil privat tepat sekali dan melakukan full parse (`runtime:true`) dengan signature nonblank, gateway UUID, flags dan seluruh constraint **sebelum** membaca receipt, mirror/dependency checks, native probe atau pemeriksaan port. Pembacaan profil itu sendiri diperlukan untuk validasi; missing/blank/malformed signature memblokir semua runtime IO/probe/spawn berikutnya. Object tervalidasi ditahan lokal di parent dan dipakai untuk launch, tidak dimasukkan ke `process.env` atau environment probe. Main memastikan port3100 belum dipakai sebelum spawn. Signature hanya masuk child env server-side `MIDTRANS_SIGNATURE_SECRET_KEY`, tidak public alias; mirror preparation dan dependency/native probes tetap credential-free. Child env allowlist field profil + fixed PATH/LANG/NODE_ENV/telemetry disable; hanya verified private modules dijadikan controlled `NODE_PATH`, tidak diwariskan dari ambient env. Tidak ada SMTP/Duitku/cron/Google/AI/NODE_OPTIONS/TLS/proxy/HOME fallback. Direct existing Next CLI, `dev /proc/self/fd/3 --webpack --hostname localhost --port 3100`: flag harus `localhost`, bukan `127.0.0.1`, karena Next menormalisasi 127.x menjadi `localhost` untuk rewrite (origin next-intl jadi tidak cocok dan rewrite proxy eksternal berulang); bind tetap ke IPv4 `127.0.0.1` lewat `/etc/hosts`. inherited directory FD3 dan pinned cwd menjamin initial project directory bukan original root. Source/dependencies tetap trusted/exclusive selama runtime.

`RUNTIME_LISTENING` baru setelah bounded loopback TCP check dan tidak ada child error/exit, bukan hanya spawn return. Ini membuktikan listen transport saja, bukan compile/route/provider readiness. Preexisting listener ditolak; trusted exclusive host assumption tetap berlaku untuk race port. Child error/exit/timeout/receipt-write failure tidak memberi success; attempt tetap ada dan child dihentikan pada startup failure. Tidak ada raw child log leak. Tidak ada bukti app compile/browser/provider/efek integrasi sampai Main mengujinya terpisah.

## Proxy dan public transport

`serve-proxy` hanya127.0.0.1:8788 → trusted127.0.0.1:3100, exact POST `/api/webhooks/midtrans`. Query/alternate/encoded path dan metode lain ditolak. Raw bytes<=65536 dipertahankan, cookie/auth/arbitrary caller headers dibuang; tidak ada request/payload/header/IP logging. Framing, bounded upload/upstream/body/deadline15s, abort disconnect, no redirects/no early ACK.

Frozen handler mengembalikan **200 plain `OK`**, bukan JSON. Proxy hanya ACK200 untuk persis dua byte OK + valid text/plain (optional UTF-8 charset). HTML/empty/wrong/unrelatedJSON200, unexpected2xx, malformed type, truncated/oversized/debug/error/timeout dinormalisasi ke503 `Retry notification`, tidak membocorkan dev stack. Generic literal error handler yang sah diteruskan bounded; response header constant text/plain saja, tanpa cookie. Handler tetap otoritas authenticated inquiry/durable ACK; proxy bukan implementasi HMAC/settlement kedua.

Main saja, sesudah runtime/route sehat dan review, dapat memakai verified cloudflared privat:

```text
/home/akmal/.local/share/e17course/sandbox-tools/2026.11.0/cloudflared tunnel --url http://127.0.0.1:8788
```

Jangan expose port3100/aplikasi. Public endpoint hanya webhook. URL temporary berubah tiap restart. Pengguna wajib memastikan Dashboard **Sandbox**, mencatat/menjaga notification URL Sandbox lama sebelum mengganti (dapat memengaruhi app Sandbox lain). URL baru `https://<temporary-host>/api/webhooks/midtrans`. Tool tidak mengubah Dashboard production atau mengklaim tunnel/URL/config Dashboard sudah ada. Public activation, actual lifecycle, settlement/placement dan authenticated-browser acceptance tetap pending terpisah.
