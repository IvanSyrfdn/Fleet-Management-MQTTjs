// ============================================================
// publishers/engine-monitor.js
// Publisher 2: Engine & Fuel Monitor
//
// Fitur MQTT yang didemonstrasikan:
//   ✅ Fitur 1  – Publish/Subscribe + QoS 1 (at-least-once)
//   ✅ Fitur 4  – User Properties
//   ✅ Fitur 5  – Retain (kondisi mesin terakhir)
//   ✅ Fitur 6  – Message Expiry Interval
//   ✅ Fitur 7  – Last Will Testament
// ============================================================

const mqtt = require("mqtt");
const { BROKER, TOPICS, QOS, VEHICLES } = require("../shared/constants");

// Simulasi state mesin per kendaraan
const engineState = {};
VEHICLES.forEach((v) => {
  engineState[v.id] = {
    coolantTemp: 85,   // °C
    rpm:         1800,
    fuelLevel:   80,   // %
    oilPressure: 45,   // PSI
    batteryVolt: 12.6, // V
    engineOn:    true,
  };
});

function simulateEngine(vehicleId) {
  const s = engineState[vehicleId];

  // Simulasi fluktuasi realistis
  s.coolantTemp  = clamp(s.coolantTemp  + rand(-2, 3),    60, 120);
  s.rpm          = clamp(s.rpm          + rand(-200, 300), 700, 4500);
  s.fuelLevel    = clamp(s.fuelLevel    - rand(0, 0.3),    0, 100);
  s.oilPressure  = clamp(s.oilPressure  + rand(-2, 2),     20, 80);
  s.batteryVolt  = clamp(s.batteryVolt  + rand(-0.1, 0.1), 11.5, 14.8);

  return {
    vehicleId,
    coolantTemp:  parseFloat(s.coolantTemp.toFixed(1)),
    rpm:          Math.round(s.rpm),
    fuelLevel:    parseFloat(s.fuelLevel.toFixed(1)),
    oilPressure:  parseFloat(s.oilPressure.toFixed(1)),
    batteryVolt:  parseFloat(s.batteryVolt.toFixed(2)),
    engineOn:     s.engineOn,
    // Flag anomali
    overheating:  s.coolantTemp > 105,
    lowFuel:      s.fuelLevel < 15,
    timestamp:    new Date().toISOString(),
  };
}

function rand(min, max) { return Math.random() * (max - min) + min; }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

// ── Main ────────────────────────────────────────────────────
VEHICLES.forEach((vehicle) => {
  const clientId = `engine-monitor-${vehicle.id}`;

  const client = mqtt.connect(`mqtt://${BROKER.host}:${BROKER.port}`, {
    clientId,
    protocolVersion: 5,

    // ── Fitur 7: LWT – engine-monitor offline ──
    will: {
      topic:   TOPICS.status(vehicle.id),
      payload: JSON.stringify({
        vehicleId: vehicle.id,
        status:    "engine-monitor-offline",
        timestamp: new Date().toISOString(),
      }),
      qos:    QOS.AT_LEAST_ONCE,
      retain: true,
    },
  });

  client.on("connect", () => {
    console.log(`[ENGINE-${vehicle.id}] ✅ Terhubung ke broker`);

    // Kirim data mesin setiap 3 detik
    setInterval(() => {
      const data    = simulateEngine(vehicle.id);
      const payload = JSON.stringify(data);
      const topic   = TOPICS.engine(vehicle.id);

      const opts = {
        qos:    QOS.AT_LEAST_ONCE, // Fitur 1: QoS 1 → pasti sampai, mungkin duplikat
        retain: true,               // Fitur 5: kondisi mesin terakhir disimpan broker

        properties: {
          // ── Fitur 6: Message Expiry Interval ──
          // Data mesin kedaluwarsa setelah 30 detik → tidak ada "stale data"
          messageExpiryInterval: 30,

          // ── Fitur 4: User Properties ──
          userProperties: {
            "app-version":   "1.0.0",
            "unit-temp":     "celsius",
            "unit-pressure": "psi",
            "unit-voltage":  "volt",
            "vehicle-type":  vehicle.type,
          },
        },
      };

      client.publish(topic, payload, opts, (err) => {
        if (err) {
          console.error(`[ENGINE-${vehicle.id}] ❌ Publish gagal:`, err.message);
        } else {
          const status = data.overheating ? "🔴 OVERHEAT!" : data.lowFuel ? "🟡 FUEL LOW" : "🟢";
          console.log(
            `[ENGINE-${vehicle.id}] ${status} Temp:${data.coolantTemp}°C RPM:${data.rpm} Fuel:${data.fuelLevel}%`
          );
        }
      });
    }, 3000);
  });

  client.on("error",   (err) => console.error(`[ENGINE-${vehicle.id}] ❌`, err.message));
  client.on("offline", ()    => console.warn(`[ENGINE-${vehicle.id}] ⚠️  Offline`));
});
