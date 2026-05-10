# 🚛 Fleet Monitoring System — MQTT 5.0
> Integrasi Sistem — Minggu 10  
> Stack: Node.js + MQTT.js + Mosquitto (Docker)

---

## 📁 Struktur Project

```
fleet-mqtt/
├── docker-compose.yml          # Broker Mosquitto
├── config/
│   └── mosquitto.conf          # Konfigurasi broker (TCP + WebSocket)
├── shared/
│   └── constants.js            # Topic tree, QoS level, data kendaraan
├── publishers/
│   ├── gps-tracker.js          # Publisher 1: GPS & Lokasi
│   ├── engine-monitor.js       # Publisher 2: Mesin & BBM
│   └── driver-behavior.js      # Publisher 3: Perilaku Pengemudi
├── subscribers/
│   ├── fleet-command-center.js # Subscriber 1: Pusat Komando
│   └── alert-system.js         # Subscriber 2: Sistem Peringatan
├── dashboard/
│   └── index.html              # Dashboard monitoring real-time
└── package.json
```

---

## 🗺️ Topic Tree

```
fleet/
├── {vehicleId}/
│   ├── gps          QoS 0 – koordinat, kecepatan, heading
│   ├── engine       QoS 1 – suhu, RPM, BBM, voltase
│   └── behavior     QoS 2 – rem mendadak, kecepatan berlebih, dll
├── alerts/
│   ├── critical     QoS 2 – overheat, sabuk, disconnect
│   └── warning      QoS 1 – BBM rendah, perilaku
├── command/
│   └── {vehicleId}  QoS 2 – perintah dari pusat komando
└── status/
    └── {vehicleId}  QoS 1 + retain – online/offline (LWT)
```

---

## ✅ Pemetaan 10 Fitur MQTT

| # | Fitur | File | Cara Kerja |
|---|-------|------|-----------|
| 1 | **Publish/Subscribe + QoS** | Semua file | GPS=QoS0, Engine=QoS1, Behavior/Command=QoS2 |
| 2 | **Wildcard (+ dan #)** | `fleet-command-center.js`, `alert-system.js` | `fleet/+/gps`, `fleet/alerts/#`, `fleet/#` |
| 3 | **Topic Alias** | `gps-tracker.js` | Map nama topik panjang → integer ID hemat bandwidth |
| 4 | **User Properties** | Semua publisher | `unit-speed`, `app-version`, `vehicle-type`, dll |
| 5 | **Retain Message** | `gps-tracker.js`, `engine-monitor.js` | Status online/offline & kondisi mesin terakhir |
| 6 | **Message Expiry** | `engine-monitor.js`, `driver-behavior.js`, Command | Engine=30s, Behavior=60s, Command=15s |
| 7 | **Last Will Testament** | Semua publisher | Jika disconnect → broker publish status "offline" otomatis |
| 8 | **Request-Response** | `driver-behavior.js` ↔ `fleet-command-center.js` | `responseTopic` + `correlationData` untuk matching |
| 9 | **Shared Subscription** | `fleet-command-center.js`, `alert-system.js` | `$share/command-group/fleet/+/engine` (round-robin) |
| 10| **Flow Control** | `fleet-command-center.js`, `alert-system.js`, dashboard | `receiveMaximum: 10/5/20` |

---

## 🚀 Cara Menjalankan

### 1. Install Dependencies
```bash
npm install
```

### 2. Jalankan Broker Mosquitto
```bash
docker compose up -d
# Cek: docker logs fleet-mqtt-broker
```

### 3. Jalankan Semua Sekaligus (Terminal 1)
```bash
npm run start:all
```

### Atau Jalankan Terpisah (lebih mudah diamati):

**Terminal 1 — Subscriber Command Center:**
```bash
npm run sub:cmd
```

**Terminal 2 — Subscriber Alert System:**
```bash
npm run sub:alert
```

**Terminal 3 — Publisher GPS:**
```bash
npm run pub:gps
```

**Terminal 4 — Publisher Engine:**
```bash
npm run pub:engine
```

**Terminal 5 — Publisher Driver Behavior:**
```bash
npm run pub:driver
```

**Terminal 6 — Dashboard:**
```bash
npm run dashboard
# Buka: http://localhost:3000
```

---

## 🎯 Arsitektur Sistem

```
┌─────────────────────────────────────────────────────────────┐
│                    PUBLISHERS (3)                           │
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────────┐    │
│  │ GPS Tracker │  │Engine Monitor│  │ Driver Behavior  │    │
│  │   QoS 0     │  │   QoS 1      │  │    QoS 2         │    │
│  │ TopicAlias  │  │   Retain     │  │  Req-Response    │    │
│  │ UserProps   │  │   Expiry     │  │  UserProps       │    │
│  │    LWT      │  │    LWT       │  │    LWT           │    │
│  └──────┬──────┘  └──────┬───────┘  └────────┬─────────┘    │
└─────────┼────────────────┼───────────────────┼──────────────┘
          │                │                   │
          ▼                ▼                   ▼
┌─────────────────────────────────────────────────────────────┐
│              MQTT BROKER — Mosquitto 2.0                    │
│          TCP :1883  │  WebSocket :9001                      │
│      Retain Store  │  Session  │  QoS Queue                 │
└──────────────────┬──────────────────────────────────────────┘
          ┌────────┴────────┐
          ▼                 ▼
┌──────────────────┐  ┌───────────────────┐
│ SUBSCRIBERS (2)  │  │  DASHBOARD        │
│                  │  │  WebSocket MQTT   │
│ Fleet Command    │  │  Wildcard fleet/# │
│  - Wildcard +/#  │  │  Flow Control     │
│  - Shared Sub    │  │  Real-time map    │
│  - Flow Control  │  │  Send Commands    │
│  - Req-Response  │  └───────────────────┘
│                  │
│ Alert System     │
│  - Wildcard #    │
│  - Shared Sub    │
│  - Retain read   │
│  - Flow Control  │
└──────────────────┘
```

---

## 📊 Kendaraan yang Disimulasikan

| ID | Nama | Tipe | Pengemudi | Base Location |
|----|------|------|-----------|---------------|
| V001 | Truk Surabaya-01 | Truck | Budi Santoso | Surabaya Pusat |
| V002 | Van Ekspres-07 | Van | Siti Rahayu | Sidoarjo |
| V003 | Pickup Logistik-3 | Pickup | Agus Wijaya | Gresik |

---

## 🔍 Tips Demo Minggu 11

1. **Tunjukkan LWT**: Matikan salah satu publisher → subscriber & dashboard menampilkan status offline
2. **Tunjukkan Retain**: Matikan subscriber → hidupkan lagi → langsung dapat data engine terakhir
3. **Tunjukkan Shared Sub**: Kedua subscriber masing-masing menerima sebagian pesan engine (round-robin)
4. **Tunjukkan Request-Response**: Klik tombol command di dashboard → amati ACK dari kendaraan
5. **Tunjukkan Flow Control**: Uncomment log di subscriber untuk melihat buffering
