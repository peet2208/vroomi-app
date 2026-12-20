import { activeZone, checkZone } from './map-engine.js';

const el = id => document.getElementById(id);
const gps = el('gps');
function show(state, title, detail = '') {
  el('result').dataset.state = state;
  el('result').textContent = title;
  el('detail').textContent = detail;
}

function preferences() {
  const read = key => {
    try { return JSON.parse(localStorage.getItem('vroomi_' + key + '_v1')); }
    catch { return null; }
  };
  const scale = read('cfg')?.fontScale ?? read('font_size');
  document.documentElement.style.setProperty('--font-scale', scale === 'lg' ? 1.18 : scale === 'md' ? 1.1 : 1);
  const now = new Date(Date.now() + 7 * 3600000);
  const night = now.getUTCHours() < 8 || now.getUTCHours() >= 19;
  const period = now.toISOString().slice(0,10) + (night ? '-night' : '-day');
  const override = read('theme_override');
  document.body.classList.toggle('dark-mode', override?.periodKey === period ? override.isDark : night);
  document.body.classList.toggle('eye-shield-on', read('eye_shield') !== 0);
}

function start(L) {
  const home = [13.745, 100.52];
  const map = L.map('map', { attributionControl:false, zoomAnimation:false, fadeAnimation:false,
    markerZoomAnimation:false, minZoom:3, maxZoom:19 }).setView(home,12);
  L.control.attribution({prefix:false}).addTo(map);
  // Only viewport tiles. Leave Referer and HTTP cache handling to the browser.
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    maxZoom:19, updateWhenIdle:true
  }).on('tileerror', () => { el('tile-error').hidden = false; })
    .on('tileload', () => { el('tile-error').hidden = true; }).addTo(map);

  const zones = L.layerGroup().addTo(map);
  const pins = L.layerGroup().addTo(map);
  let platform = 'Grab', data, selection, pending = false, request = 0;
  let expiry, generation = 0, error = '';
  const labels = {
    inside:'อยู่ในโซนตามข้อมูลที่มี', near_boundary:'ใกล้ขอบเขต ยังไม่แน่ชัด',
    outside:'อยู่นอกโซนตามข้อมูลที่มี', unavailable:'ยังตรวจสอบไม่ได้'
  };

  function render() {
    clearTimeout(expiry);
    zones.clearLayers();
    pins.clearLayers();
    const zone = activeZone(data, platform);
    gps.disabled = !zone || pending || !navigator.geolocation;
    if (!zone) return show('unavailable',labels.unavailable,'ข้อมูลโซนไม่พร้อมใช้งาน ลองเลือกแพลตฟอร์มอื่น');
    const remaining = Date.parse(zone.properties.expires_at) - Date.now();
    expiry = setTimeout(render, Math.max(0, Math.min(remaining, 2147483647)));
    L.geoJSON(zone,{interactive:false,style:{color:'#206246',weight:3,fillColor:'#489b75',fillOpacity:.28}}).addTo(zones);
    if (pending) return show('pending','กำลังหาตำแหน่ง…','แตะแผนที่เพื่อเลือกจุดเองได้');
    if (error) return show('unavailable',labels.unavailable,error);
    if (!selection) return show('ready','แตะแผนที่เพื่อปักหมุด', navigator.geolocation ?
      'หรือกดปุ่มด้านบนเพื่อใช้ GPS' : 'อุปกรณ์นี้ใช้ GPS ไม่ได้');
    const {point, accuracy} = selection;
    const state = checkZone(data,platform,point,accuracy);
    if (state === 'unavailable') return show(state,labels[state],'GPS คลาดเคลื่อนมาก ลองใหม่หรือแตะแผนที่');
    const pos = [point[1],point[0]];
    L.circle(pos,{radius:Math.max(50,accuracy),color:'#93400f',weight:1,fillOpacity:.15}).addTo(pins);
    L.circleMarker(pos,{radius:8,weight:3,color:'#fff',fillColor:'#b43f26',fillOpacity:1}).addTo(pins);
    show(state,labels[state],platform + ' • ' + (accuracy ? 'GPS ±' + Math.ceil(accuracy) + ' ม.' : 'หมุดที่เลือก') +
      ' • เผื่อระยะ ' + Math.ceil(Math.max(50,accuracy)) + ' ม.');
  }

  function choose(latlng,accuracy = 0) {
    request++;
    pending = false;
    error = '';
    selection = {point:[latlng.lng,latlng.lat], accuracy};
    render();
  }
  map.on('click', e => choose(e.latlng.wrap()));
  el('map').addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target === el('map')) choose(map.getCenter().wrap());
  });
  el('reset').onclick = () => {
    request++;
    pending = false;
    error = '';
    selection = null;
    map.setView(home,12,{animate:false});
    render();
  };
  for (const button of el('platforms').children) button.onclick = () => {
    platform = button.textContent;
    for (const other of el('platforms').children) other.setAttribute('aria-pressed',String(button === other));
    render();
  };
  gps.onclick = () => {
    const id = ++request;
    pending = true;
    selection = null;
    render();
    const fail = () => {
      if (id !== request) return;
      pending = false;
      error = 'หาตำแหน่งไม่ได้ ลองอีกครั้งหรือแตะแผนที่';
      render();
    };
    try {
      navigator.geolocation.getCurrentPosition(({coords}) => {
        if (id !== request) return;
        const {longitude:lng, latitude:lat, accuracy} = coords;
        if (!(accuracy > 0) || checkZone(data,platform,[lng,lat],accuracy) === 'unavailable') {
          pending = false;
          error = 'GPS ไม่แม่นยำ ลองใหม่หรือแตะแผนที่';
          return render();
        }
        choose({lng,lat},accuracy);
        map.setView([lat,lng],14,{animate:false});
      }, fail, {enableHighAccuracy:true,timeout:10000,maximumAge:0});
    } catch { fail(); }
  };

  async function refresh() {
    const id = ++generation;
    let next = null;
    try {
      const res = await fetch('/data/zones/sample-bkk.geojson',{
        cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(8000)
      });
      if (res.ok) next = await res.json();
    } catch { /* Fail closed on network errors and invalid JSON. */ }
    if (id !== generation) return;
    data = next;
    render();
  }
  refresh();
  setInterval(() => { if (!document.hidden) { preferences(); refresh(); } },30000);
  document.addEventListener('visibilitychange', () => {
    generation++;
    data = null;
    render();
    if (!document.hidden) refresh();
  });
  window.addEventListener('pageshow', e => { if (e.persisted) refresh(); });
}

preferences();
if (window.L && document.querySelector('link[integrity]').sheet && getComputedStyle(el('map')).getPropertyValue('--map-ready').trim() === '1') start(window.L);
else show('unavailable','ยังตรวจสอบไม่ได้','โหลดแผนที่ไม่ได้ ลองเปิดหน้านี้อีกครั้ง');
