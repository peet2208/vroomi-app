export const categories = {
  charge: 'จุดชาร์จ EV',
  fuel: 'ปั๊มน้ำมัน',
  toilets: 'ห้องน้ำ',
  parking: 'ที่จอดรถ',
  rest: 'จุดพักรถ',
};
export const unknown = 'ยังไม่มีข้อมูล';
const validPoint = (p) =>
  Array.isArray(p) &&
  p.length === 2 &&
  p.every(Number.isFinite) &&
  Math.abs(p[0]) <= 180 &&
  Math.abs(p[1]) <= 90;
export function distanceKm(a, b) {
  if (!validPoint(a) || !validPoint(b)) return Infinity;
  const rad = Math.PI / 180;
  const h =
    Math.sin(((a[1] - b[1]) * rad) / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((a[0] - b[0]) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function enabled(data, category) {
  return (
    data?.type === 'FeatureCollection' &&
    data.enabled === true &&
    Object.hasOwn(categories, category) &&
    data.categories?.[category] === true &&
    Array.isArray(data.features)
  );
}
export function nearby(data, category, origin) {
  if (!enabled(data, category) || !validPoint(origin)) return [];
  const rows = [];
  for (const feature of data.features) {
    const props = feature?.properties,
      point = feature?.geometry?.coordinates;
    if (
      feature?.type !== 'Feature' ||
      feature.geometry?.type !== 'Point' ||
      !validPoint(point) ||
      props?.category !== category ||
      typeof props.name !== 'string' ||
      !props.name.trim() ||
      !/^(node|way)\/[1-9]\d*$/.test(props.osm) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(props.checked_at) ||
      !Number.isFinite(Date.parse(props.checked_at))
    )
      continue;
    const hours = (typeof props.opening_hours === 'string' && props.opening_hours.trim()) || unknown;
    const fee =
      props.fee === 'no'
        ? 'ไม่มีค่าบริการตามข้อมูล OSM'
        : props.fee === 'yes'
          ? 'มีค่าบริการ • ยังไม่มีข้อมูลราคา'
          : unknown;
    rows.push({ ...props, point, hours, fee, distance: distanceKm(origin, point) });
  }
  return rows.sort((a, b) => a.distance - b.distance);
}
// Keep the closest visible point in each screen cell. The list retains all results.
export function visiblePins(rows, project, width, height) {
  const used = new Set(),
    pins = [];
  for (const row of rows) {
    const { x, y } = project(row.point);
    if (x < 0 || x > width || y < 0 || y > height) continue;
    const cell = Math.floor(x / 50) + ',' + Math.floor(y / 50);
    if (used.has(cell)) continue;
    used.add(cell);
    pins.push(row);
    if (pins.length === 36) break;
  }
  return pins;
}
