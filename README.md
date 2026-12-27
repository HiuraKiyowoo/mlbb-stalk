# mlbb-stalk

Fetcher profil, statistik, dan riwayat match Mobile Legends: Bang Bang (MLBB) lewat protokol native login/game server (SDP over TCP), sudah diperbaiki dan diuji untuk **game version 2.2.38.1258.1** (Desember 2026).

- Runtime: **Node.js >= 22.15** (butuh `zlib.zstdCompressSync` / `zstdDecompressSync`)
- Tanpa dependency eksternal (cuma modul bawaan `node:net` dan `node:zlib`)
- API: `guestLogin`, `closeSession`, `gameProfile`, `gameStats`, `gameHistory`, `playerStats`, `fullStats`, `stalk`, `rankOf`

## Kenapa versi lama tidak jalan

Kode lama (snapshot dari `@xstbot/sniff-mlbb-stalk` 1.0.2) gagal di beberapa titik:

1. **Versi client di `loginInner`** (tag 2) masih lama.
2. **`checkUpgrade` tidak mengirim `iZoneId`** (tag 5) — server memilih zone server yang salah, lalu `Net_Connect_CS` ditolak `iRspCode -204` (`Error_ZoneIdMismatch`).
3. **Format frame game/zone server salah** — kode lama mengirim SDP mentah dengan "opcode" `0x7000xxxx` dan separator `0x45/0x46`. Format sebenarnya: `[1 byte flags][3 byte total length]` + SDP `ReqProto`, dan response adalah SDP `RspProto`.
4. **Command ID / template salah** — `stats` dan `history` memakai opcode invalid (`0x7000d694` / `0x7000d895`); seharusnya `Cmd_Battle_GetBattleData_CS` (19030 → 19031).
5. **`Net_Connect_CS` tag 4 (`sClientVersion`) wajib versi terbaru** — kalau bukan, server balas `iRspCode -20` (`Error_Client_TooOld`). Versi terbaru sekarang diambil otomatis dari `CheckUpgrade_SC` tag 2.

Detail protokol hasil reverse-engineering ada di [PROTOCOL.md](PROTOCOL.md).

## Pemakaian

```js
import { stalk, guestLogin, gameProfile, gameStats, gameHistory, closeSession, rankOf } from 'mlbb-stalk';

// cara termudah
const data = await stalk('1522298835 (16372)');
console.log(data.profile.name);
console.log(data.profile.rank);   // { level: 147, name: 'Mythic', division: null, fullName: 'Mythic', stars: 11 }
console.log(data.stats.totalMatches, data.stats.winRate);
console.log(data.history);       // array battleId terbaru
```

Atau pakai sesi sendiri (satu sesi untuk banyak query):

```js
const s = await guestLogin();
try {
  const profile = await gameProfile(s, 1522298835, 16372);
  const stats = await gameStats(s, '1522298835 (16372)');
  const history = await gameHistory(s, { roleId: 1522298835, zoneId: 16372 });
  console.log(profile.rank, stats.totalMatches, history);
} finally {
  closeSession(s);
}
```

### API

| Fungsi | Keterangan |
|---|---|
| `guestLogin(options?)` | Buka sesi: auth → checkUpgrade → Net_Connect → Role_Init. Mengembalikan `session`. |
| `closeSession(session)` | Tutup koneksi. |
| `gameProfile(session, roleId, zoneId?)` | Profil player (`Cmd_Role_GetPlayerBaseInfo`). |
| `gameStats(session, roleId, zoneId?)` | Statistik + top hero + 10 match terakhir (`Cmd_Battle_GetBattleData`). |
| `gameHistory(session, roleId, zoneId?)` | Array `battleId` dari `vecBattleRecords`. |
| `playerStats(roleId, zoneId?, options?)` | `guestLogin` + `stats` sekaligus. |
| `fullStats(roleId, zoneId?, options?)` | `{ profile, stats, history }`. |
| `stalk(target, options?)` | Semua di atas; error per bagian masuk ke `errors`. |
| `rankOf(level)` | Konversi `rankLevel` → `{ level, name, division, fullName, stars? }`. |

Target bisa berupa:
- `"1522298835 (16372)"`
- `"1522298835,16372"` / `"1522298835-16372"`
- `{ roleId: 1522298835, zoneId: 16372 }`
- argumen terpisah: `gameProfile(s, 1522298835, 16372)`

### Options

- `timeout` — timeout per request (default `12000` ms)
- `roleDelay` — jeda sebelum `Role_Init` (default `350` ms)
- `loginRetries` — jumlah percobaan `guestLogin` (default `3`)
- `loginRetryDelay` — jarak retry awal (default `1500` ms, bertambah linear)
- `authHost` / `authPort` — override login server (default `login.ml.youngjoygame.com:30021`)

## Hasil tes

Diuji 2026-12-28:

| Fungsi | Hasil |
|---|---|
| `rankOf(147)` | `{ level: 147, name: "Mythic", division: null, fullName: "Mythic", stars: 11 }` |
| `guestLogin` | OK |
| `gameProfile` | OK — `Zitsraa`, Lv 99, Mythic, roleId 1522298835, zoneId 16372 |
| `gameStats` | OK — 8068 match, 6139 win, winRate 76.09, 122 hero, 10 match, 12 byType |
| `gameHistory` | OK — 10 battleId |
| `playerStats` | OK |
| `fullStats` | OK |
| `stalk` | OK — tanpa error |

Jalankan sendiri:

```bash
node test.mjs "1522298835 (16372)"
```

## Bintang rank

Untuk Mythic ke atas, `rankLevel` langsung memuat jumlah bintang Mythic:

- `rankLevel 136` = Mythic 0★
- `161` = Mythical Honor (25★)
- `186` = Mythical Glory (50★)
- `236` = Glorious Mythic / Mythical Immortal (100★)

Jadi `stars = rankLevel - 136` (field `stars` hanya ada untuk rank tanpa divisi).

## Catatan / batasan

- Login memakai akun guest berbasis device fingerprint dari template. Server kadang membalas `RspProto.iRspCode -45` atau diam saat request terlalu cepat (rate limit); `guestLogin` sudah retry otomatis.
- Jika Moonton mengganti versi client atau format protokol, update `GAME_VERSION` / template di `mlbb.mjs`. Versi terbaru yang dipakai untuk `Net_Connect` diambil dari `CheckUpgrade_SC` tag 2.
- Data yang diambil adalah data publik dalam game; gunakan dengan bijak dan sesuai ToS.

## Kredit & lisensi

- Kode awal & protokol sniffing: **Arsyilla** — `@xstbot/sniff-mlbb-stalk` (MIT)
- Perbaikan protokol untuk 2.2.38.1258.1: **HiuraKiyowoo**
- Lisensi: MIT (lihat [LICENSE](LICENSE))
