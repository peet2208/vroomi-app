// Seasonal, integrity-pinned entry. A preview never reads or consumes the device flag.
(() => {
  const key = document.currentScript.dataset.seen;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => reduced.matches || document.body.matches('.dark-mode.eye-shield-on');
  const wishes = [
    ['งานเด้งรัวๆ ลูกค้าน่ารัก', 'ทิปหนักทุกเที่ยว'],
    ['ทางโล่ง ไฟเขียวตลอด', 'ปิดยอดไว กลับบ้านเร็ว'],
    ['ค่าน้ำมันลด กำไรพุ่ง', 'เงินเก็บทะลุเป้าทุกเดือน'],
    ['ออกไปรับงานด้วยรอยยิ้ม', 'กลับถึงบ้านปลอดภัยทุกวัน'],
    ['ได้งานใกล้ ได้เที่ยวไกล', 'ขากลับมีผู้โดยสารเสมอ'],
    ['ขับรถสบาย มีเวลาพัก', 'มีเงินเก็บให้คนที่รัก']
  ];
  const greeting = ['ขอบคุณที่ให้ Vroomi ร่วมทาง', 'ขอให้ทุกเที่ยวปลอดภัย', 'ทุกวันมีกำไร และมีเวลาให้ตัวเอง'];
  const seal = `
    <svg class="ny-seal" viewBox="0 0 120 120" aria-hidden="true">
      <defs>
        <linearGradient id="ny-brass" x2=".8" y2="1">
          <stop stop-color="#98561c"/><stop offset=".19" stop-color="#fff3b0"/>
          <stop offset=".42" stop-color="#d39940"/><stop offset=".67" stop-color="#fff1ad"/>
          <stop offset="1" stop-color="#a56324"/>
        </linearGradient>
        <radialGradient id="ny-jade" cx=".35" cy=".22" r=".78">
          <stop stop-color="#317354"/><stop offset="1" stop-color="#063529"/>
        </radialGradient>
        <g id="ny-sprig" fill="url(#ny-brass)">
          <path d="M57 96Q21 85 25 52" stroke="#ecd088" fill="none" stroke-width="1.3"/>
          <path d="M26 64Q19 56 25 46Q30 54 26 64M29 73Q20 70 19 59Q27 64 29 73
            M34 82Q24 81 21 72Q30 74 34 82M43 89Q33 92 26 83Q36 83 43 89M55 95Q45 100 37 94Q45 90 55 95
            M29 73Q27 65 33 59Q35 67 29 73M35 82Q30 74 36 68Q39 75 35 82M43 89Q37 83 41 77Q46 82 43 89
            M54 95Q47 93 47 84Q54 88 54 95"/>
        </g>
      </defs>
      <circle cx="60" cy="60" r="58" fill="url(#ny-brass)"/>
      <circle cx="60" cy="60" r="54" fill="none" stroke="#82501b" stroke-dasharray="1 2" stroke-width="3"/>
      <circle cx="60" cy="60" r="50" fill="url(#ny-jade)" stroke="#865319" stroke-width="2"/>
      <circle cx="60" cy="60" r="46" stroke="url(#ny-brass)" fill="none"/>
      <use href="#ny-sprig"/><use href="#ny-sprig" transform="translate(120 0) scale(-1 1)"/>
      <g fill="none" stroke="url(#ny-brass)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M33 42Q39 41 46 34Q51 30 63 31Q71 31 78 39L87 42M44 39L74 39M60 32V39"/>
      </g>
      <path fill="url(#ny-brass)" d="M36 48H59V50Q52 50 54 55L63 76L72 55Q74 50 67 50V48H84V50Q78 50 75 56L62 87H59L45 56Q43 50 36 50Z"/>
      <path fill="#f9d98c" d="M60 18L62 22L66 23L62 24L60 28L58 24L54 23L58 22Z"/>
    </svg>`;

  const sparkle = '<svg class="ny-sparkle" viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M8 0.5L9.8 6.2L15.5 8L9.8 9.8L8 15.5L6.2 9.8L0.5 8L6.2 6.2Z"/></svg>';

  function show() {
    if (key) {
      try {
        if (localStorage.getItem(key) || Date.now() >= Date.parse('2027-01-04T00:00:00+07:00')) return;
      } catch { return; }
    }
    const dialog = document.createElement('dialog');
    dialog.id = 'ny2570';
    dialog.setAttribute('aria-label', 'สวัสดีปีใหม่ 2570 จาก Vroomi');
    dialog.innerHTML = `
      <button type="button" class="ny-x" aria-label="ปิดการ์ด" autofocus>×</button>
      <div class="ny-scroll">
        <section class="ny-cover">
          <div class="ny-brand">${sparkle}　 VROOMI　 ${sparkle}</div>
          <div class="ny-date">1 มกราคม 2570 · 08:00 น.</div>
          <button type="button" class="ny-open">
            <span class="ny-envelope" aria-hidden="true">
              <span class="ny-fold"></span><span class="ny-flap"></span>
              <span class="ny-ribbon"></span>${seal}
            </span>
            <span class="ny-to">ถึง พี่ๆ คนขับทุกคน</span>
            <span class="ny-cta">แตะเพื่อเปิด <span aria-hidden="true">${sparkle}</span></span>
          </button>
        </section>
        <section class="ny-letter" hidden>
          <div class="ny-paper">
            <div class="ny-kicker">HAPPY NEW YEAR 2570 ·</div>
            <h2 tabindex="-1">สวัสดีปีใหม่ 2570</h2>
            <div class="ny-greeting">${greeting.map(line => '<span>' + line + '</span>').join('')}</div>
            <button type="button" class="ny-ticket" aria-label="พลิกป้ายนำโชค 2570">
              <span class="ny-front"><b>${sparkle}　ป้ายนำโชค 2570　${sparkle}</b><small>แตะเพื่อพลิกป้าย</small></span>
              <span class="ny-back"></span>
            </button>
            <button type="button" class="ny-again" hidden>สุ่มคำอวยพรใหม่</button>
            <img loading="lazy" width="1536" height="1152" alt="พีทโบกมือทักทายพร้อมรถและสกู๊ตเตอร์">
            <strong class="ny-sign">Dev.พีท · Vroomi</strong>
          </div>
          <div class="ny-actions">
            <button type="button" class="ny-save">เก็บเป็นรูป</button>
            <button type="button" class="ny-replay">เปิดอีกครั้ง</button>
          </div>
          <div class="ny-message" role="status"></div>
          <button type="button" class="ny-close">ปิดการ์ดกลับไปใช้งานแอป</button>
        </section>
      </div>
      <canvas width="0" aria-hidden="true"></canvas>`;
    const q = selector => dialog.querySelector(selector);
    const cover = q('.ny-cover'), letter = q('.ny-letter'), scroll = q('.ny-scroll');
    const picture = q('img'), ticket = q('.ny-ticket'), again = q('.ny-again');
    const save = q('.ny-save'), status = q('.ny-message'), fx = q('canvas');
    let index = -1, opening, frame, audio;
    function stopEffects() {
      clearTimeout(opening);
      cancelAnimationFrame(frame);
      fx.width = 0;
      if (audio && audio.state !== 'closed') audio.close().catch(() => {});
      audio = null;
    }
    function ring() {
      try {
        const ac = audio = new AudioContext();
        const start = ac.currentTime;
        [784, 988, 1175].forEach((hz, i) => {
          const osc = ac.createOscillator(), gain = ac.createGain(), at = start + i * .12;
          osc.frequency.value = hz;
          gain.gain.setValueAtTime(0, at);
          gain.gain.linearRampToValueAtTime(.032, at + .016);
          gain.gain.exponentialRampToValueAtTime(.0001, at + .85);
          osc.connect(gain).connect(ac.destination);
          if (i === 2) osc.addEventListener('ended', () => {
            if (audio === ac) { ac.close().catch(() => {}); audio = null; }
          });
          osc.start(at);
          osc.stop(at + .86);
        });
      } catch { /* The greeting remains usable without audio output. */ }
    }
    function confetti() {
      if (still()) return;
      const ctx = fx.getContext('2d');
      if (!ctx) return;
      const w = fx.width = dialog.clientWidth, h = fx.height = dialog.clientHeight;
      const bits = Array.from({length: 48}, (_, i) => ({
        x: Math.random() * w, y: -Math.random() * h * .4,
        speed: .55 + Math.random() * .48, angle: Math.random() * 6,
        color: ['#E0B458','#FFE8A4','#2BA675','#146448'][i % 4]
      }));
      const start = performance.now();
      function draw(now) {
        const t = (now - start) / 1800;
        ctx.clearRect(0, 0, w, h);
        if (t >= 1 || still()) return;
        ctx.globalAlpha = Math.min(.9, (1 - t) * 4);
        for (const bit of bits) {
          ctx.save();
          ctx.translate(bit.x + 23 * Math.sin(bit.angle + t * 6), bit.y + h * (bit.speed * t + .6 * t * t));
          ctx.rotate(bit.angle + t * 8);
          ctx.fillStyle = bit.color;
          ctx.fillRect(-2, -5, 4 * Math.cos(bit.angle + t * 10), 10);
          ctx.restore();
        }
        frame = requestAnimationFrame(draw);
      }
      frame = requestAnimationFrame(draw);
    }
    function reveal() {
      cover.hidden = true;
      letter.hidden = false;
      scroll.scrollTop = 0;
      q('h2').focus({preventScroll: true});
      confetti();
    }
    function wish() {
      const n = wishes.length;
      index = index < 0 ? Math.floor(Math.random() * n) : (index + 1 + Math.floor(Math.random() * (n - 1))) % n;
      const lines = wishes[index];
      q('.ny-back').textContent = lines.join('\n');
      ticket.setAttribute('aria-label', lines.join(' ') + ' · สุ่มคำอวยพรใหม่');
      ticket.classList.add('ny-flipped');
      again.hidden = false;
      status.textContent = '';
      if (!still()) q('.ny-back').animate([{opacity:.45},{opacity:1}], {duration:350});
    }
    q('.ny-open').addEventListener('click', () => {
      if (cover.classList.contains('ny-opening')) return;
      cover.classList.add('ny-opening');
      if (!picture.hasAttribute('src')) picture.src = '/assets/ny2570-peet.webp';
      ring();
      if (still()) reveal();
      else opening = setTimeout(reveal, 520);
    });
    ticket.addEventListener('click', wish);
    again.addEventListener('click', wish);
    q('.ny-replay').addEventListener('click', () => {
      stopEffects();
      letter.hidden = true;
      cover.hidden = false;
      cover.classList.remove('ny-opening');
      ticket.classList.remove('ny-flipped');
      ticket.setAttribute('aria-label', 'พลิกป้ายนำโชค 2570');
      again.hidden = true;
      index = -1;
      status.textContent = '';
      scroll.scrollTop = 0;
      q('.ny-open').focus({preventScroll:true});
    });
    save.addEventListener('click', async () => {
      if (index < 0) wish();
      const chosen = wishes[index];
      save.disabled = true;
      status.textContent = 'กำลังเตรียมรูป…';
      try {
        await Promise.all([picture.decode(), document.fonts.ready]);
        const blob = await poster(picture, chosen);
        if (!dialog.open || letter.hidden) return;
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'Vroomi-2570.png';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        status.textContent = '';
      } catch {
        status.textContent = 'เก็บรูปไม่ได้ ลองเปิดการ์ดอีกครั้ง';
      } finally { save.disabled = false; }
    });
    for (const btn of dialog.querySelectorAll('.ny-x,.ny-close')) {
      btn.addEventListener('click', () => dialog.close());
    }
    dialog.addEventListener('close', () => {
      stopEffects();
      dialog.remove();
    }, { once:true });
    document.body.append(dialog);
    dialog.showModal();
    if (key) {
      try { localStorage.setItem(key, '1'); } catch { dialog.close(); }
    }
  }

  function poster(picture, wish) {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext('2d'), green = '#123F30', cream = '#F8F6F0', gold = '#EAC781';
    function box(x, y, w, h, r, color) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fill();
    }
    function line(text, y, size, color, weight = 700) {
      ctx.font = weight + ' ' + size + 'px "IBM Plex Sans Thai", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = color;
      ctx.fillText(text, 540, y, 900);
    }
    const satin = ctx.createLinearGradient(0, 0, 1080, 1350);
    satin.addColorStop(0, '#0A3027');
    satin.addColorStop(.55, '#236348');
    satin.addColorStop(1, '#0D3329');
    box(0, 0, 1080, 1350, 0, satin);
    box(32, 32, 1016, 1286, 48, gold);
    box(36, 36, 1008, 1278, 44, cream);
    line('H A P P Y   N E W   Y E A R   2 5 7 0', 125, 30, '#80612A');
    line('สวัสดีปีใหม่ 2570', 232, 90, green);
    greeting.forEach((text, i) => line(text, 316 + i * 56, 43, green, 400));
    box(101, 487, 878, 238, 35, gold);
    box(105, 491, 870, 230, 31, satin);
    line('ป้ายนำโชค 2570', 551, 36, gold);
    wish.forEach((text, i) => line(text, 621 + i * 61, 49, cream));
    // Blend the narrow studio backdrop margins into the paper without cropping the artwork.
    ctx.drawImage(picture, 217, 733, 646, 485);
    for (const [dx, dy] of [[646, 0], [0, 485]]) {
      const edge = ctx.createLinearGradient(217, 733, 217 + dx, 733 + dy);
      edge.addColorStop(0, cream);
      edge.addColorStop(.065, cream + '00');
      edge.addColorStop(.935, cream + '00');
      edge.addColorStop(1, cream);
      ctx.fillStyle = edge;
      ctx.fillRect(217, 733, 646, 485);
    }
    line('Dev.พีท · Vroomi', 1262, 43, green);
    return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(), 'image/png'));
  }

  // Serialize simultaneous launches so only the first tab claims the greeting.
  if (key && navigator.locks) navigator.locks.request(key, show).catch(() => {});
  else show();
})();
