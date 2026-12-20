import { activeZone, checkZone } from './map-engine.js';
const el = (id) => document.getElementById(id);
const gps = el('gps');
const paths = {
  back: 'M20 12H4m7-7-7 7 7 7',
  info: 'M12 11v6m0-10v.1 M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0',
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15m6-12v15',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  calc: 'M5 2h14v20H5z M8 6h8M9 11h.1m6 0h.1M9 16h.1m6 0h.1',
  layers: 'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5M2 17l10 5 10-5',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  close: 'M5 5l14 14M5 19 19 5',
  fit: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M10 10h4v4h-4z',
  gps: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M12 1v4m0 14v4M1 12h4m14 0h4M10 12h4m-2-2v4',
  up: 'M6 15l6-6 6 6',
  route: 'M3 11l18-8-8 18-2-8z',
  check: 'M4 12l5 5L20 6',
  edit: 'M3 21l5-1L21 7l-4-4L4 16zM14 6l4 4',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  wait: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 6v6l4 2',
  rest: 'M3 8h14v6a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM17 9h2a3 3 0 0 1 0 6h-2M7 3v2m5-2v2',
  fuel: 'M3 21h12M5 21V3h8v18M6 10h7m0 3h3v4a2 2 0 0 0 4 0V8l-3-3',
  charge: 'M14 2 4 14h7l-1 8 10-12h-7z',
  food: 'M4 3v7h6V3M7 3v18m11 0V3q-5 3-4 11h4',
  toilets: 'M7 2v2m10-2v2M4 12V7h6v5M7 9v12m10 0v-6m-4 0 3-8h2l3 8z',
  parking: 'M8 20V4h5a5 5 0 0 1 0 10H8',
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg',
    svg = document.createElementNS(ns, 'svg'),
    path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'symbol');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', paths[name] || paths.pin);
  svg.append(path);
  return svg;
}
function button(name, title, click) {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('aria-label', title);
  b.append(icon(name));
  b.onclick = click;
  return b;
}
for (const node of document.querySelectorAll('[data-icon]')) node.prepend(icon(node.dataset.icon));
for (const d of document.querySelectorAll('dialog')) {
  const close = button('close', 'ปิด', () => d.close());
  close.className = 'close';
  d.prepend(close);
}
el('info').onclick = () => el('privacy').showModal();
function show(state, title, detail = '') {
  el('sheet').dataset.state = state;
  el('result').textContent = title;
  el('detail').textContent = detail;
  el('badge').replaceChildren(
    icon(
      { ready: 'pin', inside: 'check', locating: 'gps', outside: 'map', selected: 'pin' }[state] || 'info',
    ),
  );
}
function preferences() {
  const read = (key) => {
    try {
      return JSON.parse(localStorage.getItem('vroomi_' + key + '_v1'));
    } catch {
      try {
        return key === 'font_size' ? localStorage.getItem('vroomi_font_size_v1') : null;
      } catch {
        return null;
      }
    }
  };
  const scale = read('cfg')?.fontScale ?? read('font_size');
  document.documentElement.style.setProperty(
    '--font-scale',
    scale === 'lg' ? 1.18 : scale === 'md' ? 1.1 : 1,
  );
  const now = new Date(Date.now() + 7 * 3600000);
  const night = now.getUTCHours() < 8 || now.getUTCHours() >= 19;
  const period = now.toISOString().slice(0, 10) + (night ? '-night' : '-day');
  const override = read('theme_override');
  document.body.classList.toggle('dark-mode', override?.periodKey === period ? override.isDark : night);
  document.body.classList.toggle('eye-shield-on', read('eye_shield') !== 0);
}
const toggle = el('toggle'),
  sheet = el('sheet');
function expand(open) {
  toggle.setAttribute('aria-expanded', String(open));
  el('actions').hidden = !open;
  sheet.scrollTop = 0;
}
let startY,
  dragged = false;
toggle.onpointerdown = (e) => {
  startY = e.clientY;
  dragged = false;
  toggle.setPointerCapture(e.pointerId);
};
toggle.onpointerup = (e) => {
  if (startY != null && Math.abs(startY - e.clientY) > 22) {
    dragged = true;
    expand(e.clientY < startY);
  }
  startY = null;
};
toggle.onpointercancel = () => {
  startY = null;
};
toggle.onclick = (e) => {
  if (!dragged || !e.detail) expand(el('actions').hidden);
  dragged = false;
};
sheet.onkeydown = (e) => {
  if (e.key === 'Escape') {
    expand(false);
    toggle.focus();
  }
};

function start(L) {
  const platform = el('platform');
  const map = L.map('map', {
    inertia: !matchMedia('(prefers-reduced-motion: reduce)').matches,
    tapHold: false,
    attributionControl: false,
    zoomControl: false,
    zoomAnimation: false,
    fadeAnimation: false,
    markerZoomAnimation: false,
    minZoom: 3,
    maxZoom: 19,
  }).setView([13.745, 100.52], 12);
  new ResizeObserver(() => map.invalidateSize({ animate: false, debounceMoveend: true })).observe(el('map'));
  L.control.attribution({ prefix: false }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    maxZoom: 19,
    updateWhenIdle: true,
  })
    .on('tileerror', () => (el('tile-error').hidden = false))
    .on('tileload', () => (el('tile-error').hidden = true))
    .addTo(map);
  const zones = L.layerGroup().addTo(map),
    pins = L.layerGroup().addTo(map),
    places = L.layerGroup().addTo(map);
  let data,
    selection,
    pending = false,
    error,
    request = 0,
    expiry,
    generation = 0;
  const labels = {
    inside: 'อยู่ในโซนตามข้อมูลที่มี',
    outside: 'อยู่นอกโซนตามข้อมูลที่มี',
    near_boundary: 'ใกล้ขอบเขต ยังไม่แน่ชัด',
    unavailable: 'ยังตรวจสอบไม่ได้',
  };
  function render() {
    clearTimeout(expiry);
    zones.clearLayers();
    pins.clearLayers();
    const name = platform.value,
      zone = activeZone(data, name),
      raw = data?.features;
    const meta = Array.isArray(raw) ? raw.find((f) => f?.properties?.platform === name)?.properties : null;
    const pos = selection?.point;
    gps.disabled = pending;
    el('fit').disabled = !zone;
    for (const id of ['save', 'route']) el(id).disabled = !pos;
    el('check').textContent = pos && !error ? 'เช็กตำแหน่งนี้' : 'เลือกกลางแผนที่';
    el('check').prepend(icon('map'));
    if (zone) {
      expiry = setTimeout(
        render,
        Math.min(2147483647, Math.max(0, Date.parse(meta.expires_at) - Date.now())),
      );
      if (el('areas').checked)
        L.geoJSON(zone, {
          interactive: false,
          style: {
            color: document.body.classList.contains('dark-mode') ? '#004730' : '#14664c',
            weight: 3,
            fillColor: '#46c789',
            fillOpacity: 0.19,
          },
        }).addTo(zones);
    }
    if (pos) {
      const ll = [pos[1], pos[0]];
      if (el('accuracy').checked)
        L.circle(ll, {
          radius: Math.max(50, selection.accuracy),
          color: '#a34518',
          weight: 1,
          fillOpacity: 0.12,
          interactive: false,
        }).addTo(pins);
      L.circleMarker(ll, {
        radius: 9,
        weight: 3,
        color: '#fff',
        fillColor: selection.accuracy ? '#145bce' : '#c3371c',
        fillOpacity: 1,
        interactive: false,
      }).addTo(pins);
    }
    if (pending) return show('locating', 'กำลังหาตำแหน่ง…', 'แตะแผนที่เพื่อเลือกเองได้');
    if (error) return show(...error);
    if (!zone) {
      if (data?.enabled === false || meta?.enabled === false)
        return show('disabled', 'ปิดข้อมูลโซนชั่วคราว', 'ลองเลือกแพลตฟอร์มอื่น');
      if (Date.parse(meta?.expires_at) <= Date.now())
        return show('expired', 'ข้อมูลโซนหมดอายุ', 'ลองเลือกแพลตฟอร์มอื่น');
      return show('unavailable', labels.unavailable, 'ข้อมูลไม่พร้อม ลองเปลี่ยนแพลตฟอร์มหรือรอสักครู่');
    }
    if (!pos) return show('ready', 'แตะแผนที่เพื่อเช็กโซน', 'หรือกดปุ่มตำแหน่งขวา');
    const state = checkZone(data, name, pos, selection.accuracy);
    show(
      state,
      labels[state],
      name +
        ' • ' +
        (selection.accuracy ? 'GPS ±' + Math.ceil(selection.accuracy) + ' ม. • ' : '') +
        'เผื่อ GPS คลาดเคลื่อน ' +
        Math.ceil(Math.max(50, selection.accuracy)) +
        ' ม.',
    );
  }
  function choose(ll, accuracy = 0) {
    if (
      !Number.isFinite(ll.lat) ||
      Math.abs(ll.lat) > 90 ||
      !Number.isFinite(ll.lng) ||
      Math.abs(ll.lng) > 180
    )
      return;
    request++;
    pending = false;
    error = null;
    selection = { point: [ll.lng, ll.lat], accuracy };
    render();
    expand(true);
  }
  // Cancel a long press on pan, pinch or pointer cancellation. Keep Leaflet in charge of gestures.
  let hold,
    origin,
    lastHold = 0;
  function cancelHold() {
    clearTimeout(hold);
    origin = null;
  }
  const surface = el('map');
  surface.addEventListener('pointerdown', (e) => {
    cancelHold();
    if (!e.isPrimary || e.pointerType === 'mouse' || e.target.closest('a,.leaflet-marker-icon')) return;
    origin = e;
    hold = setTimeout(() => {
      lastHold = performance.now();
      choose(map.mouseEventToLatLng(e).wrap());
      cancelHold();
    }, 550);
  });
  surface.addEventListener('pointermove', (e) => {
    if (origin && Math.hypot(e.clientX - origin.clientX, e.clientY - origin.clientY) > 9) cancelHold();
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave'])
    surface.addEventListener(type, cancelHold);
  map.on('movestart', cancelHold);
  map.on('click contextmenu', (e) => {
    if (e.originalEvent) L.DomEvent.preventDefault(e.originalEvent);
    if (lastHold && performance.now() - lastHold < 650) return;
    cancelHold();
    choose(e.latlng.wrap());
  });

  el('map').onkeydown = (e) => {
    if (e.key === 'Enter' && e.target === el('map')) {
      choose(map.getCenter().wrap());
      toggle.focus();
    }
  };
  el('check').onclick = () => {
    if (!selection || error) choose(map.getCenter().wrap());
    else render();
    expand(false);
    toggle.focus();
  };
  platform.onchange = render;
  el('layers').onclick = () => el('layer').showModal();
  el('areas').onchange = el('accuracy').onchange = render;
  el('personal').onchange = () => (el('personal').checked ? places.addTo(map) : places.remove());
  el('plus').onclick = () => map.zoomIn(1, { animate: false });
  el('minus').onclick = () => map.zoomOut(1, { animate: false });
  el('fit').onclick = () => {
    const zone = activeZone(data, platform.value);
    if (!zone) return render();
    el('areas').checked = true;
    render();
    expand(false);
    map.invalidateSize();
    map.fitBounds(L.geoJSON(zone).getBounds(), {
      paddingTopLeft: [12, 58],
      paddingBottomRight: [65, 24],
      animate: false,
    });
  };
  el('zone').onclick = () => {
    expand(false);
    el('map').focus();
  };
  gps.onclick = () => locate();
  function locate(done) {
    if (pending && done) {
      done(false);
      return;
    }

    const id = ++request;
    selection = null;
    pending = true;
    error = null;
    expand(false);
    render();
    function fail(code) {
      if (id !== request) {
        done?.(false);
        return;
      }
      pending = false;
      error =
        code === 1
          ? ['denied', 'ยังไม่ได้รับสิทธิ์ตำแหน่ง', 'อนุญาตในเบราว์เซอร์ หรือแตะเลือกจุดเอง']
          : code === 3
            ? ['timeout', 'ค้นหาตำแหน่งนานเกินไป', 'กด GPS เพื่อลองอีกครั้ง หรือแตะแผนที่']
            : ['unavailable', labels.unavailable, 'GPS ไม่พร้อมหรือคลาดเคลื่อนมาก ลองแตะแผนที่'];
      render();
      done?.(false);
    }
    try {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (id !== request) {
            done?.(false);
            return;
          }
          const { longitude: lng, latitude: lat, accuracy } = coords;
          if (
            !Number.isFinite(accuracy) ||
            accuracy <= 0 ||
            accuracy > 200 ||
            !Number.isFinite(lng) ||
            !Number.isFinite(lat) ||
            Math.abs(lng) > 180 ||
            Math.abs(lat) > 90
          )
            return fail();
          choose({ lng, lat }, accuracy);
          map.setView([lat, lng], 14, { animate: false });
          done?.(true);
        },
        (e) => fail(e.code),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
      );
    } catch {
      fail();
    }
  }
  let destination;
  el('route').onclick = () => {
    if (selection) {
      destination = selection.point;
      el('external').showModal();
    }
  };
  el('go').onclick = () => {
    const url = new URL('https://www.google.com/maps/dir/');
    url.searchParams.set('api', '1');
    url.searchParams.set('destination', destination[1] + ',' + destination[0]);
    window.open(url.href, '_blank', 'noopener,noreferrer');
    el('external').close();
  };
  const lazy = async (fn) => {
    try {
      const tools = await import('./map-tools.js');
      fn(tools);
    } catch {
      show('unavailable', 'เปิดเครื่องมือไม่ได้', 'ตรวจการเชื่อมต่อแล้วลองใหม่');
    }
  };

  function edit(tools, p, source) {
    const point = p?.point || source?.point || selection.point;
    el('placeTitle').textContent = p ? 'แก้ไขจุด' : 'บันทึกจุดนี้';
    el('label').value = p?.name || source?.name.slice(0, 60) || '';
    el('note').value = p?.note || '';
    el('category').replaceChildren(...Object.entries(tools.types).map(([v, t]) => new Option(t, v)));
    el('category').value = p?.type || source?.category || 'wait';
    el('problem').textContent = '';
    el('editor').onsubmit = (e) => {
      e.preventDefault();
      if (!el('place').open) return;
      try {
        tools.writePlace(
          localStorage,
          {
            id: p?.id || crypto.randomUUID(),
            name: el('label').value.trim(),
            type: el('category').value,
            note: el('note').value.trim(),
            point,
          },
          p,
        );
      } catch (err) {
        el('problem').textContent = err.name === 'Error' ? err.message : 'บันทึกไม่ได้ ตรวจพื้นที่และสิทธิ์จัดเก็บ';
        return;
      }
      el('place').close();
      list(tools);
      if (!el('list').open) el('list').showModal();
    };
    el('place').showModal();
    el('label').focus();
  }
  function list(tools) {
    const rows = el('rows');
    rows.replaceChildren();
    places.clearLayers();
    let all;
    try {
      all = tools.readPlaces(localStorage);
    } catch {
      rows.textContent = 'อ่านจุดไม่ได้ ตรวจสิทธิ์จัดเก็บของเบราว์เซอร์';
      return;
    }
    if (!all.length) rows.textContent = 'ยังไม่มีจุด • แตะแผนที่เพื่อบันทึก';
    for (const p of all) {
      const ll = { lng: p.point[0], lat: p.point[1] };
      const select = () => {
        el('list').close();
        choose(ll);
        map.setView(ll, Math.max(14, map.getZoom()), { animate: false });
      };
      const pin = document.createElement('span');
      pin.className = 'pin-icon';
      pin.append(icon(p.type));
      L.marker(ll, {
        title: p.name,
        alt: p.name,
        icon: L.divIcon({ className: 'private-point', html: pin, iconSize: [36, 36], iconAnchor: [18, 40] }),
      })
        .on('add', (e) => e.target.getElement().setAttribute('aria-label', p.name))
        .addTo(places)
        .on('click', select);
      const row = document.createElement('div');
      row.className = 'row';
      const open = button(p.type, p.name, select);
      const body = document.createElement('span');
      const type = document.createElement('small');
      type.textContent = tools.types[p.type];
      type.className = 'type-tag';
      body.append(p.name, type);
      if (p.note) {
        const note = document.createElement('small');
        note.textContent = p.note;
        body.append(note);
      }
      open.append(body);
      open.setAttribute('aria-label', p.name + ' ' + tools.types[p.type]);
      row.append(
        open,
        button('edit', 'แก้ไข ' + p.name, () => edit(tools, p)),
        button('trash', 'ลบ ' + p.name, () => {
          el('removeName').textContent = p.name;
          el('confirmDelete').onclick = () => {
            try {
              const key = tools.prefix + p.id;
              if (localStorage.getItem(key) !== JSON.stringify(p)) throw Error();
              localStorage.removeItem(key);
              el('remove').close();
              list(tools);
            } catch {
              el('removeName').textContent = 'ลบไม่ได้ กรุณาเปิดรายการใหม่';
            }
          };
          el('remove').showModal();
        }),
      );
      rows.append(row);
    }
  }
  el('save').onclick = () =>
    lazy((tools) => {
      if (selection) edit(tools);
    });
  el('places').onclick = () =>
    lazy((tools) => {
      list(tools);
      el('list').showModal();
    });
  el('add').onclick = () => {
    el('list').close();
    request++;
    pending = false;
    error = null;
    selection = null;
    render();
    expand(false);
    show('ready', 'แตะแผนที่เพื่อเลือกจุด', 'จากนั้นกด “บันทึกจุดนี้”');
    el('map').focus();
  };
  window.addEventListener('storage', (e) => {
    if (!e.key || e.key.startsWith('vroomi_map_place_v1:')) lazy(list);
  });
  try {
    if (Object.keys(localStorage).some((k) => k.startsWith('vroomi_map_place_v1:'))) lazy(list);
  } catch {}
  let openNearby;
  el('near').onclick = async () => {
    el('near').disabled = true;
    try {
      const { startNearby } = await import('./map-nearby.js');
      openNearby ??= startNearby({
        map,
        L,
        icon,
        button,
        locate,
        current: () => selection,
        save: (source) => lazy((tools) => edit(tools, null, source)),
        navigate: (point) => {
          destination = point;
          el('external').showModal();
        },
      });
      openNearby();
    } catch {
      show('unavailable', 'เปิดสถานที่ไม่ได้', 'เชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่');
    } finally {
      el('near').disabled = false;
    }
  };
  el('calc').onclick = el('cost').onclick = () =>
    lazy(({ moveCost, readRates, saveRates, remaining }) => {
      const form = el('numbers');
      const fields = { rate: el('rememberRate'), hourly: el('rememberHourly') };
      try {
        const saved = readRates(localStorage);
        for (const [key, checkbox] of Object.entries(fields)) {
          checkbox.checked = Object.hasOwn(saved, key);
          if (checkbox.checked) el(key).value = saved[key];
        }
      } catch {
        el('memoryStatus').textContent = 'เครื่องนี้ไม่อนุญาตให้จดจำค่า';
      }
      function remember() {
        const rates = {};
        for (const [key, checkbox] of Object.entries(fields))
          if (checkbox.checked) rates[key] = el(key).value.trim();
        try {
          saveRates(localStorage, rates);
          const saved = readRates(localStorage);
          el('memoryStatus').textContent =
            Object.keys(rates).length !== Object.keys(saved).length
              ? 'กรอกค่าที่ถูกต้องเพื่อจดจำ'
              : Object.keys(saved).length
                ? 'จำค่าที่เลือกแล้ว'
                : 'ไม่ได้จดจำค่าไว้';
        } catch {
          el('memoryStatus').textContent = 'จัดเก็บหรือล้างค่าไม่ได้ ตรวจสิทธิ์ของเบราว์เซอร์';
        }
      }
      for (const checkbox of Object.values(fields)) checkbox.onchange = remember;
      el('forget').onclick = () => {
        for (const checkbox of Object.values(fields)) checkbox.checked = false;
        remember();
      };
      function update() {
        const values = Array.from(form.elements, (n) => n.value).slice(0, 5);
        const sums = moveCost(values);
        for (const preset of el('rates').querySelectorAll('button'))
          preset.setAttribute('aria-pressed', String(Number(values[2]) === Number(preset.dataset.rate)));
        const expected = el('expected').value.trim();
        const balance = remaining(expected, sums);
        el('estimate').hidden = !expected || !sums;
        const money = (n) => Number(n).toLocaleString('th-TH', { maximumFractionDigits: 2 });
        el('summary').textContent =
          balance === null
            ? 'กรอกยอดตั้งแต่ 0 บาท ทศนิยมไม่เกิน 2 ตำแหน่ง'
            : 'หากได้งานเพิ่ม ' +
              money(expected) +
              ' บาท ตามที่กรอก ' +
              (balance < 0
                ? 'จะขาดอีกประมาณ ' + money(-balance) + ' บาท'
                : balance === 0
                  ? 'จะพอดีต้นทุน'
                  : 'จะเหลือประมาณ ' + money(balance) + ' บาท') +
              ' หลังหักค่าเดินทางและค่าเวลา';
        for (const key of ['travel', 'time', 'total'])
          el(key).textContent = sums
            ? sums[key].toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
              ' บาท'
            : '—';
        el('hint').textContent = sums
          ? 'ค่าเดินทางรวมค่าใช้จ่ายเพิ่มแล้ว บวกค่าเวลาเพื่อหายอดที่คุ้มต้นทุน'
          : values.includes('')
            ? 'กรอกให้ครบทุกช่อง ใส่ 0 ได้หากไม่มีค่าใช้จ่าย'
            : 'ตรวจตัวเลขอีกครั้ง ระยะทางและเวลาต้องมากกว่า 0 ไม่เกิน 10,000 กม. และ 1,440 นาที ค่าใช้จ่ายไม่เกิน 1 ล้านบาท';
      }
      for (const preset of el('rates').querySelectorAll('button')) {
        preset.onclick = () => {
          el('rate').value = preset.dataset.rate;
          if (fields.rate.checked) remember();
          update();
        };
      }
      form.oninput = (e) => {
        if (fields[e.target.id]?.checked) remember();
        update();
      };
      form.onsubmit = (e) => e.preventDefault();
      el('clear').onclick = () => {
        form.reset();
        update();
      };
      update();
      el('move').showModal();
    });
  async function refresh() {
    const id = ++generation;
    let next = null;
    try {
      const res = await fetch('/data/zones/sample-bkk.geojson', {
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) next = await res.json();
    } catch {
      /* Fail closed on network errors and invalid JSON. */
    }
    if (id !== generation) return;
    data = next;
    render();
  }
  refresh();
  setInterval(() => {
    if (!document.hidden) {
      preferences();
      refresh();
    }
  }, 30000);
  document.addEventListener('visibilitychange', () => {
    generation++;
    data = null;
    render();
    if (!document.hidden) refresh();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) refresh();
  });
}
preferences();
if (window.L && document.querySelector('link[integrity]').sheet) start(window.L);
else {
  show('unavailable', 'โหลดแผนที่ไม่ได้', 'ตรวจการเชื่อมต่อแล้วลองเปิดอีกครั้ง');
  for (const b of document.querySelectorAll('button:not(#info,.close)')) b.disabled = true;
}
