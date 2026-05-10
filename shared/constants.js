// ============================================================
// shared/constants.js
// Konstanta bersama untuk seluruh sistem Fleet Monitoring
// ============================================================

const BROKER = {
  host: process.env.MQTT_HOST || "localhost",
  port: parseInt(process.env.MQTT_PORT) || 1883,
  protocol: "mqtt",
};

// ── Topic Tree ──────────────────────────────────────────────
// fleet/
//   {vehicleId}/
//     gps          → lokasi & kecepatan
//     engine       → suhu, RPM, BBM
//     behavior     → pengereman, akselerasi, sabuk
//   alerts/
//     critical     → peringatan kritis
//     warning      → peringatan biasa
//   command/
//     {vehicleId}  → perintah ke kendaraan
//   status/
//     {vehicleId}  → online/offline (LWT)
const TOPICS = {
  gps:       (id) => `fleet/${id}/gps`,
  engine:    (id) => `fleet/${id}/engine`,
  behavior:  (id) => `fleet/${id}/behavior`,
  alertCritical: "fleet/alerts/critical",
  alertWarning:  "fleet/alerts/warning",
  command:   (id) => `fleet/command/${id}`,
  status:    (id) => `fleet/status/${id}`,

  // Wildcard subscriptions
  ALL_GPS:      "fleet/+/gps",
  ALL_ENGINE:   "fleet/+/engine",
  ALL_BEHAVIOR: "fleet/+/behavior",
  ALL_FLEET:    "fleet/#",
  ALL_STATUS:   "fleet/status/+",
};

// ── QoS levels ──────────────────────────────────────────────
const QOS = {
  AT_MOST_ONCE:  0,  // GPS telemetry (boleh hilang)
  AT_LEAST_ONCE: 1,  // Engine & behavior data
  EXACTLY_ONCE:  2,  // Command & critical alerts
};

// ── Simulated Vehicles ──────────────────────────────────────
const VEHICLES = [
  { id: "V001", name: "Truk Surabaya-01", type: "truck",  driver: "Budi Santoso" },
  { id: "V002", name: "Van Ekspres-07",   type: "van",    driver: "Siti Rahayu" },
  { id: "V003", name: "Pickup Logistik-3",type: "pickup", driver: "Agus Wijaya" },
];

// ── Route simulation (lat/lng sekitar Surabaya) ─────────────
const BASE_ROUTES = {
  V001: { lat: -7.2575,  lng: 112.7521 }, // Surabaya Pusat
  V002: { lat: -7.3458,  lng: 112.6831 }, // Sidoarjo
  V003: { lat: -7.1670,  lng: 112.6500 }, // Gresik
};

module.exports = { BROKER, TOPICS, QOS, VEHICLES, BASE_ROUTES };
