import { runSimulation, formatTime, formatPacePerKm, compareScenarios, generateWhatIfPreset, STRATEGY_META, renderPaceChart, renderScenarioChart, getSavedSimulations, saveSimulation, deleteSimulation, clearAllSimulations } from './engines.js';

const els = {
  raceName: document.getElementById('race-name'),
  distanceSelect: document.getElementById('distance-select'),
  customDistanceGroup: document.getElementById('custom-distance-group'),
  customDistance: document.getElementById('custom-distance'),
  paceModeSelect: document.getElementById('pace-mode-select'),
  timeInputLabel: document.getElementById('time-input-label'),
  targetMin: document.getElementById('target-min'),
  targetSec: document.getElementById('target-sec'),
  targetCs: document.getElementById('target-cs'),
  targetPacePreview: document.getElementById('target-pace-preview'),

  surfaceSelect: document.getElementById('surface-select'),
  splitGranularity: document.getElementById('split-granularity'),
  elevGain: document.getElementById('elev-gain'),
  elevLoss: document.getElementById('elev-loss'),
  courseLapsInfo: document.getElementById('course-laps-info'),
  courseImpactInfo: document.getElementById('course-impact-info'),
  courseSurfaceHint: document.getElementById('course-surface-hint'),

  strategySelect: document.getElementById('strategy-select'),
  intensityGroup: document.getElementById('intensity-group'),
  strategyIntensity: document.getElementById('strategy-intensity'),
  rangeFill: document.getElementById('range-fill'),
  intensityVal: document.getElementById('intensity-val'),
  strategyDesc: document.getElementById('strategy-desc'),
  btnSaveSim: document.getElementById('btn-save-sim'),

  trackCanvas: document.getElementById('realisticTrackCanvas'),
  trackSimSubtitle: document.getElementById('track-sim-subtitle'),
  btnPlaySim: document.getElementById('btn-play-sim'),
  btnResetSim: document.getElementById('btn-reset-sim'),
  simSpeedSelect: document.getElementById('sim-speed-select'),
  telemMainPos: document.getElementById('telem-main-pos'),
  telemMainPace: document.getElementById('telem-main-pace'),
  telemRefPos: document.getElementById('telem-ref-pos'),
  telemGapBadge: document.getElementById('telem-gap-badge'),
  telemClock: document.getElementById('telem-clock'),

  kpiTotalTime: document.getElementById('kpi-total-time'),
  kpiAvgPace: document.getElementById('kpi-avg-pace'),
  kpiAvgSpeed: document.getElementById('kpi-avg-speed'),
  kpiHalfSplits: document.getElementById('kpi-half-splits'),
  chartStrategyPill: document.getElementById('chart-strategy-pill'),
  tableSummary: document.getElementById('table-summary'),
  splitsTableBody: document.querySelector('#splits-table tbody'),

  scenRaceRef: document.getElementById('scen-race-ref'),
  scenAStrategy: document.getElementById('scen-a-strategy'),
  scenAIntensity: document.getElementById('scen-a-intensity'),
  scenAIntVal: document.getElementById('scen-a-int-val'),
  scenBStrategy: document.getElementById('scen-b-strategy'),
  scenBIntensity: document.getElementById('scen-b-intensity'),
  scenBIntVal: document.getElementById('scen-b-int-val'),
  whatifPresets: document.getElementById('whatif-presets'),
  scenCLockTarget: document.getElementById('scen-c-lock-target'),
  customSplitsEditor: document.getElementById('custom-splits-editor'),
  scenarioSummaryCards: document.getElementById('scenario-summary-cards'),
  scenarioCompareTableBody: document.querySelector('#scenario-compare-table tbody'),

  navIndicator: document.getElementById('nav-indicator'),
  navBtns: document.querySelectorAll('.nav-btn'),
  savedCount: document.getElementById('saved-count'),
  tabBuilder: document.getElementById('tab-builder'),
  tabScenario: document.getElementById('tab-scenario'),
  tabSaved: document.getElementById('tab-saved'),
  savedList: document.getElementById('saved-list'),
  btnClearAll: document.getElementById('btn-clear-all'),
  toastContainer: document.getElementById('toast-container'),
  scrollProgressBar: document.getElementById('scroll-progress-bar'),
  tiltCards: document.querySelectorAll('.tilt-card')
};

const animatedState = {
  totalTimeSec: null,
  avgPaceSecPerKm: null,
  avgSpeedKmh: null
};

const kpiRafMap = new WeakMap();
let customDeltas = [];
let activePreset = 'fast_start';
let saveBtnTimeout = null;
let currentTab = 'builder';

const trackAnim = {
  activeResult: null,
  refResult: null,
  playing: true,
  simTimeSec: 0,
  lastFrameMs: null,
  rafId: null,
  trailMain: []
};

function getDistanceAtTime(simResult, tSec) {
  const totalDist = simResult.config.distanceMeters;
  const totalTime = simResult.summary.totalTimeSec;
  if (tSec <= 0) return { dist: 0, paceSecPerKm: (totalTime / totalDist) * 1000, done: false };
  if (tSec >= totalTime) {
    const lastSeg = simResult.atomicSegments[simResult.atomicSegments.length - 1];
    const pace = lastSeg ? (lastSeg.segmentTime / lastSeg.segmentDistance) * 1000 : (totalTime / totalDist) * 1000;
    return { dist: totalDist, paceSecPerKm: pace, done: true };
  }

  for (const seg of simResult.atomicSegments) {
    const startT = seg.cumulativeTime - seg.segmentTime;
    if (tSec >= startT && tSec <= seg.cumulativeTime) {
      const ratio = seg.segmentTime > 0 ? (tSec - startT) / seg.segmentTime : 1;
      const dist = (seg.cumulativeDistance - seg.segmentDistance) + seg.segmentDistance * ratio;
      const paceSecPerKm = (seg.segmentTime / seg.segmentDistance) * 1000;
      return { dist, paceSecPerKm, done: false };
    }
  }

  return { dist: totalDist, paceSecPerKm: (totalTime / totalDist) * 1000, done: true };
}

function sampleStadiumPoint(progress01, laneIndex = 0, surface = 'track') {
  const w = 960;
  const h = 390;
  const cx = w / 2;
  const cy = h / 2 + 8;

  const laneOffset = laneIndex * 15;
  const r = 104 - laneOffset;
  const straightLen = 370;

  const straight = straightLen;
  const curve = Math.PI * r;
  const perim = 2 * straight + 2 * curve;

  let d = (((progress01 % 1) + 1) % 1) * perim;
  const elevWave = surface === 'track' ? 0 : Math.sin(progress01 * Math.PI * 4) * 3.5;

  let x = cx;
  let y = cy + r;
  let angle = 0;

  if (d <= straight / 2) {
    const t = d / (straight / 2);
    x = cx + t * (straight / 2);
    y = cy + r + elevWave;
    angle = 0;
  } else if (d <= straight / 2 + curve) {
    const arcD = d - straight / 2;
    const theta = (arcD / r) - Math.PI / 2;
    const centerX = cx + straight / 2;
    x = centerX + Math.cos(theta) * r;
    y = cy + Math.sin(theta) * r + elevWave;
    angle = theta + Math.PI / 2;
  } else if (d <= straight / 2 + curve + straight) {
    const linD = d - (straight / 2 + curve);
    const t = linD / straight;
    x = (cx + straight / 2) - t * straight;
    y = cy - r + elevWave;
    angle = Math.PI;
  } else if (d <= straight / 2 + 2 * curve + straight) {
    const arcD = d - (straight / 2 + curve + straight);
    const theta = Math.PI / 2 + (arcD / r);
    const centerX = cx - straight / 2;
    x = centerX + Math.cos(theta) * r;
    y = cy + Math.sin(theta) * r + elevWave;
    angle = theta + Math.PI / 2;
  } else {
    const linD = d - (straight / 2 + 2 * curve + straight);
    const t = linD / (straight / 2);
    x = (cx - straight / 2) + t * (straight / 2);
    y = cy + r + elevWave;
    angle = 0;
  }

  return { x, y, angle };
}

function drawStadiumPath(ctx, cx, cy, straightLen, r) {
  const halfS = straightLen / 2;
  ctx.beginPath();
  ctx.moveTo(cx - halfS, cy + r);
  ctx.lineTo(cx + halfS, cy + r);
  ctx.arc(cx + halfS, cy, r, Math.PI / 2, -Math.PI / 2, true);
  ctx.lineTo(cx - halfS, cy - r);
  ctx.arc(cx - halfS, cy, r, -Math.PI / 2, Math.PI / 2, true);
  ctx.closePath();
}

function drawRunnerPippottino(ctx, x, y, angle, phase, options) {
  const {
    jerseyColor = '#38bdf8',
    accentColor = '#e0f2fe',
    skinColor = '#fed7aa',
    shortsColor = '#0f172a',
    label = '',
    strideBoost = 1
  } = options;

  ctx.save();
  ctx.translate(x, y);

  ctx.save();
  ctx.translate(0, 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 12, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const cosA = Math.cos(angle);
  const facingLeft = cosA < -0.15;
  const tilt = Math.sin(angle) * 0.14;

  ctx.rotate(tilt);
  if (facingLeft) {
    ctx.scale(-1, 1);
  }

  const bob = Math.abs(Math.sin(phase)) * 3.4 * strideBoost;
  const legSwing = Math.sin(phase) * 0.82 * strideBoost;
  const legSwingBack = Math.sin(phase + Math.PI) * 0.82 * strideBoost;
  const armSwing = Math.sin(phase + Math.PI) * 0.72 * strideBoost;
  const armSwingBack = Math.sin(phase) * 0.72 * strideBoost;
  const forwardLean = 0.22;

  ctx.translate(0, -bob);

  ctx.save();
  ctx.translate(-1, -18);
  ctx.rotate(armSwingBack);
  ctx.strokeStyle = skinColor;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 8);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(-1, -11);
  ctx.rotate(legSwingBack);
  ctx.strokeStyle = skinColor;
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 10);
  ctx.stroke();
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.ellipse(2, 11, 4.5, 2.2, 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(1, -11);
  ctx.rotate(legSwing);
  ctx.strokeStyle = skinColor;
  ctx.lineWidth = 4.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 10);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(2.5, 11, 4.8, 2.3, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(0, -14);
  ctx.rotate(forwardLean);

  ctx.fillStyle = shortsColor;
  ctx.beginPath();
  ctx.roundRect(-5, -2, 10, 6, 2);
  ctx.fill();

  ctx.fillStyle = jerseyColor;
  ctx.beginPath();
  ctx.roundRect(-5.5, -10, 11, 9, 3);
  ctx.fill();

  ctx.fillStyle = accentColor;
  ctx.fillRect(-3, -9, 2, 7);

  ctx.fillStyle = skinColor;
  ctx.beginPath();
  ctx.arc(1, -15, 5.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = jerseyColor;
  ctx.beginPath();
  ctx.arc(0.5, -16.5, 5.3, Math.PI * 0.95, Math.PI * 2.05);
  ctx.fill();

  ctx.restore();

  ctx.save();
  ctx.translate(2, -18);
  ctx.rotate(armSwing);
  ctx.strokeStyle = skinColor;
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 8);
  ctx.stroke();
  ctx.restore();

  ctx.restore();

  if (label) {
    ctx.save();
    ctx.font = '700 10px -apple-system, BlinkMacSystemFont, sans-serif';
    const textW = ctx.measureText(label).width;
    const bx = x - textW / 2 - 5;
    const by = y - 42 - bob;
    ctx.fillStyle = 'rgba(7, 10, 16, 0.78)';
    ctx.beginPath();
    ctx.roundRect(bx, by, textW + 10, 15, 5);
    ctx.fill();
    ctx.strokeStyle = jerseyColor;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, by + 7.5);
    ctx.restore();
  }
}

function renderRealisticTrackFrame() {
  const canvas = els.trackCanvas;
  if (!canvas || !trackAnim.activeResult || !trackAnim.refResult) return;
  const ctx = canvas.getContext('2d');
  const logicalW = 960;
  const logicalH = 390;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const targetW = Math.round(logicalW * dpr);
  const targetH = Math.round(logicalH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.save();
  ctx.scale(dpr, dpr);

  const w = logicalW;
  const h = logicalH;
  const cx = w / 2;
  const cy = h / 2 + 8;
  const straightLen = 370;
  const surface = trackAnim.activeResult.course.surfaceKey;

  ctx.clearRect(0, 0, w, h);

  if (surface === 'track') {
    const turfGrad = ctx.createLinearGradient(0, 0, 0, h);
    turfGrad.addColorStop(0, '#14532d');
    turfGrad.addColorStop(0.5, '#166534');
    turfGrad.addColorStop(1, '#14532d');
    ctx.fillStyle = turfGrad;
    ctx.fillRect(0, 0, w, h);
  } else if (surface === 'road') {
    const roadBg = ctx.createLinearGradient(0, 0, 0, h);
    roadBg.addColorStop(0, '#1e293b');
    roadBg.addColorStop(1, '#0f172a');
    ctx.fillStyle = roadBg;
    ctx.fillRect(0, 0, w, h);
  } else {
    const crossBg = ctx.createLinearGradient(0, 0, 0, h);
    crossBg.addColorStop(0, '#292524');
    crossBg.addColorStop(1, '#1c1917');
    ctx.fillStyle = crossBg;
    ctx.fillRect(0, 0, w, h);
  }

  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1;
  for (let gx = 40; gx < w; gx += 48) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  ctx.restore();

  const outerR = 120;
  const innerR = 84;

  drawStadiumPath(ctx, cx, cy, straightLen, outerR);
  ctx.fillStyle = surface === 'track'
    ? '#b45309'
    : surface === 'road'
      ? '#334155'
      : '#57534e';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = surface === 'track' ? '#ea580c' : '#64748b';
  ctx.stroke();

  drawStadiumPath(ctx, cx, cy, straightLen, outerR - 4);
  ctx.fillStyle = surface === 'track'
    ? '#c2410c'
    : surface === 'road'
      ? '#1e293b'
      : '#44403c';
  ctx.fill();

  [104, 89].forEach((rLane, idx) => {
    drawStadiumPath(ctx, cx, cy, straightLen, rLane);
    ctx.strokeStyle = idx === 0 ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.5;
    if (idx === 0) ctx.setLineDash([7, 6]);
    ctx.stroke();
    ctx.setLineDash([]);
  });

  drawStadiumPath(ctx, cx, cy, straightLen, innerR);
  ctx.fillStyle = surface === 'track' ? '#15803d' : '#1e293b';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#f8fafc';
  ctx.stroke();

  const sfX = cx;
  const yTop = cy + innerR;
  const yBot = cy + outerR - 4;
  const squares = 6;
  const sqH = (yBot - yTop) / squares;
  for (let s = 0; s < squares; s++) {
    for (let c = 0; c < 2; c++) {
      ctx.fillStyle = (s + c) % 2 === 0 ? '#ffffff' : '#0f172a';
      ctx.fillRect(sfX - 4 + c * 4, yTop + s * sqH, 4, sqH);
    }
  }

  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.font = '800 15px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(trackAnim.activeResult.config.name.toUpperCase(), cx, cy - 14);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
  ctx.font = '600 12px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(
    `${trackAnim.activeResult.course.surfaceName} · ${trackAnim.activeResult.config.distanceMeters}m (${trackAnim.activeResult.course.lapsCount} giri)`,
    cx,
    cy + 6
  );

  ctx.fillStyle = '#86efac';
  ctx.font = '700 11px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(
    `D+ ${trackAnim.activeResult.course.elevationGainM}m · D- ${trackAnim.activeResult.course.elevationLossM}m · Fattore ${trackAnim.activeResult.course.courseFactor.toFixed(3)}x`,
    cx,
    cy + 24
  );
  ctx.restore();

  const lapLen = trackAnim.activeResult.course.lapLength;
  const mainState = getDistanceAtTime(trackAnim.activeResult, trackAnim.simTimeSec);
  const refState = getDistanceAtTime(trackAnim.refResult, trackAnim.simTimeSec);

  const mainLapProgress = (mainState.dist % lapLen) / lapLen;
  const refLapProgress = (refState.dist % lapLen) / lapLen;

  const mainPt = sampleStadiumPoint(mainLapProgress, 0, surface);
  const refPt = sampleStadiumPoint(refLapProgress, 1, surface);

  if (trackAnim.simTimeSec > 0) {
    trackAnim.trailMain.push({ x: mainPt.x, y: mainPt.y });
    if (trackAnim.trailMain.length > 14) {
      trackAnim.trailMain.shift();
    }
  } else {
    trackAnim.trailMain = [];
  }

  if (trackAnim.trailMain.length > 1) {
    ctx.save();
    for (let i = 1; i < trackAnim.trailMain.length; i++) {
      const alpha = (i / trackAnim.trailMain.length) * 0.28;
      ctx.strokeStyle = `rgba(56, 189, 248, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(trackAnim.trailMain[i - 1].x, trackAnim.trailMain[i - 1].y);
      ctx.lineTo(trackAnim.trailMain[i].x, trackAnim.trailMain[i].y);
      ctx.stroke();
    }
    ctx.restore();
  }

  const mainSpeed = mainState.paceSecPerKm > 0 ? 1000 / mainState.paceSecPerKm : 4;
  const refSpeed = refState.paceSecPerKm > 0 ? 1000 / refState.paceSecPerKm : 4;

  const mainStridePhase = trackAnim.simTimeSec * (8.5 + mainSpeed * 0.75);
  const refStridePhase = trackAnim.simTimeSec * (8.5 + refSpeed * 0.75);

  drawRunnerPippottino(ctx, refPt.x, refPt.y, refPt.angle, refStridePhase, {
    jerseyColor: '#f59e0b',
    accentColor: '#fef3c7',
    shortsColor: '#1e293b',
    label: `COSTANTE · ${Math.round(refState.dist)}m`,
    strideBoost: 0.95
  });

  drawRunnerPippottino(ctx, mainPt.x, mainPt.y, mainPt.angle, mainStridePhase, {
    jerseyColor: '#38bdf8',
    accentColor: '#e0f2fe',
    shortsColor: '#090d16',
    label: `STRAT · ${Math.round(mainState.dist)}m`,
    strideBoost: 1.08
  });

  els.telemMainPos.textContent = `${mainState.dist.toFixed(1)}m / ${trackAnim.activeResult.config.distanceMeters}m`;
  els.telemMainPace.textContent = formatPacePerKm(mainState.paceSecPerKm);
  els.telemRefPos.textContent = `${refState.dist.toFixed(1)}m`;
  els.telemClock.textContent = formatTime(trackAnim.simTimeSec);

  const gapM = mainState.dist - refState.dist;
  const gapSign = gapM > 0.05 ? '+' : '';
  els.telemGapBadge.textContent = `Gap: ${gapSign}${gapM.toFixed(1)}m`;
  els.telemGapBadge.style.color = gapM >= -0.05 ? 'var(--green)' : 'var(--amber)';

  ctx.restore();
}

function tickTrackAnimation(nowMs) {
  if (trackAnim.lastFrameMs === null) {
    trackAnim.lastFrameMs = nowMs;
  }
  const dtSec = Math.min(0.1, (nowMs - trackAnim.lastFrameMs) / 1000);
  trackAnim.lastFrameMs = nowMs;

  if (trackAnim.playing && trackAnim.activeResult) {
    const mult = parseFloat(els.simSpeedSelect?.value || '1') || 1;
    const maxTime = Math.max(
      trackAnim.activeResult.summary.totalTimeSec,
      trackAnim.refResult?.summary.totalTimeSec || 0
    );

    trackAnim.simTimeSec += dtSec * mult;
    if (trackAnim.simTimeSec > maxTime + 0.6) {
      trackAnim.simTimeSec = 0;
      trackAnim.trailMain = [];
    }
  }

  renderRealisticTrackFrame();
  trackAnim.rafId = requestAnimationFrame(tickTrackAnimation);
}

function startTrackLoop() {
  if (!trackAnim.rafId) {
    trackAnim.rafId = requestAnimationFrame(tickTrackAnimation);
  }
}

function showToast(message, icon = '⚡') {
  if (!els.toastContainer) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `<span>${icon}</span><span>${message}</span>`;
  els.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('toast-out');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
  }, 2400);
}

function animateNumericValue(el, fromVal, toVal, duration, formatter) {
  const prevRaf = kpiRafMap.get(el);
  if (prevRaf) {
    cancelAnimationFrame(prevRaf);
    kpiRafMap.delete(el);
  }

  if (fromVal === null || !isFinite(fromVal) || Math.abs(toVal - fromVal) < 0.0001) {
    el.textContent = formatter(toVal);
    return toVal;
  }

  const start = performance.now();
  function step(now) {
    const elapsed = now - start;
    const t = Math.min(1, elapsed / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const current = fromVal + (toVal - fromVal) * eased;
    el.textContent = formatter(current);
    if (t < 1) {
      const id = requestAnimationFrame(step);
      kpiRafMap.set(el, id);
    } else {
      el.textContent = formatter(toVal);
      kpiRafMap.delete(el);
    }
  }
  const id = requestAnimationFrame(step);
  kpiRafMap.set(el, id);
  return toVal;
}

function pulseElement(el, className, duration = 260) {
  if (!el) return;
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
  setTimeout(() => el.classList.remove(className), duration);
}

function updateRangeFill() {
  const min = parseFloat(els.strategyIntensity.min);
  const max = parseFloat(els.strategyIntensity.max);
  const val = parseFloat(els.strategyIntensity.value);
  const pct = ((val - min) / (max - min)) * 100;
  if (els.rangeFill) {
    els.rangeFill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  }
}

function updateNavIndicator() {
  const activeBtn = document.querySelector('.nav-btn.active');
  if (!activeBtn || !els.navIndicator) return;
  els.navIndicator.style.width = `${activeBtn.offsetWidth}px`;
  els.navIndicator.style.transform = `translateX(${activeBtn.offsetLeft - 5}px)`;
}

function updateSavedBadge(bump = false) {
  const count = getSavedSimulations().length;
  if (els.savedCount) {
    els.savedCount.textContent = String(count);
    if (bump) pulseElement(els.savedCount, 'bump', 320);
  }
}

function getDistanceMeters() {
  if (els.distanceSelect.value === 'custom') {
    return Math.max(100, parseInt(els.customDistance.value, 10) || 1000);
  }
  return parseInt(els.distanceSelect.value, 10);
}

function getTargetTimeSeconds() {
  const m = Math.max(0, parseInt(els.targetMin.value, 10) || 0);
  const s = Math.max(0, parseInt(els.targetSec.value, 10) || 0);
  const cs = Math.max(0, parseInt(els.targetCs.value, 10) || 0);
  const total = m * 60 + s + cs / 100;
  return total > 0 ? total : 60;
}

function getCurrentConfig() {
  return {
    name: els.raceName.value.trim() || 'Simulazione senza nome',
    distanceMeters: getDistanceMeters(),
    paceMode: els.paceModeSelect.value,
    targetTimeSec: getTargetTimeSeconds(),
    surface: els.surfaceSelect.value,
    elevationGainM: Math.max(0, parseFloat(els.elevGain.value) || 0),
    elevationLossM: Math.max(0, parseFloat(els.elevLoss.value) || 0),
    splitGranularity: parseInt(els.splitGranularity.value, 10),
    strategy: els.strategySelect.value,
    intensityPct: parseFloat(els.strategyIntensity.value)
  };
}

function updateUI() {
  const config = getCurrentConfig();
  const meta = STRATEGY_META[config.strategy] || STRATEGY_META.constant;

  els.timeInputLabel.innerHTML = config.paceMode === 'course_adjusted'
    ? 'Tempo Base di Riferimento (mm:ss.cc) <span class="label-note">· base prima del percorso</span>'
    : 'Tempo Obiettivo (mm:ss.cc) <span class="label-note">· target gara</span>';

  updateRangeFill();
  els.intensityVal.textContent = `${config.intensityPct}%`;
  pulseElement(els.intensityVal, 'pop', 220);

  els.strategyDesc.textContent = meta.description;
  els.intensityGroup.style.opacity = meta.hasIntensity ? '1' : '0.42';
  els.strategyIntensity.disabled = !meta.hasIntensity;

  const result = runSimulation(config);
  const refResult = runSimulation({ ...config, strategy: 'constant', intensityPct: 0 });

  trackAnim.activeResult = result;
  trackAnim.refResult = refResult;
  els.trackSimSubtitle.textContent = `${result.course.surfaceName} · Giro da ${result.course.lapLength}m · Azzurro = ${meta.name}, Ambra = Ritmo Costante`;
  renderRealisticTrackFrame();

  els.courseLapsInfo.textContent = `${result.course.lapsCount} giri (${result.course.lapLength}m)`;
  const signImp = result.course.courseImpactPct > 0 ? '+' : '';
  els.courseImpactInfo.textContent = `${signImp}${result.course.courseImpactPct}% (${result.course.courseFactor.toFixed(3)}x)`;
  els.courseSurfaceHint.textContent = result.course.surfaceHint;

  const secPer100 = (result.summary.totalTimeSec / config.distanceMeters) * 100;
  const courseNote = config.paceMode === 'course_adjusted'
    ? ` · Stima da base ${formatTime(config.targetTimeSec)}`
    : '';
  els.targetPacePreview.textContent = `Passo medio: ${result.summary.avgPaceFormatted} · ${secPer100.toFixed(2)} s/100m${courseNote}`;

  animatedState.totalTimeSec = animateNumericValue(
    els.kpiTotalTime,
    animatedState.totalTimeSec,
    result.summary.totalTimeSec,
    380,
    (v) => formatTime(v)
  );

  animatedState.avgPaceSecPerKm = animateNumericValue(
    els.kpiAvgPace,
    animatedState.avgPaceSecPerKm,
    result.summary.avgPaceSecPerKm,
    380,
    (v) => formatPacePerKm(v)
  );

  animatedState.avgSpeedKmh = animateNumericValue(
    els.kpiAvgSpeed,
    animatedState.avgSpeedKmh,
    result.summary.avgSpeedKmh,
    380,
    (v) => `${v.toFixed(2)} km/h`
  );

  els.kpiHalfSplits.textContent = `${result.summary.firstHalfFormatted} / ${result.summary.secondHalfFormatted}`;
  [els.kpiTotalTime, els.kpiAvgPace, els.kpiAvgSpeed, els.kpiHalfSplits].forEach(el => {
    pulseElement(el, 'kpi-flash', 280);
  });

  els.chartStrategyPill.textContent = meta.name;
  pulseElement(els.chartStrategyPill, 'pill-pop', 280);
  els.tableSummary.textContent = `${result.splits.length} segmenti · ${result.course.surfaceName}`;

  renderSplitsTable(result.splits);
  renderPaceChart('paceChart', result.splits, result.summary.avgPaceSecPerKm);

  syncCustomSplitsEditor(result.splits);
  updateScenarioLab();
}

function renderSplitsTable(splits) {
  els.splitsTableBody.innerHTML = splits.map((split, idx) => {
    const deltaSign = split.deltaSec > 0.005 ? '+' : '';
    const deltaClass = split.deltaSec < -0.01
      ? 'delta-fast'
      : split.deltaSec > 0.01
        ? 'delta-slow'
        : 'delta-neutral';

    const effortWidth = Math.min(100, Math.max(20, split.effortPct));

    return `
      <tr class="split-row" style="--row-i: ${idx};">
        <td><strong>${split.label}</strong></td>
        <td>Giro ${split.lapNum}</td>
        <td>${split.chunkDist} m</td>
        <td><strong>${formatTime(split.splitTime)}</strong></td>
        <td>${formatTime(split.cumulativeTime)}</td>
        <td>${split.paceFormatted}</td>
        <td>${split.speedKmh} km/h</td>
        <td class="${deltaClass}">${deltaSign}${split.deltaSec.toFixed(2)}s</td>
        <td>
          <div class="effort-bar"><div class="effort-fill" style="--target-w:${effortWidth}%"></div></div>
          <span>${split.effortPct}%</span>
        </td>
      </tr>
    `;
  }).join('');
}

function syncCustomSplitsEditor(splits) {
  if (customDeltas.length !== splits.length) {
    customDeltas = generateWhatIfPreset(splits.length, activePreset);
  }

  els.customSplitsEditor.innerHTML = splits.map((s, idx) => {
    const val = customDeltas[idx] ?? 0;
    const sign = val > 0 ? '+' : '';
    return `
      <div class="custom-split-item">
        <span class="split-lbl">${s.label}</span>
        <input type="range" class="custom-delta-slider" data-idx="${idx}" min="-10" max="10" step="0.5" value="${val}" />
        <span class="split-val" id="custom-val-${idx}">${sign}${val.toFixed(1)}%</span>
      </div>
    `;
  }).join('');

  els.customSplitsEditor.querySelectorAll('.custom-delta-slider').forEach(slider => {
    slider.addEventListener('input', () => {
      const idx = parseInt(slider.dataset.idx, 10);
      const val = parseFloat(slider.value);
      customDeltas[idx] = val;
      const lbl = document.getElementById(`custom-val-${idx}`);
      if (lbl) lbl.textContent = `${val > 0 ? '+' : ''}${val.toFixed(1)}%`;

      activePreset = 'custom';
      els.whatifPresets.querySelectorAll('.chip-btn').forEach(b => b.classList.remove('active'));
      updateScenarioLab();
    });
  });
}

function updateScenarioLab() {
  const baseConfig = getCurrentConfig();
  const refSim = runSimulation({ ...baseConfig, strategy: 'constant', intensityPct: 0 });
  els.scenRaceRef.textContent = `${baseConfig.distanceMeters}m · ${formatTime(refSim.summary.totalTimeSec)} (${refSim.course.surfaceName})`;

  const intA = parseFloat(els.scenAIntensity.value);
  const intB = parseFloat(els.scenBIntensity.value);
  els.scenAIntVal.textContent = `${intA}%`;
  els.scenBIntVal.textContent = `${intB}%`;

  const comparison = compareScenarios(
    baseConfig,
    { strategy: els.scenAStrategy.value, intensityPct: intA },
    { strategy: els.scenBStrategy.value, intensityPct: intB },
    { customDeltas, lockTarget: els.scenCLockTarget.checked }
  );

  renderScenarioSummaryCards(comparison);
  renderScenarioCompareTable(comparison.rows);
  renderScenarioChart('scenarioChart', comparison);
}

function renderScenarioSummaryCards(comp) {
  const deltaC = comp.simC.summary.deltaVsTargetSec;
  const deltaCText = Math.abs(deltaC) < 0.01
    ? 'In linea col riferimento'
    : `${deltaC > 0 ? '+' : ''}${deltaC.toFixed(2)}s vs rif.`;

  els.scenarioSummaryCards.innerHTML = `
    <div class="scen-kpi-card card-a">
      <div class="scen-card-head">
        <span>${comp.simA.label}</span>
        <span class="badge-val">A</span>
      </div>
      <div class="scen-card-time">${comp.simA.summary.totalTimeFormatted}</div>
      <div class="scen-card-sub">Passo: ${comp.simA.summary.avgPaceFormatted} · 1ª/2ª: ${comp.simA.summary.firstHalfFormatted} / ${comp.simA.summary.secondHalfFormatted}</div>
    </div>

    <div class="scen-kpi-card card-b">
      <div class="scen-card-head">
        <span>${comp.simB.label}</span>
        <span class="badge-val" style="color:var(--amber); border-color:rgba(251,191,36,0.3);">B</span>
      </div>
      <div class="scen-card-time">${comp.simB.summary.totalTimeFormatted}</div>
      <div class="scen-card-sub">Passo: ${comp.simB.summary.avgPaceFormatted} · 1ª/2ª: ${comp.simB.summary.firstHalfFormatted} / ${comp.simB.summary.secondHalfFormatted}</div>
    </div>

    <div class="scen-kpi-card card-c">
      <div class="scen-card-head">
        <span>${comp.simC.label}</span>
        <span class="badge-val" style="color:var(--purple); border-color:rgba(192,132,252,0.3);">C</span>
      </div>
      <div class="scen-card-time">${comp.simC.summary.totalTimeFormatted}</div>
      <div class="scen-card-sub">Passo: ${comp.simC.summary.avgPaceFormatted} · <strong>${deltaCText}</strong></div>
    </div>
  `;
}

function renderScenarioCompareTable(rows) {
  els.scenarioCompareTableBody.innerHTML = rows.map((r, idx) => {
    const formatDiff = (sec) => {
      if (Math.abs(sec) < 0.01) return `<span class="delta-neutral">0.00s</span>`;
      const cls = sec < 0 ? 'delta-fast' : 'delta-slow';
      return `<span class="${cls}">${sec > 0 ? '+' : ''}${sec.toFixed(2)}s</span>`;
    };

    return `
      <tr class="split-row" style="--row-i: ${idx};">
        <td><strong>${r.label}</strong></td>
        <td>${r.a.paceFormatted} <span class="hint" style="display:inline;">(${formatTime(r.a.cumulativeTime)})</span></td>
        <td>${r.b.paceFormatted} <span class="hint" style="display:inline;">(${formatTime(r.b.cumulativeTime)})</span></td>
        <td>${formatDiff(r.diffCumBvsA)}</td>
        <td>${r.c.paceFormatted} <span class="hint" style="display:inline;">(${formatTime(r.c.cumulativeTime)})</span></td>
        <td>${formatDiff(r.diffCumCvsA)}</td>
      </tr>
    `;
  }).join('');
}

function renderSavedList() {
  const list = getSavedSimulations();
  updateSavedBadge(false);

  if (list.length === 0) {
    els.savedList.innerHTML = `<p class="hint">Nessuna simulazione salvata. Configura una gara e clicca su "Salva Simulazione".</p>`;
    return;
  }

  els.savedList.innerHTML = list.map((item, idx) => `
    <div class="saved-card" data-id="${item.id}" style="--card-i: ${idx};">
      <div class="saved-card-header">
        <h4>${item.name}</h4>
        <span class="badge-val">${item.distanceMeters}m</span>
      </div>
      <div class="saved-meta">
        Tempo: <strong>${formatTime(item.targetTimeSec)}</strong> · ${STRATEGY_META[item.strategy]?.name || item.strategy} (${item.intensityPct}%)
      </div>
      <div class="saved-meta">
        ${item.surface || 'track'} · D+ ${item.elevationGainM || 0}m / D- ${item.elevationLossM || 0}m · ${item.createdAt}
      </div>
      <div class="saved-actions">
        <button class="btn-sm btn-load" data-id="${item.id}">Carica nel Simulatore</button>
        <button class="btn-sm btn-del" data-id="${item.id}">Elimina</button>
      </div>
    </div>
  `).join('');

  els.savedList.querySelectorAll('.btn-load').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = getSavedSimulations().find(s => s.id === btn.dataset.id);
      if (!target) return;
      loadConfigIntoForm(target);
      switchTab('builder');
      showToast(`Caricata "${target.name}"`, '📥');
    });
  });

  els.savedList.querySelectorAll('.btn-del').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const card = els.savedList.querySelector(`.saved-card[data-id="${id}"]`);
      if (card) {
        card.classList.add('removing');
        card.addEventListener('animationend', () => {
          deleteSimulation(id);
          renderSavedList();
          showToast('Simulazione eliminata', '🗑️');
        }, { once: true });
      } else {
        deleteSimulation(id);
        renderSavedList();
      }
    });
  });
}

function loadConfigIntoForm(cfg) {
  els.raceName.value = cfg.name;
  const standardDists = ['400', '800', '1500', '2000', '2500', '3000', '5000'];
  if (standardDists.includes(String(cfg.distanceMeters))) {
    els.distanceSelect.value = String(cfg.distanceMeters);
    els.customDistanceGroup.classList.add('hidden');
  } else {
    els.distanceSelect.value = 'custom';
    els.customDistanceGroup.classList.remove('hidden');
    els.customDistance.value = cfg.distanceMeters;
  }

  els.paceModeSelect.value = cfg.paceMode || 'target_locked';

  const totalCs = Math.max(0, Math.round((Number(cfg.targetTimeSec) || 60) * 100));
  const mins = Math.floor(totalCs / 6000);
  const secs = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;

  els.targetMin.value = mins;
  els.targetSec.value = secs;
  els.targetCs.value = cs;
  els.surfaceSelect.value = cfg.surface || 'track';
  els.elevGain.value = cfg.elevationGainM ?? 0;
  els.elevLoss.value = cfg.elevationLossM ?? 0;
  els.splitGranularity.value = String(cfg.splitGranularity || 200);
  els.strategySelect.value = cfg.strategy || 'constant';
  els.strategyIntensity.value = cfg.intensityPct || 4;

  trackAnim.simTimeSec = 0;
  trackAnim.trailMain = [];
  updateUI();
}

function switchTab(tabName) {
  currentTab = tabName;
  els.navBtns.forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
  updateNavIndicator();

  els.tabBuilder.classList.toggle('hidden', tabName !== 'builder');
  els.tabScenario.classList.toggle('hidden', tabName !== 'scenario');
  els.tabSaved.classList.toggle('hidden', tabName !== 'saved');

  const activeMain = tabName === 'builder'
    ? els.tabBuilder
    : tabName === 'scenario'
      ? els.tabScenario
      : els.tabSaved;

  activeMain.querySelectorAll('.anim-entrance').forEach(el => {
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  });

  if (tabName === 'builder') renderRealisticTrackFrame();
  if (tabName === 'scenario') updateScenarioLab();
  if (tabName === 'saved') renderSavedList();
}

els.btnPlaySim?.addEventListener('click', () => {
  trackAnim.playing = !trackAnim.playing;
  trackAnim.lastFrameMs = null;
  els.btnPlaySim.textContent = trackAnim.playing ? '⏸ Pausa' : '▶ Avvia';
});

els.btnResetSim?.addEventListener('click', () => {
  trackAnim.simTimeSec = 0;
  trackAnim.trailMain = [];
  trackAnim.lastFrameMs = null;
  renderRealisticTrackFrame();
});

document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || currentTab !== 'builder') return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
  e.preventDefault();
  trackAnim.playing = !trackAnim.playing;
  trackAnim.lastFrameMs = null;
  if (els.btnPlaySim) {
    els.btnPlaySim.textContent = trackAnim.playing ? '⏸ Pausa' : '▶ Avvia';
  }
});

els.tiltCards.forEach(card => {
  card.addEventListener('mousemove', (e) => {
    const rect = card.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    card.style.transform = `perspective(700px) rotateX(${(-y * 7).toFixed(2)}deg) rotateY(${(x * 7).toFixed(2)}deg) translateY(-2px)`;
  });
  card.addEventListener('mouseleave', () => {
    card.style.transform = '';
  });
});

window.addEventListener('scroll', () => {
  if (!els.scrollProgressBar) return;
  const scrollTop = window.scrollY;
  const docHeight = document.documentElement.scrollHeight - window.innerHeight;
  const pct = docHeight > 0 ? Math.min(100, Math.max(0, (scrollTop / docHeight) * 100)) : 0;
  els.scrollProgressBar.style.width = `${pct}%`;
}, { passive: true });

window.addEventListener('resize', () => {
  updateNavIndicator();
  renderRealisticTrackFrame();
});

els.distanceSelect.addEventListener('change', () => {
  const isCustom = els.distanceSelect.value === 'custom';
  els.customDistanceGroup.classList.toggle('hidden', !isCustom);

  const d = getDistanceMeters();
  if (d <= 400) els.splitGranularity.value = '100';
  else if (d <= 1500) els.splitGranularity.value = '200';
  else if (d <= 3000) els.splitGranularity.value = '400';
  else els.splitGranularity.value = '1000';

  trackAnim.simTimeSec = 0;
  trackAnim.trailMain = [];
  updateUI();
});

[
  els.raceName,
  els.customDistance,
  els.paceModeSelect,
  els.targetMin,
  els.targetSec,
  els.targetCs,
  els.surfaceSelect,
  els.elevGain,
  els.elevLoss,
  els.splitGranularity,
  els.strategySelect,
  els.strategyIntensity
].forEach(el => el.addEventListener('input', () => {
  trackAnim.trailMain = [];
  updateUI();
}));

[
  els.scenAStrategy,
  els.scenAIntensity,
  els.scenBStrategy,
  els.scenBIntensity,
  els.scenCLockTarget
].forEach(el => el.addEventListener('input', updateScenarioLab));

els.whatifPresets.querySelectorAll('.chip-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    els.whatifPresets.querySelectorAll('.chip-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    pulseElement(btn, 'pop', 220);
    activePreset = btn.dataset.preset;
    const baseSplits = runSimulation(getCurrentConfig()).splits;
    customDeltas = generateWhatIfPreset(baseSplits.length, activePreset);
    syncCustomSplitsEditor(baseSplits);
    updateScenarioLab();
  });
});

els.btnSaveSim.addEventListener('click', () => {
  const cfg = getCurrentConfig();
  saveSimulation(cfg);
  updateSavedBadge(true);

  if (saveBtnTimeout) clearTimeout(saveBtnTimeout);
  const labelEl = els.btnSaveSim.querySelector('.btn-label');
  const originalText = labelEl ? labelEl.textContent : 'Salva Simulazione';
  if (labelEl) labelEl.textContent = '✓ Salvata!';
  els.btnSaveSim.classList.add('saved-state');
  showToast(`Simulazione "${cfg.name}" salvata`, '✅');

  saveBtnTimeout = setTimeout(() => {
    if (labelEl) labelEl.textContent = originalText;
    els.btnSaveSim.classList.remove('saved-state');
  }, 1500);
});

els.navBtns.forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

els.btnClearAll.addEventListener('click', () => {
  clearAllSimulations();
  renderSavedList();
  showToast('Archivio simulazioni svuotato', '🧹');
});

updateNavIndicator();
updateSavedBadge(false);
updateUI();
startTrackLoop();
