// ============================================================
// subscribers/alert-system.js
// Subscriber 2: Alert & Notification System
//
// Fitur MQTT yang didemonstrasikan:
//   ✅ Fitur 1  – Subscribe + QoS
//   ✅ Fitur 2  – Wildcard # (seluruh fleet data)
//   ✅ Fitur 5  – Retain (baca status terakhir semua kendaraan)
//   ✅ Fitur 9  – Shared Subscription (berbagi beban dengan Command Center)
//   ✅ Fitur 10 – Flow Control
// ============================================================

const mqtt = require("mqtt");
const { BROKER, TOPICS, QOS } = require("../shared/constants");

const clientId = "alert-system-1";

// State: lacak kondisi per kendaraan untuk deteksi anomali
const vehicleState = {};

const client = mqtt.connect(`mqtt://${BROKER.host}:${BROKER.port}`, {
  clientId,
  protocolVersion: 5,
  properties: {
    // ── Fitur 10: Flow Control – lebih ketat karena alert system harus reliable ──
    receiveMaximum: 5,
  },
});

client.on("connect", () => {
  console.log("[ALERT-SYS] ✅ Terhubung ke broker");

  // ── Fitur 2: Wildcard # – subscribe semua data behavior ──
  client.subscribe("fleet/+/behavior", { qos: QOS.EXACTLY_ONCE }, () =>
    console.log("[ALERT-SYS] 👁️  Memantau: fleet/+/behavior")
  );

  // ── Fitur 2: Wildcard + – subscribe semua engine data ──
  client.subscribe("fleet/+/engine", { qos: QOS.AT_LEAST_ONCE }, () =>
    console.log("[ALERT-SYS] 🔧 Memantau: fleet/+/engine")
  );

  // ── Fitur 5: Subscribe ke retained status ──
  // Saat subscriber baru connect, broker langsung deliver pesan retain terakhir
  client.subscribe(TOPICS.ALL_STATUS, { qos: QOS.AT_LEAST_ONCE }, () =>
    console.log("[ALERT-SYS] 🔌 Retain status: fleet/status/+")
  );

  // ── Fitur 9: Shared Subscription – berbagi engine monitoring ──
  // Grup sama "command-group" → broker round-robin ke Command Center & Alert System
  client.subscribe("$share/command-group/fleet/+/engine", { qos: QOS.AT_LEAST_ONCE }, () =>
    console.log("[ALERT-SYS] ⚖️  Shared Sub: $share/command-group/fleet/+/engine")
  );

  console.log("[ALERT-SYS] 🚀 Alert system aktif, memantau semua kendaraan...\n");
});

// ── Logika deteksi dan publish alert ────────────────────────
function publishAlert(client, level, data) {
  const topic   = level === "critical" ? TOPICS.alertCritical : TOPICS.alertWarning;
  const payload = JSON.stringify({
    ...data,
    alertLevel: level,
    alertedAt:  new Date().toISOString(),
  });

  client.publish(topic, payload, {
    qos:    level === "critical" ? QOS.EXACTLY_ONCE : QOS.AT_LEAST_ONCE,
    retain: false, // Alert tidak di-retain, hanya real-time

    properties: {
      messageExpiryInterval: level === "critical" ? 300 : 60, // Fitur 6
      userProperties: {
        "alert-level":  level,
        "alert-source": "alert-system",
      },
    },
  });

  const icon = level === "critical" ? "🚨" : "⚠️ ";
  console.log(`[ALERT-SYS] ${icon} [${level.toUpperCase()}] ${data.message}`);
}

// ── Handler pesan masuk ──────────────────────────────────────
client.on("message", (topic, payload, packet) => {
  let data;
  try { data = JSON.parse(payload.toString()); } catch { return; }

  const userProps = packet.properties?.userProperties || {};

  // ── Analisa behavior events ──
  if (topic.match(/^fleet\/[^/]+\/behavior$/)) {
    const vehicleId = topic.split("/")[1];

    if (data.severity === "critical") {
      publishAlert(client, "critical", {
        vehicleId,
        message:   `Peristiwa kritis: ${data.event} oleh ${userProps["driver-name"] || "pengemudi"}`,
        event:     data.event,
        score:     data.score,
        source:    "behavior-monitor",
      });
    } else if (data.severity === "warning") {
      publishAlert(client, "warning", {
        vehicleId,
        message:   `Peringatan perilaku: ${data.event}`,
        event:     data.event,
        score:     data.score,
        source:    "behavior-monitor",
      });
    }
    return;
  }

  // ── Analisa engine data ──
  if (topic.match(/^fleet\/[^/]+\/engine$/)) {
    const vehicleId = topic.split("/")[1];

    if (!vehicleState[vehicleId]) vehicleState[vehicleId] = {};
    const prev = vehicleState[vehicleId];

    // Deteksi overheat
    if (data.overheating && !prev.overheating) {
      publishAlert(client, "critical", {
        vehicleId,
        message: `OVERHEAT! Kendaraan ${vehicleId} suhu ${data.coolantTemp}°C (batas: 105°C)`,
        value:   data.coolantTemp,
        source:  "engine-monitor",
      });
    }

    // Deteksi BBM hampir habis
    if (data.lowFuel && !prev.lowFuel) {
      publishAlert(client, "warning", {
        vehicleId,
        message: `BBM RENDAH! Kendaraan ${vehicleId} hanya ${data.fuelLevel}% tersisa`,
        value:   data.fuelLevel,
        source:  "engine-monitor",
      });
    }

    vehicleState[vehicleId] = { overheating: data.overheating, lowFuel: data.lowFuel };
    return;
  }

  // ── Status kendaraan (Retain dari LWT) ──
  if (topic.startsWith("fleet/status/")) {
    const icon = data.status === "online" ? "🟢" : "🔴";
    console.log(`[ALERT-SYS] ${icon} Status kendaraan ${data.vehicleId}: ${data.status}`);

    if (data.status === "offline" || data.status === "unexpected_disconnect") {
      publishAlert(client, "critical", {
        vehicleId: data.vehicleId,
        message:   `Kendaraan ${data.vehicleId} TERPUTUS dari jaringan! (${data.reason || "disconnect"})`,
        source:    "lwt",
      });
    }
  }
});

client.on("error",   (err) => console.error("[ALERT-SYS] ❌", err.message));
client.on("offline", ()    => console.warn("[ALERT-SYS] ⚠️  Broker offline"));
