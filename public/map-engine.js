// Small WGS84 polygons around Bangkok. GeoJSON coordinates are [longitude, latitude].
const validPoint = p => Array.isArray(p) && p.length === 2 &&
  p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;

function validRing(ring) {
  if (!Array.isArray(ring) || ring.length < 4 || !ring.every(validPoint)) return false;
  const [x,y] = ring[0];
  if (ring.at(-1)[0] !== x || ring.at(-1)[1] !== y) return false;
  return Math.abs(ring.slice(1).reduce((sum, [a,b], i) =>
    sum + (ring[i][0]-x)*(b-y) - (ring[i][1]-y)*(a-x), 0)) > 0;
}

export function activeZone(data, platform, now = Date.now()) {
  if (data?.enabled !== true || data.type !== 'FeatureCollection' ||
      !Array.isArray(data.features)) return null;
  const matches = data.features.filter(f => f?.properties?.platform === platform);
  if (matches.length !== 1) return null;
  const f = matches[0], meta = f.properties, rings = f.geometry?.coordinates;
  if (f.type !== 'Feature' || meta.is_sample !== true || meta.enabled !== true ||
      !(Date.parse(meta.effective_date) <= now && now < Date.parse(meta.expires_at)) ||
      f.geometry?.type !== 'Polygon' || !Array.isArray(rings) ||
      !rings.length || !rings.every(validRing)) return null;
  return f;
}

export function checkZone(data, platform, point, accuracy = 0, now = Date.now()) {
  const zone = activeZone(data, platform, now);
  if (!zone || !validPoint(point) || !Number.isFinite(accuracy) ||
      accuracy < 0 || accuracy > 200) return 'unavailable';

  const [lon, lat] = point;
  const radius = Math.max(50, accuracy);
  let inside = false;
  for (const ring of zone.geometry.coordinates) {
    for (let i = 1; i < ring.length; i++) {
      const [a,b] = ring[i-1], [c,d] = ring[i];
      // Project onto each finite segment in local metres, including its endpoints.
      const scale = 111195 * Math.cos((b+d) * Math.PI / 360);
      const x = (lon-a)*scale, y = (lat-b)*111195;
      const dx = (c-a)*scale, dy = (d-b)*111195;
      const t = Math.max(0, Math.min(1, (x*dx+y*dy)/(dx*dx+dy*dy || 1)));
      if (Math.hypot(x-t*dx, y-t*dy) <= radius + 1e-8) return 'near_boundary';
      // Even-odd crossing handles holes regardless of winding.
      if ((b > lat) !== (d > lat) && lon < a+(lat-b)*(c-a)/(d-b)) inside = !inside;
    }
  }
  return inside ? 'inside' : 'outside';
}
