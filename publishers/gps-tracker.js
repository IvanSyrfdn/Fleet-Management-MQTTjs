// ============================================================
// publishers/gps-tracker.js
// Publisher 1: GPS Tracker
//
// Fitur MQTT yang didemonstrasikan:
//   ✅ Fitur 1  – Publish/Subscribe + QoS 0 (telemetri ringan)
//   ✅ Fitur 3  – Topic Alias (hemat bandwidth)
//   ✅ Fitur 4  – User Properties (metadata: unit, app-version)
//   ✅ Fitur 5  – Retain Message (status posisi terakhir)
//   ✅ Fitur 7  – Last Will Testament (deteksi disconnect)
// ============================================================

const mqtt = require("mqtt");
const { BROKER, TOPICS, QOS, VEHICLES, BASE_ROUTES } = require("../shared/constants");

// Topik alias mapping  (nama panjang → integer ID)
// Dinegosiasikan saat CONNECT; broker memetakan kembali ke subscriber
const TOPIC_ALIAS_MAP = {};
let nextAliasId = 1;

function getOrCreateAlias(topicName, client) {
  if (!TOPIC_ALIAS_MAP[topicName]) {
    TOPIC_ALIAS_MAP[topicName] = nextAliasId++;
    // Kirim pertama kali dengan nama topik penuh + alias → broker menyimpan mapping
    return { topic: topicName, alias: TOPIC_ALIAS_MAP[topicName], isNew: true };
  }
  // Kirim selanjutnya cukup dengan alias saja (topik = "")
  return { topic: "", alias: TOPIC_ALIAS_MAP[topicName], isNew: false };
}

// ── Simulasi GPS per kendaraan ──────────────────────────────
function simulateGPS(vehicleId) {
  const base = BASE_ROUTES[vehicleId];
  const noise = () => (Math.random() - 0.5) * 0.01;
  return {
    lat:       parseFloat((base.lat + noise()).toFixed(6)),
    lng:       parseFloat((base.lng + noise()).toFixed(6)),
    speed:     parseFloat((Math.random() * 80 + 20).toFixed(1)), // 20–100 km/h
    heading:   Math.floor(Math.random() * 360),
    altitude:  parseFloat((Math.random() * 10 + 5).toFixed(1)),
    satellites: Math.floor(Math.random() * 4 + 8),
    timestamp: new Date().toISOString(),
  };
}

// ── Main ────────────────────────────────────────────────────
VEHICLES.forEach((vehicle) => {
  const clientId = `gps-tracker-${vehicle.id}`;

  const client = mqtt.connect(`mqtt://${BROKER.host}:${BROKER.port}`, {
    clientId,
    protocolVersion: 5, // MQTT 5.0 wajib untuk topic alias & user properties

    // ── Fitur 7: Last Will Testament ──
    // Jika koneksi putus tiba-tiba → broker otomatis publish pesan "offline"
    will: {
      topic:   TOPICS.status(vehicle.id),
      payload: JSON.stringify({
        vehicleId: vehicle.id,
        status:    "offline",
        reason:    "unexpected_disconnect",
        timestamp: new Date().toISOString(),
      }),
      qos:     QOS.AT_LEAST_ONCE,
      retain:  true, // ← Fitur 5: status terakhir tersimpan di broker
      properties: {
        willDelayInterval: 5, // tunggu 5 detik sebelum publish LWT
      },
    },

    // Topic Alias Maximum: beritahu broker kita support alias
    properties: {
      topicAliasMaximum: 20,
    },
  });

  client.on("connect", () => {
    console.log(`[GPS-${vehicle.id}] ✅ Terhubung ke broker`);

    // ── Fitur 5: Retain – kirim status "online" dengan retain:true ──
    client.publish(
      TOPICS.status(vehicle.id),
      JSON.stringify({ vehicleId: vehicle.id, status: "online", driver: vehicle.driver, timestamp: new Date().toISOString() }),
      { qos: QOS.AT_LEAST_ONCE, retain: true }
    );

    // Mulai kirim data GPS setiap 2 detik
    setInterval(() => {
      const gpsData = simulateGPS(vehicle.id);
      const payload  = JSON.stringify(gpsData);

      // ── Fitur 3: Topic Alias ──
      const topicName = TOPICS.gps(vehicle.id);
      const { topic, alias, isNew } = getOrCreateAlias(topicName, client);

      const publishOptions = {
        qos:    QOS.AT_MOST_ONCE, // Fitur 1: QoS 0 untuk telemetri
        retain: false,

        // ── Fitur 4: User Properties (metadata di luar payload) ──
        properties: {
          topicAlias: alias,
          userProperties: {
            "app-version": "1.0.0",
            "unit-speed":  "km/h",
            "unit-coord":  "decimal-degrees",
            "vehicle-type": vehicle.type,
            "content-type": "application/json",
          },
        },
      };

      // Pertama kali kirim nama topik penuh; berikutnya topik kosong (alias saja)
      if (isNew) {
        client.publish(topicName, payload, publishOptions);
        console.log(`[GPS-${vehicle.id}] 📡 Register alias ${alias} → "${topicName}"`);
      } else {
        publishOptions.properties.topicAlias = alias;
        client.publish(topicName, payload, publishOptions);
      }

      console.log(`[GPS-${vehicle.id}] 📍 ${gpsData.lat}, ${gpsData.lng} | ${gpsData.speed} km/h`);
    }, 2000);
  });

  client.on("error",   (err) => console.error(`[GPS-${vehicle.id}] ❌ Error:`, err.message));
  client.on("offline", ()    => console.warn(`[GPS-${vehicle.id}] ⚠️  Offline`));
});
