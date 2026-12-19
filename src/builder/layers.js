/**
 * Layers of a stacked build. Flat boards at the same height form a layer. Where two layers have a gap
 * between them, the gap is a circuit bay with two surfaces: the top of the lower layer and the underside
 * of the upper layer.
 */
export const MIN_GAP = 0.3;

const isBoard = (item) => item.type === 'box' && item.h <= 0.35 && item.w >= 0.8 && item.d >= 0.8 && item.rx === 0;

/** Half sizes of the shape's footprint, allowing for its turn. */
export function footprint(item) {
  const angle = (item.ry * Math.PI) / 180;
  const sin = Math.abs(Math.sin(angle));
  const cos = Math.abs(Math.cos(angle));
  return { x: item.x, z: item.z, halfX: (item.w * cos + item.d * sin) / 2, halfZ: (item.w * sin + item.d * cos) / 2 };
}

export function findLayers(items) {
  const boards = items.map((item, index) => ({ item, index })).filter(({ item }) => isBoard(item))
    .sort((a, b) => a.item.base + a.item.lift - (b.item.base + b.item.lift));
  const layers = [];
  for (const { item, index } of boards) {
    const bottom = item.base + item.lift;
    const last = layers.at(-1);
    if (last && Math.abs(last.bottom - bottom) < 0.05) {
      last.members.push(index);
      last.top = Math.max(last.top, bottom + item.h);
    } else layers.push({ bottom, top: bottom + item.h, members: [index] });
  }
  layers.forEach((layer, i) => {
    layer.number = i + 1;
    layer.name = layer.members.map((m) => items[m].layer).find(Boolean) || `Layer ${i + 1}`;
    layer.main = layer.members.reduce((best, m) => (items[m].w * items[m].d > items[best].w * items[best].d ? m : best));
  });
  const bays = [];
  for (let i = 0; i + 1 < layers.length; i++) {
    const gap = layers[i + 1].bottom - layers[i].top;
    if (gap < MIN_GAP) continue;
    bays.push({
      gap, lower: i, upper: i + 1,
      surfaces: [
        { face: 'up', layer: i, y: layers[i].top, gap, label: `${layers[i].name} top` },
        { face: 'down', layer: i + 1, y: layers[i + 1].bottom, gap, label: `${layers[i + 1].name} underside` },
      ],
    });
  }
  return { layers, bays };
}

/** Vertical extent [low, high] of an item, whichever way it faces. */
export function span(item) {
  if (item.face === 'down') return [item.base - item.lift - item.h, item.base - item.lift];
  const low = item.base + item.lift;
  return [low, low + item.h];
}

/** Is this item in view while editing a surface? Everything past the surface is hidden. */
export function shownOnSurface(item, surface) {
  const [low, high] = span(item);
  if (surface.face === 'up') return low <= surface.y + 0.01 && !(item.type === 'part' && item.face === 'down');
  return high >= surface.y - 0.01;
}
