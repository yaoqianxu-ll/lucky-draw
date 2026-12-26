/* ============================================================
   新春好运大转盘 · Lucky Draw (New Year Edition)
   ============================================================ */
(() => {
  'use strict';

  const FALLBACK_BLESSINGS = [
    '岁岁平安', '万事顺意', '年年有余', '步步高升', '诸事顺遂',
    '心想事成', '鸿运当头', '开年大吉', '恭喜发财'
  ];

  const DURATION = 5400;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const $ = (id) => document.getElementById(id);
  const wheelSvg = $('wheelSvg');
  const wheelRotor = $('wheelRotor');
  const spinBtn = $('spinBtn');
  const hint = $('hint');
  const gate = $('gate');
  const nameForm = $('nameForm');
  const nameInput = $('nameInput');
  const submitBtn = $('submitBtn');
  const gateNote = $('gateNote');
  const poolCount = $('poolCount');
  const poolBar = $('poolBar');
  const poolSub = $('poolSub');
  const treasure = $('treasure');
  const treasureName = $('treasureName');
  const treasureAmount = $('treasureAmount');
  const treasureBlessing = $('treasureBlessing');
  const treasureTime = $('treasureTime');
  const switchBtn = $('switchBtn');
  const resultModal = $('resultModal');
  const resultAmount = $('resultAmount');
  const resultBlessing = $('resultBlessing');
  const resultNote = $('resultNote');
  const resultLabel = $('resultLabel');
  const acceptBtn = $('acceptBtn');
  const modalMask = $('modalMask');
  const soundBtn = $('soundBtn');
  const musicBtn = $('musicBtn');
  const confettiCanvas = $('confettiCanvas');

  const CX = 320;
  const CY = 320;
  const R = 268;

  let blessings = FALLBACK_BLESSINGS.slice();
  let rotation = 0;
  let spinning = false;
  let lastSlice = -1;
  let audioCtx = null;
  let muted = localStorage.getItem('lucky-draw-muted') === '1';
  let currentResult = null;
  let poolEmpty = false;

  const SLICE = () => 360 / blessings.length;
  const mod360 = (d) => ((d % 360) + 360) % 360;
  const fmt = (n) => Number(n).toFixed(2);
  const polar = (r, deg) => {
    const rad = (deg * Math.PI) / 180;
    return [CX + r * Math.cos(rad), CY + r * Math.sin(rad)];
  };

  // ---------- 转盘绘制（只写祝福语，不出现金额） ----------
  function buildWheel() {
    const defs = `
      <defs>
        <linearGradient id="rimGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#FFF6D8"/>
          <stop offset=".28" stop-color="#F1C868"/>
          <stop offset=".55" stop-color="#B5791F"/>
          <stop offset=".78" stop-color="#F6D68C"/>
          <stop offset="1" stop-color="#C08A2E"/>
        </linearGradient>
        <radialGradient id="hubGrad" cx="38%" cy="32%" r="75%">
          <stop offset="0" stop-color="#8E1426"/>
          <stop offset=".65" stop-color="#5C0A18"/>
          <stop offset="1" stop-color="#3A0610"/>
        </radialGradient>
        <linearGradient id="redGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#E8455A"/>
          <stop offset=".55" stop-color="#C51F38"/>
          <stop offset="1" stop-color="#9A0C20"/>
        </linearGradient>
        <linearGradient id="creamGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#FFF8E7"/>
          <stop offset=".6" stop-color="#FAE9C5"/>
          <stop offset="1" stop-color="#EED3A0"/>
        </linearGradient>
        <linearGradient id="goldSlice" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#FFE9A8"/>
          <stop offset=".5" stop-color="#F2C55F"/>
          <stop offset="1" stop-color="#C68722"/>
        </linearGradient>
      </defs>
    `;

    const n = blessings.length;
    const slice = SLICE();

    let bulbs = '';
    for (let i = 0; i < 28; i++) {
      const [x, y] = polar(296, i * (360 / 28) - 90);
      bulbs += `<circle class="bulb" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="4.1"
        fill="${i % 2 ? '#FFECC0' : '#D99E3E'}"
        style="animation-delay:${(i * 0.09).toFixed(2)}s"/>`;
    }

    let sectors = '';
    let labels = '';
    blessings.forEach((text, i) => {
      const start = -90 + i * slice;
      const end = start + slice;
      const [x1, y1] = polar(R, start);
      const [x2, y2] = polar(R, end);
      const isLast = i === n - 1;
      const fill = isLast ? 'url(#goldSlice)' : (i % 2 === 0 ? 'url(#redGrad)' : 'url(#creamGrad)');

      sectors += `<path d="M${CX} ${CY} L${x1.toFixed(2)} ${y1.toFixed(2)} A${R} ${R} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z" fill="${fill}"/>`;
      sectors += `<path d="M${CX} ${CY} L${x1.toFixed(2)} ${y1.toFixed(2)}" stroke="rgba(246,212,139,.5)" stroke-width="1.4"/>`;

      const mid = start + slice / 2;
      const [tx, ty] = polar(196, mid);
      const textColor = isLast ? '#6E1A0A' : (i % 2 === 0 ? '#FFF6E0' : '#9E1226');
      const decoColor = isLast ? 'rgba(110,26,10,.55)' : (i % 2 === 0 ? 'rgba(255,246,224,.65)' : 'rgba(158,18,38,.5)');
      labels += `<g class="wheel-label" data-x="${tx.toFixed(2)}" data-y="${ty.toFixed(2)}">
        <text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" fill="${textColor}"
          font-family="'Songti SC','STSong','SimSun',serif" font-size="27" font-weight="900"
          letter-spacing="2" text-anchor="middle" dominant-baseline="middle">${text}</text>
        <text x="${tx.toFixed(2)}" y="${(ty - 34).toFixed(2)}" fill="${decoColor}"
          font-family="Georgia,serif" font-size="13" text-anchor="middle" dominant-baseline="middle">✦</text>
      </g>`;
    });

    wheelSvg.innerHTML = `
      ${defs}
      <circle cx="${CX}" cy="${CY}" r="304" fill="url(#rimGold)"/>
      <circle cx="${CX}" cy="${CY}" r="296" fill="none" stroke="rgba(122,71,13,.65)" stroke-width="1.5"/>
      ${bulbs}
      <circle cx="${CX}" cy="${CY}" r="284" fill="#4F0A16"/>
      <circle cx="${CX}" cy="${CY}" r="278" fill="none" stroke="rgba(255,235,180,.4)" stroke-width="1"/>
      ${sectors}
      <circle cx="${CX}" cy="${CY}" r="${R}" fill="none" stroke="url(#rimGold)" stroke-width="7"/>
      <circle cx="${CX}" cy="${CY}" r="${R - 6}" fill="none" stroke="rgba(90,20,8,.35)" stroke-width="1.2"/>
      ${labels}
      <circle cx="${CX}" cy="${CY}" r="104" fill="url(#hubGrad)" stroke="url(#rimGold)" stroke-width="5"/>
      <circle cx="${CX}" cy="${CY}" r="96" fill="none" stroke="rgba(246,212,139,.25)" stroke-width="1"/>
    `;
    updateLabelRotation(rotation);
  }

  // 让祝福语始终水平朝上（反向抵消转盘的旋转）
  function updateLabelRotation(deg) {
    const groups = wheelSvg.querySelectorAll('.wheel-label');
    for (const g of groups) {
      const x = g.dataset.x;
      const y = g.dataset.y;
      g.setAttribute('transform', `rotate(${(-deg).toFixed(2)} ${x} ${y})`);
    }
  }

  // ---------- API ----------
  async function api(path, options = {}) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json' },
      ...options
    });
    let data = null;
    try { data = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok || !data || data.ok === false) {
      const msg = (data && data.error) || '网络有点忙，稍后再试试';
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function refreshPool() {
    try {
      const data = await api('/api/pool');
      if (Array.isArray(data.blessings) && data.blessings.length) {
        const changed = data.blessings.join('|') !== blessings.join('|');
        blessings = data.blessings.slice(0, 9);
        if (changed) buildWheel();
      }
      poolEmpty = data.remaining <= 0;
      poolCount.textContent = `${data.remaining} / ${data.total} 份`;
      const pct = data.total > 0 ? Math.round((data.remaining / data.total) * 100) : 0;
      poolBar.style.width = `${pct}%`;
      if (poolEmpty) {
        poolSub.textContent = '红包已被抽完，明年再来～';
        submitBtn.disabled = true;
        submitBtn.textContent = '红包已抽完';
      } else {
        poolSub.textContent = `先到先得 · 已抽出 ${data.drawn} 份`;
        if (!submitBtn.dataset.busy) {
          submitBtn.disabled = false;
          submitBtn.textContent = '开始抽奖';
        }
      }
      return data;
    } catch (e) {
      poolCount.textContent = '--';
      poolSub.textContent = '奖池信息加载失败';
      return null;
    }
  }

  // ---------- 界面切换 ----------
  function showGate() {
    treasure.hidden = true;
    gate.hidden = false;
    document.body.classList.remove('drawn');
  }

  function showTreasure(result, masked) {
    currentResult = result;
    gate.hidden = true;
    treasure.hidden = false;
    treasureName.textContent = result.name;
    // masked=true 时金额不渲染出来，等转盘停下再揭晓
    treasureAmount.textContent = masked ? '••••' : fmt(result.amount);
    treasure.classList.toggle('masked', !!masked);
    treasureBlessing.textContent = masked ? '正在揭晓' : (result.blessing || '恭喜发财');
    treasureTime.textContent = result.created && !masked ? `抽奖时间 ${result.created}` : '';
    hint.textContent = masked
      ? '转盘正在转，金额马上揭晓…'
      : '好运已到账，记得截图找发红包的人领取';
    document.body.classList.add('drawn');
  }

  function revealTreasure() {
    if (!currentResult) return;
    treasure.classList.remove('masked');
    treasureAmount.textContent = fmt(currentResult.amount);
    treasureBlessing.textContent = currentResult.blessing || '恭喜发财';
    treasureTime.textContent = currentResult.created ? `抽奖时间 ${currentResult.created}` : '';
    treasure.animate(
      [{ transform: 'scale(.96)', opacity: .5 }, { transform: 'scale(1)', opacity: 1 }],
      { duration: 520, easing: 'cubic-bezier(.2,1.3,.4,1)' }
    );
  }

  function setNote(msg) { gateNote.textContent = msg || ''; }

  // ---------- 抽奖 ----------
  async function onFormSubmit(ev) {
    ev.preventDefault();
    if (spinning) return;
    const name = nameInput.value.trim();
    if (!name) {
      setNote('先写下你的名字吧');
      nameInput.focus();
      return;
    }
    if (poolEmpty) {
      setNote('红包已经被抽完啦，明年再来～');
      return;
    }
    setNote('');
    submitBtn.dataset.busy = '1';
    submitBtn.disabled = true;
    submitBtn.textContent = '正在抽取…';

    let result;
    try {
      result = await api('/api/draw', {
        method: 'POST',
        body: JSON.stringify({ name })
      });
    } catch (e) {
      delete submitBtn.dataset.busy;
      submitBtn.disabled = false;
      submitBtn.textContent = '开始抽奖';
      setNote(e.message || '抽奖失败，请再试一次');
      if (e.status === 410) { poolEmpty = true; refreshPool(); }
      return;
    }

    localStorage.setItem('lucky-draw-name', name);
    delete submitBtn.dataset.busy;
    refreshPool();

    if (result.repeat) {
      // 这个名字之前已经抽过，直接展示之前的结果
      showTreasure(result);
      openResultModal(result, true);
      return;
    }

    // 新抽中：立即锁住金额（不渲染），转盘停下后才揭晓
    currentResult = result;
    showTreasure(result, true);
    const idx = Math.max(0, blessings.indexOf(result.blessing));
    spinTo(idx, () => {
      revealTreasure();
      window.setTimeout(() => openResultModal(result, false), 420);
    });
  }

  function spinTo(idx, done) {
    if (spinning) return;
    spinning = true;
    ensureAudio();
    spinBtn.classList.add('spinning');
    spinBtn.setAttribute('aria-label', '正在抽奖');
    hint.textContent = '转盘正在转，好运马上揭晓…';
    hint.classList.add('glow');
    setNote('');

    const n = blessings.length;
    const slice = SLICE();
    const jitter = (Math.random() * 16 - 8);
    const targetMod = mod360(-(idx + 0.5) * slice + jitter);
    const currentMod = mod360(rotation);
    const delta = mod360(targetMod - currentMod);
    const turns = reduceMotion ? 1 : 6 + Math.floor(Math.random() * 2);
    const duration = reduceMotion ? 350 : DURATION;

    rotation += turns * 360 + delta;
    wheelRotor.style.transition = `transform ${duration}ms cubic-bezier(.12,.78,.12,1)`;
    wheelRotor.style.transform = `rotate(${rotation}deg)`;

    lastSlice = -99;
    startTickMonitor(duration);

    window.setTimeout(() => {
      spinning = false;
      spinBtn.classList.remove('spinning');
      spinBtn.setAttribute('aria-label', '开始抽奖');
      updateLabelRotation(rotation);
      hint.textContent = '好运已到账，记得截图找发红包的人领取';
      hint.classList.remove('glow');
      if (typeof done === 'function') done();
    }, duration + 90);
  }

  // ---------- 结果弹窗 ----------
  function openResultModal(result, repeat) {
    const typed = (nameInput.value || '').trim();
    const sameName = !typed || typed === result.name;
    if (!repeat) {
      resultLabel.textContent = `恭喜 ${result.name}`;
    } else if (sameName) {
      resultLabel.textContent = '这个名字已经抽过啦';
    } else {
      resultLabel.textContent = `${typed} 和 ${result.name} 是同一个名字`;
    }
    resultAmount.textContent = `¥${fmt(result.amount)}`;
    resultBlessing.textContent = result.blessing || '恭喜发财';
    resultNote.textContent = '截图发给发红包的人，就能领取啦';
    resultModal.hidden = false;
    document.body.classList.add('modal-open');
    if (!repeat) {
      playWinSound();
      burstConfetti();
    }
    window.setTimeout(() => acceptBtn.focus(), 80);
  }

  function closeModal() {
    resultModal.hidden = true;
    document.body.classList.remove('modal-open');
    if (currentResult) spinBtn.focus({ preventScroll: true });
  }

  // ---------- 中心按钮 ----------
  function onSpinBtn() {
    if (spinning) return;
    if (!treasure.hidden && currentResult) {
      openResultModal(currentResult, true);
      return;
    }
    setNote('先写下名字，再开始抽奖哦');
    nameInput.focus();
  }

  // ---------- 换人 ----------
  function switchPerson() {
    localStorage.removeItem('lucky-draw-name');
    currentResult = null;
    nameInput.value = '';
    setNote('');
    showGate();
    hint.textContent = '转盘上都是祝福，金额在抽中后揭晓';
    refreshPool();
    window.setTimeout(() => nameInput.focus(), 60);
  }

  // ---------- 音效 ----------
  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  }

  function tickSound() {
    if (muted || !audioCtx) return;
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1080 + Math.random() * 160, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.026, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.06);
  }

  function playWinSound() {
    if (muted) return;
    ensureAudio();
    if (!audioCtx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const t = audioCtx.currentTime + i * 0.11;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.08, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.6);
    });
  }

  function startTickMonitor(duration) {
    if (reduceMotion) return;
    const start = performance.now();
    const monitor = () => {
      const elapsed = performance.now() - start;
      if (elapsed > duration + 120) return;
      const transform = window.getComputedStyle(wheelRotor).transform;
      if (transform && transform !== 'none') {
        const values = transform.split('(')[1].split(')')[0].split(',');
        const a = parseFloat(values[0]);
        const b = parseFloat(values[1]);
        const angle = mod360(Math.atan2(b, a) * (180 / Math.PI));
        updateLabelRotation(angle);
        const sliceIdx = Math.floor(angle / SLICE());
        if (sliceIdx !== lastSlice) {
          lastSlice = sliceIdx;
          tickSound();
        }
      }
      window.requestAnimationFrame(monitor);
    };
    window.requestAnimationFrame(monitor);
  }


  // ---------- 背景音乐（Web Audio 合成 · 原创五声贺岁小调） ----------
  const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const NOTE_MIDI = { G4: 67, A4: 69, B4: 71, D5: 74, E5: 76, G5: 79, A5: 81, B5: 83, D6: 86, G2: 43, E2: 40, D2: 38 };
  const BG_ROOTS = ['G2', 'G2', 'E2', 'D2', 'G2', 'G2', 'E2', 'D2'];
  const MELODY = [
    'E5', 'G5', 'A5', 'G5', 'E5', 'D5', 'B4', 'D5',
    'E5', 'G5', 'A5', 'B5', 'A5', 'G5', 'E5', null,
    'D5', 'E5', 'G5', 'E5', 'D5', 'B4', 'A4', 'B4',
    'D5', 'E5', 'D5', 'B4', 'A4', 'G4', 'A4', null,
    'G5', 'A5', 'B5', 'A5', 'G5', 'E5', 'D5', 'E5',
    'G5', 'A5', 'B5', 'D6', 'B5', 'A5', 'G5', null,
    'E5', 'G5', 'E5', 'D5', 'B4', 'D5', 'B4', 'A4',
    'B4', 'D5', 'E5', 'G5', 'E5', 'D5', 'D5', null
  ];
  const BGM_BPM = 104;
  const BGM_STEP = 60 / BGM_BPM / 2;

  let musicOn = localStorage.getItem('lucky-draw-music') !== '0';
  let bgmTimer = null;
  let bgmNextTime = 0;
  let bgmStep = 0;
  let bgmBus = null;
  let bgmNoise = null;

  function makeNoise(len) {
    const buf = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * len), audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function buildBgmBus() {
    const master = audioCtx.createGain();
    const now = audioCtx.currentTime;
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(0.42, now + 0.7);

    const delay = audioCtx.createDelay(1);
    delay.delayTime.value = 0.29;
    const fb = audioCtx.createGain();
    fb.gain.value = 0.22;
    const wet = audioCtx.createGain();
    wet.gain.value = 0.16;
    delay.connect(fb);
    fb.connect(delay);
    delay.connect(wet);
    wet.connect(master);
    master.connect(audioCtx.destination);

    bgmNoise = makeNoise(1.4);
    return { master, delay };
  }

  function schedulePluck(t, freq, gainVal, dur) {
    const o1 = audioCtx.createOscillator();
    o1.type = 'triangle';
    o1.frequency.value = freq;
    const o2 = audioCtx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = freq * 2;
    const o2g = audioCtx.createGain();
    o2g.gain.value = 0.22;

    const lp = audioCtx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3000, t);
    lp.frequency.exponentialRampToValueAtTime(850, t + dur);

    const g = audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gainVal, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    o1.connect(lp);
    o2.connect(o2g);
    o2g.connect(lp);
    lp.connect(g);
    g.connect(bgmBus.master);
    g.connect(bgmBus.delay);

    o1.start(t); o2.start(t);
    o1.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }

  function scheduleBass(t, freq, gainVal, dur) {
    const o = audioCtx.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    const g = audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gainVal, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(bgmBus.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  function scheduleDrum(t, gainVal) {
    const o = audioCtx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(52, t + 0.14);
    const g = audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gainVal, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
    o.connect(g);
    g.connect(bgmBus.master);
    o.start(t);
    o.stop(t + 0.22);
  }

  function scheduleWoodblock(t, gainVal) {
    const o = audioCtx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(860, t);
    o.frequency.exponentialRampToValueAtTime(640, t + 0.04);
    const g = audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gainVal, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    o.connect(g);
    g.connect(bgmBus.master);
    o.start(t);
    o.stop(t + 0.09);
  }

  function scheduleShaker(t, gainVal) {
    if (!bgmNoise) return;
    const src = audioCtx.createBufferSource();
    src.buffer = bgmNoise;
    const hp = audioCtx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5600;
    const g = audioCtx.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    src.connect(hp);
    hp.connect(g);
    g.connect(bgmBus.master);
    src.start(t);
    src.stop(t + 0.06);
  }

  function scheduleGong(t) {
    if (!bgmNoise) return;
    const src = audioCtx.createBufferSource();
    src.buffer = bgmNoise;
    const bp = audioCtx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 620;
    bp.Q.value = 0.7;
    const g = audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.035, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    src.connect(bp);
    bp.connect(g);
    g.connect(bgmBus.master);
    src.start(t);
    src.stop(t + 1);
  }

  function playBgmStep(step, t) {
    const note = MELODY[step];
    if (note) schedulePluck(t, midiToFreq(NOTE_MIDI[note]), 0.115, 0.46);

    const bar = Math.floor(step / 8);
    const pos = step % 8;

    if (pos === 0 || pos === 4) {
      scheduleBass(t, midiToFreq(NOTE_MIDI[BG_ROOTS[bar]]), pos === 0 ? 0.16 : 0.1, 0.5);
      scheduleDrum(t, pos === 0 ? 0.19 : 0.11);
    }
    if (pos === 2 || pos === 6) scheduleWoodblock(t, 0.04);
    if (pos % 2 === 1) scheduleShaker(t, 0.014);
    if (step === 0) scheduleGong(t);
  }

  function bgmTick() {
    if (!bgmBus || !audioCtx) return;
    while (bgmNextTime < audioCtx.currentTime + 0.3) {
      playBgmStep(bgmStep, bgmNextTime);
      bgmStep = (bgmStep + 1) % MELODY.length;
      bgmNextTime += BGM_STEP;
    }
  }

  function startBgm() {
    if (!musicOn || bgmTimer) return;
    ensureAudio();
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') audioCtx.resume();
    bgmBus = buildBgmBus();
    bgmStep = 0;
    bgmNextTime = audioCtx.currentTime + 0.12;
    bgmTick();
    bgmTimer = window.setInterval(bgmTick, 70);
  }

  function stopBgm() {
    if (bgmTimer) {
      window.clearInterval(bgmTimer);
      bgmTimer = null;
    }
    if (bgmBus && audioCtx) {
      const bus = bgmBus;
      bgmBus = null;
      const now = audioCtx.currentTime;
      try {
        bus.master.gain.cancelScheduledValues(now);
        bus.master.gain.setValueAtTime(Math.max(bus.master.gain.value, 0.0001), now);
        bus.master.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
      } catch (e) { /* ignore */ }
      window.setTimeout(() => {
        try { bus.master.disconnect(); bus.delay.disconnect(); } catch (e) { /* ignore */ }
      }, 420);
    }
  }

  let audioUnlocked = false;
  function unlockAudio() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    ensureAudio();
    if (musicOn) startBgm();
  }

  function syncMusicBtn() {
    document.body.classList.toggle('music-off', !musicOn);
    musicBtn.setAttribute('aria-label', musicOn ? '关闭背景音乐' : '开启背景音乐');
    musicBtn.title = musicOn ? '背景音乐：开' : '背景音乐：关';
  }

  // ---------- 彩纸 ----------
  const ctx = confettiCanvas.getContext('2d');
  let confettiParticles = [];
  let confettiRaf = null;

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    confettiCanvas.width = Math.floor(window.innerWidth * dpr);
    confettiCanvas.height = Math.floor(window.innerHeight * dpr);
    confettiCanvas.style.width = `${window.innerWidth}px`;
    confettiCanvas.style.height = `${window.innerHeight}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function burstConfetti() {
    resizeCanvas();
    const colors = ['#FFD98A', '#F0C463', '#C91F2B', '#FFF3D6', '#FF9F7A', '#FFE9B8', '#A87320'];
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight * 0.42;
    for (let i = 0; i < 190; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 2.5 + Math.random() * 10;
      confettiParticles.push({
        x: cx + (Math.random() - 0.5) * 40,
        y: cy + (Math.random() - 0.5) * 20,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 4.8,
        w: 5 + Math.random() * 7,
        h: 8 + Math.random() * 10,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.32,
        color: colors[i % colors.length],
        life: 0,
        ttl: 130 + Math.random() * 90,
        shape: Math.random() < 0.18 ? 'coin' : 'rect'
      });
    }
    if (!confettiRaf) confettiLoop();
  }

  function confettiLoop() {
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    for (const p of confettiParticles) {
      p.life += 1;
      p.vy += 0.14;
      p.vx *= 0.992;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      const alpha = Math.max(0, 1 - p.life / p.ttl);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 'coin') {
        ctx.beginPath();
        ctx.arc(0, 0, p.w * 0.72, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(122,71,13,.5)';
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      ctx.restore();
    }
    confettiParticles = confettiParticles.filter(p => p.life < p.ttl && p.y < window.innerHeight + 80);
    if (confettiParticles.length) {
      confettiRaf = window.requestAnimationFrame(confettiLoop);
    } else {
      confettiRaf = null;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    }
  }

  // ---------- 背景飘落金屑 ----------
  function buildFalling() {
    const box = $('falling');
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 30; i++) {
      const el = document.createElement('span');
      el.className = 'gold-bit';
      const size = 3 + Math.random() * 5;
      el.style.width = `${size}px`;
      el.style.height = `${size}px`;
      el.style.left = `${Math.random() * 100}%`;
      el.style.setProperty('--dur', `${9 + Math.random() * 10}s`);
      el.style.setProperty('--delay', `${-Math.random() * 16}s`);
      el.style.setProperty('--drift', `${(Math.random() - 0.5) * 140}px`);
      el.style.setProperty('--op', `${0.25 + Math.random() * 0.4}`);
      frag.appendChild(el);
    }
    box.appendChild(frag);
  }

  // ---------- 初始化 ----------
  function syncSoundBtn() {
    document.body.classList.toggle('muted', muted);
    soundBtn.setAttribute('aria-label', muted ? '开启音效' : '关闭音效');
    soundBtn.title = muted ? '开启音效' : '关闭音效';
  }

  async function restoreSaved() {
    const saved = localStorage.getItem('lucky-draw-name');
    if (!saved) return false;
    try {
      const data = await api(`/api/result?name=${encodeURIComponent(saved)}`);
      if (data && data.ok) {
        showTreasure(data);
        return true;
      }
    } catch (e) { /* 没有记录则停留在输入名字 */ }
    localStorage.removeItem('lucky-draw-name');
    return false;
  }

  async function init() {
    buildWheel();
    buildFalling();
    syncSoundBtn();
    syncMusicBtn();
    showGate();

    nameForm.addEventListener('submit', onFormSubmit);
    spinBtn.addEventListener('click', onSpinBtn);
    acceptBtn.addEventListener('click', closeModal);
    modalMask.addEventListener('click', closeModal);
    switchBtn.addEventListener('click', switchPerson);

    soundBtn.addEventListener('click', () => {
      muted = !muted;
      localStorage.setItem('lucky-draw-muted', muted ? '1' : '0');
      syncSoundBtn();
      if (!muted) { ensureAudio(); tickSound(); }
    });

    musicBtn.addEventListener('click', () => {
      musicOn = !musicOn;
      localStorage.setItem('lucky-draw-music', musicOn ? '1' : '0');
      syncMusicBtn();
      if (musicOn) { audioUnlocked = true; ensureAudio(); startBgm(); }
      else stopBgm();
    });

    window.addEventListener('pointerdown', unlockAudio, { once: true, capture: true });
    window.addEventListener('keydown', unlockAudio, { once: true, capture: true });

    nameInput.addEventListener('input', () => setNote(''));

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !resultModal.hidden) closeModal();
    });

    window.addEventListener('resize', () => {
      if (!resultModal.hidden) resizeCanvas();
    });

    const pool = await refreshPool();
    if (pool && Array.isArray(pool.blessings) && pool.blessings.length) {
      const changed = pool.blessings.join('|') !== blessings.join('|');
      if (changed) { blessings = pool.blessings.slice(0, 9); buildWheel(); }
    }
    const restored = await restoreSaved();
    if (!restored) window.setTimeout(() => nameInput.focus({ preventScroll: true }), 300);
  }

  init();
})();
