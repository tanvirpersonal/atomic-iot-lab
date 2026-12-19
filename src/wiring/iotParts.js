/** Parts placed from the 3D Builder that can be wired in the diagram. Ids look like "led1". */
import { PLACED_KEY, loadList } from '../store.js';

export const IOT_PINS = {
  led: ['A', 'K'],
  resistor: ['A', 'B'],
  buzzer: ['+', '-'],
  button: ['A', 'B'],
};
export const IOT_TITLES = { led: 'LED', resistor: 'Resistor 220 Ω', buzzer: 'Buzzer', button: 'Push button' };

export const iotKind = (id) => id.replace(/\d+$/, '');
export const isIotId = (id) => /^(led|resistor|buzzer|button)\d+$/.test(id.split(':')[0]);

/** Wireable parts in the model that was sent to the lab. */
export function placedParts() {
  const seen = new Set();
  return loadList(PLACED_KEY)
    .filter((item) => item?.type === 'part' && typeof item.uid === 'string' && Object.hasOwn(IOT_PINS, item.part)
      && iotKind(item.uid) === item.part && !seen.has(item.uid) && seen.add(item.uid))
    .map((item) => ({ id: item.uid, kind: item.part }));
}

const FREE_PINS = ['D32', 'D15', 'D5', 'D2'];

/** A safe starting circuit for the placed parts: each LED gets a resistor, every part gets a free GPIO. */
export function autoIot(parts) {
  const wires = [];
  const pins = [...FREE_PINS];
  const resistors = parts.filter((p) => p.kind === 'resistor').map((p) => p.id);
  for (const { id, kind } of parts) {
    if (kind === 'led') {
      const resistor = resistors.shift();
      if (!resistor || !pins.length) continue;
      wires.push([`esp32:${pins.shift()}`, `${resistor}:A`], [`${resistor}:B`, `${id}:A`], [`${id}:K`, 'esp32:GND.2']);
    } else if ((kind === 'buzzer' || kind === 'button') && pins.length) {
      const [signal, ground] = kind === 'buzzer' ? ['+', '-'] : ['A', 'B'];
      wires.push([`esp32:${pins.shift()}`, `${id}:${signal}`], [`${id}:${ground}`, 'esp32:GND.2']);
    }
  }
  return wires;
}
