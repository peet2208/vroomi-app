import { categories, distanceKm, enabled, nearby, visiblePins } from './map-places.js';

const el = (id) => document.getElementById(id);
const distance = (km) => (km < 1 ? Math.round(km * 1000) + ' ม.' : km.toFixed(1) + ' กม.');
export function startNearby({ L, map, icon, button, current, save, navigate, locate }) {
  const sheet = el('nearby'),
    card = el('placeCard'),
    markers = L.layerGroup().addTo(map);
  let data,
    kind = null,
    rows = [],
    limit = 10,
    origin,
    description,
    active,
    generation = 0,
    locating = false;
  const center = () => {
    const c = map.getCenter().wrap();
    origin = [c.lng, c.lat];
    description = 'กลางแผนที่';
  };
  function setOrigin() {
    const s = current();
    if (!s) return center();
    origin = s.point;
    description = s.accuracy ? 'ตำแหน่ง GPS ล่าสุด' : 'หมุดที่เลือก';
  }
  function showDetails(p) {
    active = p;
    el('pointName').textContent = p.name;
    el('pointType').textContent = categories[p.category];
    el('pointDistance').textContent = 'ระยะทางเส้นตรงโดยประมาณ ' + distance(p.distance) + ' จาก' + description;
    const facts = el('facts');
    facts.replaceChildren();
    function add(title, value) {
      const dt = document.createElement('dt'),
        dd = document.createElement('dd');
      dt.textContent = title;
      dd.append(value);
      facts.append(dt, dd);
    }
    add('เวลาเปิด–ปิด', p.hours);
    add('ค่าบริการ', p.fee);
    add(
      'ตรวจข้อมูลล่าสุด',
      new Date(p.checked_at).toLocaleDateString('th-TH', { dateStyle: 'medium', timeZone: 'Asia/Bangkok' }),
    );
    const link = document.createElement('a');
    link.href = 'https://www.openstreetmap.org/' + p.osm;
    link.rel = 'noopener noreferrer';
    link.target = '_blank';
    link.textContent = 'OpenStreetMap • ' + p.osm;
    add('แหล่งข้อมูล', link);
    if (!card.open) card.showModal();
  }
  function draw() {
    markers.clearLayers();
    if (!kind) return;
    const { x, y } = map.getSize();
    for (const p of visiblePins(rows, ([lng, lat]) => map.latLngToContainerPoint([lat, lng]), x, y)) {
      const pin = document.createElement('span');
      pin.className = 'public-icon';
      pin.append(icon(kind));
      L.marker([p.point[1], p.point[0]], {
        title: p.name,
        alt: p.name,
        icon: L.divIcon({ className: 'public-point', html: pin, iconSize: [44, 44] }),
      })
        .on('add', (e) => e.target.getElement().setAttribute('aria-label', categories[kind] + ' ' + p.name))
        .on('click', () => showDetails(p))
        .addTo(markers);
    }
  }
  map.on('moveend resize', draw);
  function render() {
    rows = nearby(data, kind, origin);
    el('origin').textContent = locating ? 'กำลังหาตำแหน่ง…' : description ? 'เรียงจาก' + description : '';
    el('nearStatus').textContent = !data
      ? 'โหลดสถานที่ไม่ได้ ลองเปิดใหม่'
      : !data.enabled
        ? 'ปิดข้อมูลสถานที่ชั่วคราว'
        : !kind
          ? 'เลือกหมวดเพื่อดูสถานที่'
          : !enabled(data, kind)
            ? 'หมวดนี้ปิดชั่วคราว'
            : rows.length
              ? categories[kind] + ' • ' + rows.length + ' จุด'
              : 'ยังไม่มีข้อมูลในหมวดนี้';
    for (const b of el('kinds').children) {
      b.disabled = !enabled(data, b.dataset.kind) && b.dataset.kind !== kind;
      b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    }
    el('near').setAttribute('aria-pressed', String(Boolean(kind && enabled(data, kind))));
    const list = el('nearRows');
    list.replaceChildren();
    for (const p of rows.slice(0, limit)) {
      const b = button(kind, p.name + ' ' + distance(p.distance), () => showDetails(p));
      const label = document.createElement('span'),
        km = document.createElement('small');
      label.textContent = p.name;
      km.textContent = distance(p.distance);
      b.append(label, km);
      list.append(b);
    }
    el('more').hidden = limit >= rows.length;
    draw();
  }
  function resetCard() {
    if (active && el('external').open) el('external').close();
    card.close();
    active = null;
  }
  card.onclose = () => {
    if (!card.open) active = null;
  };
  async function refresh() {
    const id = ++generation;
    let next = null;
    try {
      const res = await fetch('/data/places/bkk.geojson', {
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) next = await res.json();
    } catch {}
    if (id !== generation) return;
    if (data && JSON.stringify(data) === JSON.stringify(next)) return;
    if (active || card.open) resetCard();
    data = next;
    render();
  }
  function open() {
    setOrigin();
    limit = 10;
    sheet.showModal();
    render();
    if (!data) el('nearStatus').textContent = 'กำลังโหลดสถานที่…';
    refresh();
  }
  for (const [key, title] of Object.entries(categories)) {
    const b = button(key, title, () => {
      kind = kind === key ? null : key;
      limit = 10;
      render();
    });
    b.dataset.kind = key;
    b.append(title);
    el('kinds').append(b);
  }
  el('more').onclick = () => {
    limit += 10;
    render();
  };
  el('centerNear').onclick = () => {
    center();
    render();
  };
  el('locateNear').onclick = () => {
    if (locating) return;
    locating = true;
    render();
    locate((ok) => {
      locating = false;
      if (ok) setOrigin();
      else {
        center();
        description = 'กลางแผนที่ • ใช้ GPS ไม่ได้ ลองอนุญาตตำแหน่งแล้วกดอีกครั้ง';
      }
      render();
    });
  };
  el('viewPoint').onclick = () => {
    if (!active) return;
    const [lng, lat] = active.point;
    resetCard();
    sheet.close();
    map.setView([lat, lng], 16, { animate: false });
  };
  el('savePublic').onclick = () => {
    if (!active) return;
    const p = active;
    resetCard();
    sheet.close();
    save(p);
  };
  el('navPublic').onclick = () => {
    if (active) navigate(active.point);
  };
  setInterval(() => {
    if (!document.hidden && (kind || sheet.open)) refresh();
  }, 30000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      generation++;
      data = null;
      resetCard();
      render();
    } else if (kind || sheet.open) refresh();
  });
  return open;
}
