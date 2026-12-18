/** Saved build and wiring, shared by the 3D lab and the diagram page. */
export const BUILD_KEY = 'atomic-iot-lab.build';
export const WIRES_KEY = 'atomic-iot-lab.wires';
/** Shapes in the 3D Builder, and the copy that was sent to the lab. */
export const MODEL_KEY = 'atomic-iot-lab.structures';
export const PLACED_KEY = 'atomic-iot-lab.placed';

export function loadList(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function saveList(key, list) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch { /* storage unavailable: nothing is kept after leaving the page */ }
}
