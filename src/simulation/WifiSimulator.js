/** Radio link and a virtual cloud. No rendering here. */
export const SSID = 'AtomicBooth_AP';
export const BOOTH = { x: -7, z: -5 };
export const RANGE = { onboard: 12, antenna: 28 }; // metres
const SENSITIVITY = -90; // dBm: below this the link drops
const LOG_LIMIT = 30;

/** Log-distance path loss, scaled so the signal reaches SENSITIVITY exactly at the range. */
export function signal(distance, hasAntenna) {
  const range = hasAntenna ? RANGE.antenna : RANGE.onboard;
  const rssi = SENSITIVITY + 27 * Math.log10(range / Math.max(distance, 0.5));
  const margin = Math.max(0, Math.min(12, rssi - SENSITIVITY));
  return {
    distance, range, rssi: Math.round(rssi),
    connected: distance <= range,
    loss: distance > range ? 1 : 0.01 + 0.5 * (1 - margin / 12),
    latency: Math.round(30 + (12 - margin) * 25),
  };
}

export class Cloud {
  constructor() {
    this.desired = 'stop';
    this.log = [];
    this.sent = 0;
    this.lost = 0;
    this.version = 0;    // changes whenever the panel should redraw
    this.packets = [];   // waiting to be animated: { up, delivered, latency }
  }

  /** Try to move one message across the link. Returns true if it arrived. */
  transfer(link, up, text, random = Math.random) {
    const delivered = link.connected && random() >= link.loss;
    this.sent++;
    if (!delivered) this.lost++;
    if (link.connected) this.packets.push({ up, delivered, latency: link.latency });
    if (text !== null) this.record(delivered ? text : `✗ lost: ${text}`);
    this.version++;
    return delivered;
  }

  record(text) {
    this.log.unshift(text.slice(0, 160));
    this.log.length = Math.min(this.log.length, LOG_LIMIT);
    this.version++;
  }

  command(name) {
    this.desired = name;
    this.record(`☁ desired = ${name}`);
  }
}
