// ============================================================
// publishers/driver-behavior.js
// Publisher 3: Driver Behavior Monitor
//
// Fitur MQTT yang didemonstrasikan:
//   ✅ Fitur 1  – Publish/Subscribe + QoS 2 (exactly-once)
//   ✅ Fitur 4  – User Properties
//   ✅ Fitur 6  – Message Expiry Interval (peristiwa behavior kedaluwarsa cepat)
//   ✅ Fitur 7  – Last Will Testament
//   ✅ Fitur 8  – Request-Response Pattern (terima perintah → kirim respons)
// ============================================================

const mqtt = require("mqtt");
const { BROKER, TOPICS, QOS, VEHICLES } = require("../shared/constants");

// Jenis kejadian perilaku pengemudi
const BEHAVIOR_EVENTS = ["normal", "normal", "normal", "hard_brake", "rapid_acceleration", "sharp_turn", "overspeeding", "seatbelt_off"];

function randomBehavior() {
  return BEHAVIOR_EVENTS[Math.floor(Math.random() * BEHAVIOR_EVENTS.length)];
}

function buildBehaviorPayload(vehicleId, eventType) {
  const severity = {
    normal:               "info",
    hard_brake:           "warning",
    rapid_acceleration:   "warning",
    sharp_turn:           "warning",
    overspeeding:         "critical",
    seatbelt_off:         "critical",
  }[eventType] || "info";

  return {
    vehicleId,
    event:     eventType,
    severity,
    score:     eventType === "normal" ? 100 : Math.floor(Math.random() * 40 + 40),
    gForce:    parseFloat((Math.random() * 0.8 + 0.1).toFixed(2)),
    timestamp: new Date().toISOString(),
  };
}

// ── Main ────────────────────────────────────────────────────
VEHICLES.forEach((vehicle) => {
  const clientId = `driver-behavior-${vehicle.id}`;

  const client = mqtt.connect(`mqtt://${BROKER.host}:${BROKER.port}`, {
    clientId,
    protocolVersion: 5,

    // ── Fitur 7: LWT ──
    will: {
      topic:   TOPICS.status(vehicle.id),
      payload: JSON.stringify({
        vehicleId: vehicle.id,
        status:    "behavior-monitor-offline",
        timestamp: new Date().toISOString(),
      }),
      qos:    QOS.AT_LEAST_ONCE,
      retain: true,
    },
  });

  client.on("connect", () => {
    console.log(`[BEHAVIOR-${vehicle.id}] ✅ Terhubung ke broker`);

    // ── Fitur 8: Request-Response – subscribe ke topic command ──
    // Publisher ini JUGA subscribe untuk menerima perintah dari Command Center
    const commandTopic = TOPICS.command(vehicle.id);
    client.subscribe(commandTopic, { qos: QOS.EXACTLY_ONCE }, () => {
      console.log(`[BEHAVIOR-${vehicle.id}] 👂 Mendengarkan command di: ${commandTopic}`);
    });

    // Kirim data behavior setiap 5 detik
    setInterval(() => {
      const eventType = randomBehavior();
      const data      = buildBehaviorPayload(vehicle.id, eventType);
      const payload   = JSON.stringify(data);
      const topic     = TOPICS.behavior(vehicle.id);

      const opts = {
        qos: QOS.EXACTLY_ONCE, // Fitur 1: QoS 2 – tidak hilang, tidak duplikat
        properties: {
          // ── Fitur 6: Expiry – event behavior kedaluwarsa dalam 60 detik ──
          messageExpiryInterval: 60,

          // ── Fitur 4: User Properties ──
          userProperties: {
            "app-version":  "1.0.0",
            "event-type":   eventType,
            "severity":     data.severity,
            "driver-name":  vehicle.driver || "unknown",
          },

          // ── Fitur 8: Response Topic & Correlation Data ──
          // Mengizinkan subscriber mengirim respons balik
          responseTopic:   `fleet/response/${vehicle.id}/behavior`,
          correlationData: Buffer.from(`corr-${Date.now()}`),
        },
      };

      client.publish(topic, payload, opts, (err) => {
        if (!err && eventType !== "normal") {
          console.log(`[BEHAVIOR-${vehicle.id}] ⚠️  Event: ${eventType.toUpperCase()} (severity: ${data.severity})`);
        }
      });
    }, 5000);
  });

  // ── Fitur 8: Terima respons dari Command Center ──
  client.on("message", (topic, payload, packet) => {
    if (topic === TOPICS.command(vehicle.id)) {
      const cmd = JSON.parse(payload.toString());
      console.log(`[BEHAVIOR-${vehicle.id}] 📨 Menerima command: ${cmd.action}`);

      // Kirim respons jika ada responseTopic
      const responseTopic = packet.properties?.responseTopic;
      const corrData      = packet.properties?.correlationData;
      if (responseTopic) {
        const response = {
          vehicleId:  vehicle.id,
          command:    cmd.action,
          status:     "acknowledged",
          executedAt: new Date().toISOString(),
        };
        client.publish(responseTopic, JSON.stringify(response), {
          qos: QOS.AT_LEAST_ONCE,
          properties: {
            correlationData: corrData, // echo kembali untuk matching
            userProperties: { "responder": clientId },
          },
        });
        console.log(`[BEHAVIOR-${vehicle.id}] ✅ Respons dikirim ke ${responseTopic}`);
      }
    }
  });

  client.on("error",   (err) => console.error(`[BEHAVIOR-${vehicle.id}] ❌`, err.message));
  client.on("offline", ()    => console.warn(`[BEHAVIOR-${vehicle.id}] ⚠️  Offline`));
});
