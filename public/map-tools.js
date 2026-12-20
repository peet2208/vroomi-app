export const types = {
  wait: 'รอรับงาน',
  rest: 'พักรถ',
  toilets: 'ห้องน้ำ',
  fuel: 'เติมน้ำมัน',
  charge: 'ชาร์จไฟ',
  food: 'อาหาร',
  parking: 'ที่จอดรถ',
  other: 'อื่น ๆ',
};
export const prefix = 'vroomi_map_place_v1:';
export function validPlace(p) {
  return (
    p &&
    typeof p.id === 'string' &&
    /^[a-z0-9-]{1,64}$/i.test(p.id) &&
    typeof p.name === 'string' &&
    p.name.trim().length > 0 &&
    p.name.length <= 60 &&
    typeof p.note === 'string' &&
    p.note.length <= 160 &&
    Object.hasOwn(types, p.type) &&
    Array.isArray(p.point) &&
    p.point.length === 2 &&
    p.point.every(Number.isFinite) &&
    Math.abs(p.point[0]) <= 180 &&
    Math.abs(p.point[1]) <= 90
  );
}
// One key per place so a stale tab never replaces an unrelated point.
export function readPlaces(store) {
  const places = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (!key?.startsWith(prefix)) continue;
    let p;
    const raw = store.getItem(key);
    try {
      p = JSON.parse(raw);
    } catch {
      continue;
    }
    if (validPlace(p) && prefix + p.id === key) places.push(p);
  }
  return places;
}
export function writePlace(store, place, previous = null) {
  if (!validPlace(place)) throw Error('กรอกชื่อและเลือกตำแหน่งอีกครั้ง');
  const key = prefix + place.id;
  if (store.getItem(key) !== (previous ? JSON.stringify(previous) : null))
    throw Error('จุดนี้มีการเปลี่ยนแปลง กรุณาเปิดรายการใหม่');
  store.setItem(key, JSON.stringify(place));
}
export function moveCost(values) {
  if (
    values.length !== 5 ||
    values.some((v) => typeof v !== 'string' || !/^\d{1,7}(\.\d{1,3})?$/.test(v.trim()))
  )
    return null;
  const [km, minutes, rate, hourly, extra] = values.map(Number);
  if (km <= 0 || minutes <= 0 || minutes > 1440 || km > 10000 || Math.max(rate, hourly, extra) > 1000000)
    return null;
  // Thousandths of each input, rounded to satang per component.
  const [d, m, r, h, e] = values.map((v) => Math.round(Number(v) * 1000));
  const travel = Math.round((d * r + e * 1000) / 10000),
    time = Math.round((m * h) / 600000);
  return { travel: travel / 100, time: time / 100, total: (travel + time) / 100 };
}

export function remaining(expected, sums) {
  if (!sums || typeof expected !== 'string' || !/^\d{1,7}(\.\d{1,2})?$/.test(expected.trim())) return null;
  return (Math.round(Number(expected) * 100) - Math.round(sums.total * 100)) / 100;
}

const validRate = (value) =>
  typeof value === 'string' && /^\d{1,7}(\.\d{1,3})?$/.test(value) && Number(value) <= 1000000;
const preferenceKey = 'vroomi_map_rates_v1';
export function readRates(storage) {
  const result = {};
  let saved;
  try {
    saved = JSON.parse(storage.getItem(preferenceKey));
  } catch {
    return result;
  }
  for (const key of ['rate', 'hourly']) if (validRate(saved?.[key])) result[key] = saved[key];
  return result;
}
export function saveRates(storage, rates) {
  const safe = {};
  for (const key of ['rate', 'hourly']) if (validRate(rates[key])) safe[key] = rates[key];
  if (Object.keys(safe).length) storage.setItem(preferenceKey, JSON.stringify(safe));
  else storage.removeItem(preferenceKey);
}
