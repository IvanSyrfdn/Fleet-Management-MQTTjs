// ============================================================
// subscribers/fleet-command-center.js
// Subscriber 1: Fleet Command Center
//
// Fitur MQTT yang didemonstrasikan:
//   ✅ Fitur 1  – Subscribe + QoS
//   ✅ Fitur 2  – Topic Wildcards (+ dan #)
//   ✅ Fitur 8  – Request-Response (kirim command → terima respons)
//   ✅ Fitur 9  – Shared Subscriptions (load balancing)
//   ✅ Fitur 10 – Flow Control (Receive Maximum)
// ============================================================

const mqtt = require("mqtt");
const { BROKER, TOPICS, QOS, VEHICLES } = require("../shared/constants");

const clientId = "fleet-command-center-1";

const client = mqtt.connect(`mqtt://${BROKER.host}:${BROKER.port}`, {
  clientId,
  protocolVersion: 5,
  properties: {
    // ── Fitur 10: Flow Control ──
    // Batasi broker agar tidak mengirim lebih dari 10 pesan sebelum dapat ACK
    receiveMaximum: 10,
  },
});

client.on("connect", () => {
  console.log("[COMMAND-CENTER] ✅ Terhubung ke broker");

  // ── Fitur 2: Wildcard + (single-level) ──
  // Subscribe ke GPS semua kendaraan sekaligus
  client.subscribe(TOPICS.ALL_GPS, { qos: QOS.AT_MOST_ONCE }, () =>
    console.log(`[COMMAND-CENTER] 📡 Wildcard(+): ${TOPICS.ALL_GPS}`)
  );

  // ── Fitur 2: Wildcard # (multi-level) ──
  // Subscribe ke semua alert
  client.subscribe("fleet/alerts/#", { qos: QOS.AT_LEAST_ONCE }, () =>
    console.log(`[COMMAND-CENTER] 🚨 Wildcard(#): fleet/alerts/#`)
  );

  // Subscribe status semua kendaraan (LWT)
  client.subscribe(TOPICS.ALL_STATUS, { qos: QOS.AT_LEAST_ONCE }, () =>
    console.log(`[COMMAND-CENTER] 🔌 Status: ${TOPICS.ALL_STATUS}`)
  );

  // ── Fitur 9: Shared Subscription ──
  // Format: $share/<group>/<topic>
  // Dua instance Command Center berbagi beban data engine
  client.subscribe("$share/command-group/fleet/+/engine", { qos: QOS.AT_LEAST_ONCE }, () =>
    console.log("[COMMAND-CENTER] ⚖️  Shared Sub: $share/command-group/fleet/+/engine")
  );

  // Subscribe ke response topic untuk menerima ACK dari kendaraan
  client.subscribe("fleet/response/+/behavior", { qos: QOS.AT_LEAST_ONCE }, () =>
    console.log("[COMMAND-CENTER] 💬 Response topic: fleet/response/+/behavior")
  );

  // ── Fitur 8: Request-Response ──
  // Kirim perintah ke setiap kendaraan setiap 30 detik
  let cmdSeq = 0;
  setInterval(() => {
    const actions = ["CHECK_ENGINE", "SPEED_LIMIT_80", "SEND_LOCATION", "SEATBELT_REMINDER"];
    const action  = actions[cmdSeq % actions.length];
    cmdSeq++;

    VEHICLES.forEach((vehicle) => {
      const correlationId = `cmd-${Date.now()}-${vehicle.id}`;
      const commandPayload = JSON.stringify({
        action,
        issuedBy:  "command-center",
        vehicleId: vehicle.id,
        timestamp: new Date().toISOString(),
      });

      client.publish(TOPICS.command(vehicle.id), commandPayload, {
        qos: QOS.EXACTLY_ONCE, // Command harus exactly-once
        properties: {
          // ── Fitur 6: Expiry pada command ──
          messageExpiryInterval: 15, // Command hangus dalam 15 detik

          // ── Fitur 8: Response Topic + Correlation Data ──
          responseTopic:   `fleet/response/${vehicle.id}/behavior`,
          correlationData: Buffer.from(correlationId),

          // ── Fitur 4: User Properties ──
          userProperties: {
            "issued-by":  "command-center",
            "priority":   "normal",
            "app-version": "1.0.0",
          },
        },
      });

      console.log(`[COMMAND-CENTER] 📤 Command [${action}] → ${vehicle.id} (corr: ${correlationId})`);
    });
  }, 30000);
});

// ── Handler pesan masuk ──────────────────────────────────────
client.on("message", (topic, payload, packet) => {
  let data;
  try { data = JSON.parse(payload.toString()); } catch { data = payload.toString(); }

  // GPS update
  if (topic.match(/^fleet\/[^/]+\/gps$/)) {
    const vehicleId = topic.split("/")[1];
    console.log(`[COMMAND-CENTER] 🗺️  GPS[${vehicleId}] → ${data.lat}, ${data.lng} | ${data.speed} km/h`);
    return;
  }

  // Alert
  if (topic.startsWith("fleet/alerts/")) {
    const level = topic.includes("critical") ? "🔴" : "🟡";
    console.log(`[COMMAND-CENTER] ${level} ALERT: ${data.message || JSON.stringify(data)}`);
    return;
  }

  // Status / LWT
  if (topic.startsWith("fleet/status/")) {
    const icon = data.status === "online" ? "🟢" : "🔴";
    console.log(`[COMMAND-CENTER] ${icon} STATUS[${data.vehicleId}]: ${data.status}`);
    return;
  }

  // Engine (via shared subscription)
  if (topic.match(/^fleet\/[^/]+\/engine$/)) {
    const vehicleId = topic.split("/")[1];
    if (data.overheating) {
      console.warn(`[COMMAND-CENTER] 🔥 OVERHEAT! Kendaraan ${vehicleId} suhu ${data.coolantTemp}°C`);
    }
    if (data.lowFuel) {
      console.warn(`[COMMAND-CENTER] ⛽ FUEL LOW! Kendaraan ${vehicleId} BBM ${data.fuelLevel}%`);
    }
    return;
  }

  // Response dari kendaraan
  if (topic.match(/^fleet\/response\/.+\/behavior$/)) {
    const corrId = packet.properties?.correlationData?.toString() || "N/A";
    console.log(`[COMMAND-CENTER] ✅ ACK dari ${data.vehicleId}: ${data.command} | corr: ${corrId}`);
    return;
  }
});

client.on("error",   (err) => console.error("[COMMAND-CENTER] ❌", err.message));
client.on("offline", ()    => console.warn("[COMMAND-CENTER] ⚠️  Broker offline"));
