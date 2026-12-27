# Catatan Protokol MLBB (versi 2.2.38.1258.1)

Dokumen ini merangkum hasil reverse-engineering dari APK resmi (dibuka dari `.mlsdkresourcesbytes` → `res_z1.7z` → di antaranya `libnativelogin.bytes`, `libmoba.bytes`, `libcsharp.bytes`, dan `android/lua/logic.unity3d` di `assets/Resources4-1.dat`).

## 1. Format data SDP

Encoder/decoder ada di `mlbb.mjs` (`decodeSdp`, `encodeSdp`). Tiap field diawali 1 byte head: `(type << 4) | tag`; kalau tag = 15, tag adalah varint setelahnya.

| Type | Nilai |
|---|---|
| 0 | int (varint) |
| 1 | neg int (varint, nilai negatif) |
| 2 | float32 (LE) |
| 3 | float64 (LE) |
| 4 | string (varint length + bytes) |
| 5 | list (varint count + item) |
| 6 | map (varint count + key/value berpasangan) |
| 7 | struct (field sampai bertemu type 8) |
| 8 | end |

## 2. Login server (`login.ml.youngjoygame.com:30021`)

Request dikirim sebagai frame zstd:

```
[2 byte 0x10 0x00][2 byte big-endian (payload.length + 4)][zstd(innerFrame)]
```

`innerFrame`:

```
[4 byte opcode big-endian][1 byte seq][0x45][varint(body.length - 1)][body SDP]
```

Opcode:

| Arah | Opcode |
|---|---|
| Auth CS | `0x70000101` |
| Auth SC | `0x70000201` |
| CheckUpgrade CS | `0x70000501` |
| CheckUpgrade SC | `0x70000601` |

### Auth (`Cmd_Login_Auth_CS`)

Field penting pada template `loginInner`:

| Tag | Isi |
|---|---|
| 0 | nama akun guest (`and_<device_unique_id>-<gps_adid>`) |
| 1 | auth key / device info |
| 2 | `sClientVersion` — versi client, mis. `2.2.38.1258.1` |
| 3 | channel (`and_usa`) |
| 4 | bahasa (`en`) |
| 5 | OS type (`2` = Android) |
| 9 | negara (`US`) |
| 13 | Unity version (`2019-2.01.0056.08`) |
| 14 | device info string |
| 15 | map `idfa` → advert id |
| 16 | `CmdLoginReportInfo` |
| 19 | `DidReqParam` (Android device id, app set id, dll) |
| 26 | `sLoginAccToken` (cache token login sebelumnya, boleh kosong) |
| 27 | `login_auth_md5` |
| 36 | `sAppUuid` |
| 37 | `sAppClickId` |
| 42 | `md5(accountName + clientVersion + channel + country + ostype + appUuid)` |
| 43, 44 | flag/device level |

Balasan sukses (`Cmd_Login_Auth_SC`) berupa struct tag 0:

| Tag | Isi |
|---|---|
| 0 | `iAccountId` |
| 1 | `sSessionKey` |
| 2 | `stZone` (tag 0 = `iZoneId`) |
| 7 | `sUserIP` |
| 9 | country code |

Balasan gagal: SDP dengan tag 5 = kode negatif (mis. `-45` = `15 2d 80`), tanpa struct tag 0.

### CheckUpgrade (`Cmd_Login_CheckUpgrade_CS`)

Field yang di-set:

| Tag | Isi |
|---|---|
| 0 | `iAccountId` |
| 1 | `sSessionKey` |
| 2 | `sClientVersion` |
| 5 | `iZoneId` ← wajib dari `Auth_SC.stZone.iZoneId` |
| 10 | `sUserIP` |

Balasan `Cmd_Login_CheckUpgrade_SC`:

| Tag | Isi |
|---|---|
| 0 | `iZoneId` |
| 1 | `sConnServer` (`host:port` zone server) |
| 2 | versi resources terbaru (dipakai sebagai `sClientVersion` di Net_Connect) |
| 13 | daftar server tambahan (`host:port;host:port`) |

## 3. Zone / game server

Frame wire:

```
[1 byte flags][3 byte big-endian total length termasuk 4 byte header][payload]
```

Flags: bit 0 = zlib, bit 1 = AES, bit 4 = zstd (0x10).

`payload` = SDP `ReqProto` (struct tag 0):

| Tag | Isi |
|---|---|
| 0 | `iReqCmdId` (CmdId_Game) |
| 1 | `iReqCmdSeq` |
| 5 | `sReqData` (SDP command yang sudah di-pack) |

Response = SDP `RspProto` (struct tag 0):

| Tag | Isi |
|---|---|
| 0 | `iRspCmdId` |
| 1 | `iRspCmdSeq` |
| 2 | `iPushSeqId` |
| 3 | `iRspCmdType` |
| 5 | `iRspCode` (0 = sukses) |
| 6 | `sRspData` (SDP command balasan) |
| 10 | `iRspCmdSeqV2` |
| 11 | `iRspCmdSeqCache` |

Command ID yang dipakai:

| Perintah | CS | SC |
|---|---|---|
| `Cmd_Net_Connect` | 10001 | 10002 |
| `Cmd_Role_Init` | 10101 | 10102 |
| `Cmd_Role_GetPlayerBaseInfo` | 10143 | 10144 |
| `Cmd_Battle_GetBattleData` | 19030 | 19031 |

Kode error yang terlihat saat uji:

| Kode | Arti |
|---|---|
| `-20` | `Error_Client_TooOld` — `Net_Connect_CS` tag 4 (`sClientVersion`) bukan versi terbaru |
| `-204` | `Error_ZoneIdMismatch` — zone id di CheckUpgrade/Net_Connect tidak cocok dengan server |
| `-45` | balasan login server saat kena rate-limit / penolakan sementara |

## 4. Profile, stats, history

- **Profile** → `Cmd_Role_GetPlayerBaseInfo_CS` (10143), body `{ 0: roleId, 1: zoneId, 12: "" }`. Response `Cmd_Role_GetPlayerBaseInfo_SC` (10144) di-parse oleh `decodePlayerBase`.
  - Tag 6 = `rankLevel`
  - Tag 148 = highestRankPoints (mis. 450)
  - Tag 149 = followers
- **Stats & history** → `Cmd_Battle_GetBattleData_CS` (19030), body `{ 0: roleId, 1: zoneId }`. Response `Cmd_Battle_GetBattleData_SC` (19031):
  - Tag 0 total match, 1 wins, 2 week matches, 3 week score, 4 reputation, 5 MVP, 6–10 kill streaks, 11–16 average, 17 roleId, 18 zoneId, 19 profile struct, 23 lose MVP, 24 season max rank, 25 be support, 30 `vecHeroDatas`, 31 `vecBattleRecords`, 32 `mapBattleDataByType`.
  - `history` = `vecBattleRecords` (tag 31) → tiap item tag 0 = `battleId`.

## 5. Bintang rank

Berdasarkan teks panduan resmi di APK 2.2.38 (S28 Mythic Rank Update):

- 25 bintang → Mythical Honor
- 50 bintang → Mythical Glory
- 100 bintang → rank ke-10 (di kode: `Glorious Mythic`, di teks resmi terbaru: `Mythical Immortal`)

`RANK_GROUPS` di `mlbb.mjs`: Mythic `136–160`, Mythical Honor `161–185`, Mythical Glory `186–235`, Glorious Mythic `236+`.

Maka `stars = rankLevel - 136`:

| rankLevel | Rank | Bintang |
|---|---|---|
| 136 | Mythic | 0 |
| 160 | Mythic | 24 |
| 161 | Mythical Honor | 25 |
| 185 | Mythical Honor | 49 |
| 186 | Mythical Glory | 50 |
| 235 | Mythical Glory | 99 |
| 236 | Glorious Mythic | 100 |
