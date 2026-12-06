export const STRATEGY_META = {
  constant: {
    name: 'Constant Pace',
    hasIntensity: false,
    description: 'Ritmo uniforme lungo tutta la distanza: passo costante e sforzo lineare.'
  },
  negative: {
    name: 'Negative Split',
    hasIntensity: true,
    description: 'Prima metà leggermente più cauta e seconda metà più veloce per chiudere in progressione.'
  },
  positive: {
    name: 'Positive Split',
    hasIntensity: true,
    description: 'Prima metà più rapida e seconda metà gestita con lieve calo fisiologico.'
  },
  aggressive: {
    name: 'Partenza Aggressiva + Kick Finale',
    hasIntensity: true,
    description: 'Avvio brillante, fase centrale controllata e spinta finale nell ultimo tratto.'
  },
  progressive: {
    name: 'Progressive',
    hasIntensity: true,
    description: 'Accelerazione graduale e continua dal primo all ultimo metro.'
  }
};

export const SURFACE_META = {
  track: {
    name: 'Pista (400m)',
    lapMeters: 400,
    speedMultiplier: 1.0,
    hint: 'Superficie di riferimento (1.00x). Giro standard da 400m.'
  },
  road: {
    name: 'Strada / Asfalto',
    lapMeters: 1000,
    speedMultiplier: 0.985,
    hint: 'Leggero margine rispetto alla pista (-1.5% velocita media).'
  },
  cross: {
    name: 'Cross / Sterrato',
    lapMeters: 500,
    speedMultiplier: 0.935,
    hint: 'Fondo irregolare/erboso (-6.5% velocita media).'
  }
};

export function computeCourseFactor({ distanceMeters, surface = 'track', elevationGainM = 0, elevationLossM = 0 }) {
  const safeDist = Math.max(100, Number(distanceMeters) || 400);
  const surf = SURFACE_META[surface] || SURFACE_META.track;
  const distKm = Math.max(0.1, safeDist / 1000);

  const gain = Math.max(0, Number(elevationGainM) || 0);
  const loss = Math.max(0, Number(elevationLossM) || 0);

  const gainPerKm = gain / distKm;
  const lossPerKm = loss / distKm;

  const elevationPenalty = (gainPerKm / 10) * 0.0045;
  const elevationBonus = (lossPerKm / 10) * 0.0015;

  const rawFactor = surf.speedMultiplier * (1 - elevationPenalty + elevationBonus);
  const courseFactor = Math.max(0.65, Math.min(1.08, rawFactor));

  const lapLength = Math.max(100, Number(surf.lapMeters) || 400);
  const lapsCount = Number((safeDist / lapLength).toFixed(2));

  return {
    surfaceKey: surface,
    surfaceName: surf.name,
    surfaceHint: surf.hint,
    lapLength,
    lapsCount,
    elevationGainM: gain,
    elevationLossM: loss,
    courseFactor,
    courseImpactPct: Number(((courseFactor - 1) * 100).toFixed(2))
  };
}

export function formatTime(totalSeconds, includeDecimals = true) {
  if (!isFinite(totalSeconds) || totalSeconds < 0) return '0:00.00';

  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;

  if (mins === 0) {
    return includeDecimals ? `${secs.toFixed(2)}s` : `${Math.round(secs)}s`;
  }

  const secFormatted = includeDecimals
    ? secs.toFixed(2).padStart(5, '0')
    : Math.round(secs).toString().padStart(2, '0');

  return `${mins}:${secFormatted}`;
}

export function formatPacePerKm(secPerKm) {
  if (!isFinite(secPerKm) || secPerKm <= 0) return '0:00.0 /km';
  const mins = Math.floor(secPerKm / 60);
  const secs = secPerKm % 60;
  return `${mins}:${secs.toFixed(1).padStart(4, '0')} /km`;
}

function getStrategySpeedDeltaPct(strategy, intensityPct, progress01) {
  const meta = STRATEGY_META[strategy] || STRATEGY_META.constant;
  if (!meta.hasIntensity || strategy === 'constant') return 0;

  const amp = Math.max(0, Number(intensityPct) || 0);
  const p = Math.max(0, Math.min(1, progress01));

  switch (strategy) {
    case 'negative':
      // Negative delta on pace / positive delta on speed in second half
      return (p - 0.5) * 2 * amp;
    case 'positive':
      return (0.5 - p) * 2 * amp;
    case 'aggressive':
      if (p < 0.2) return amp * 0.8;
      if (p > 0.8) return amp;
      return -amp * 0.45;
    case 'progressive':
      return ((p - 0.5) * 2) * amp;
    default:
      return 0;
  }
}

export function computeAtomicSegments({ distanceMeters, targetTimeSec, strategy = 'constant', intensityPct = 0 }) {
  const safeDist = Math.max(100, Number(distanceMeters) || 400);
  const safeTime = Math.max(1, Number(targetTimeSec) || 60);
  const stepMeters = 100;
  const count = Math.max(1, Math.ceil(safeDist / stepMeters));

  const rawWeights = [];
  for (let i = 0; i < count; i++) {
    const startDist = i * stepMeters;
    const endDist = Math.min(safeDist, (i + 1) * stepMeters);
    const segDist = Math.max(1, endDist - startDist);
    const midProgress = ((startDist + endDist) / 2) / safeDist;
    const speedDeltaPct = getStrategySpeedDeltaPct(strategy, intensityPct, midProgress);
    const speedFactor = Math.max(0.55, 1 + speedDeltaPct / 100);
    // Time weight proportional to distance / speedFactor
    rawWeights.push(segDist / speedFactor);
  }

  const totalWeight = rawWeights.reduce((acc, w) => acc + w, 0) || 1;
  const scale = safeTime / totalWeight;

  let cumDist = 0;
  let cumTime = 0;
  const segments = [];

  for (let i = 0; i < count; i++) {
    const startDist = i * stepMeters;
    const endDist = Math.min(safeDist, (i + 1) * stepMeters);
    const segDist = Math.max(1, endDist - startDist);
    const segTime = rawWeights[i] * scale;

    cumDist += segDist;
    cumTime += segTime;

    const avgPace = (safeTime / safeDist) * 1000;
    const segPace = (segTime / segDist) * 1000;
    const effortRel = avgPace > 0 ? avgPace / segPace : 1;
    const effortPct = Math.round(Math.min(115, Math.max(65, effortRel * 88)));

    segments.push({
      index: i,
      segmentDistance: segDist,
      cumulativeDistance: cumDist,
      segmentTime: segTime,
      cumulativeTime: cumTime,
      effortPct
    });
  }

  // Exact closure on final segment to avoid floating drift
  if (segments.length > 0) {
    const last = segments[segments.length - 1];
    const diff = safeTime - last.cumulativeTime;
    last.segmentTime = Math.max(0.01, last.segmentTime + diff);
    last.cumulativeTime = safeTime;
  }

  return segments;
}

export function runSimulation(config) {
  const distanceMeters = Math.max(100, Number(config.distanceMeters) || 400);
  const targetTimeSec = Math.max(1, Number(config.targetTimeSec) || 60);
  const strategy = config.strategy || 'constant';
  const intensityPct = Number(config.intensityPct) || 0;
  const splitGranularity = Math.max(100, Number(config.splitGranularity) || 200);
  const surface = config.surface || 'track';
  const elevationGainM = Math.max(0, Number(config.elevationGainM) || 0);
  const elevationLossM = Math.max(0, Number(config.elevationLossM) || 0);
  const paceMode = config.paceMode || 'target_locked';

  const course = computeCourseFactor({
    distanceMeters,
    surface,
    elevationGainM,
    elevationLossM
  });

  const effectiveTotalTimeSec = paceMode === 'course_adjusted'
    ? targetTimeSec / course.courseFactor
    : targetTimeSec;

  const atomicSegments = computeAtomicSegments({
    distanceMeters,
    targetTimeSec: effectiveTotalTimeSec,
    strategy,
    intensityPct
  });

  const avgPaceSecPerKm = (effectiveTotalTimeSec / distanceMeters) * 1000;
  const avgSpeedKmh = (distanceMeters / effectiveTotalTimeSec) * 3.6;

  const halfDist = distanceMeters / 2;
  let firstHalfTime = 0;

  for (const seg of atomicSegments) {
    const segStart = seg.cumulativeDistance - seg.segmentDistance;
    const segEnd = seg.cumulativeDistance;
    if (segEnd <= halfDist) {
      firstHalfTime += seg.segmentTime;
    } else if (segStart < halfDist) {
      const ratio = (halfDist - segStart) / Math.max(1e-9, seg.segmentDistance);
      firstHalfTime += seg.segmentTime * ratio;
    }
  }
  const secondHalfTime = Math.max(0, effectiveTotalTimeSec - firstHalfTime);

  const aggregatedSplits = [];
  const stepsPerSplit = Math.max(1, Math.round(splitGranularity / 100));

  for (let i = 0; i < atomicSegments.length; i += stepsPerSplit) {
    const chunk = atomicSegments.slice(i, i + stepsPerSplit);
    if (!chunk.length) continue;

    const startDist = chunk[0].cumulativeDistance - chunk[0].segmentDistance;
    const endDist = chunk[chunk.length - 1].cumulativeDistance;
    const chunkDist = Math.max(1, endDist - startDist);
    const chunkTime = chunk.reduce((acc, s) => acc + s.segmentTime, 0);
    const cumTime = chunk[chunk.length - 1].cumulativeTime;

    const paceSecPerKm = (chunkTime / chunkDist) * 1000;
    const speedKmh = (chunkDist / chunkTime) * 3.6;
    const targetChunkTime = (chunkDist / distanceMeters) * effectiveTotalTimeSec;
    const deltaSec = chunkTime - targetChunkTime;
    const avgEffort = Math.round(chunk.reduce((acc, s) => acc + s.effortPct, 0) / chunk.length);
    const lapNum = Math.ceil(endDist / course.lapLength);

    aggregatedSplits.push({
      label: `${startDist}-${endDist}m`,
      lapNum,
      startDist,
      endDist,
      chunkDist,
      splitTime: chunkTime,
      cumulativeTime: cumTime,
      paceSecPerKm,
      paceFormatted: formatPacePerKm(paceSecPerKm),
      speedKmh: speedKmh.toFixed(2),
      deltaSec,
      effortPct: avgEffort
    });
  }

  return {
    config: {
      ...config,
      distanceMeters,
      targetTimeSec,
      strategy,
      intensityPct,
      splitGranularity,
      surface,
      elevationGainM,
      elevationLossM,
      paceMode
    },
    course,
    summary: {
      baseTimeSec: targetTimeSec,
      totalTimeSec: effectiveTotalTimeSec,
      courseDeltaSec: effectiveTotalTimeSec - targetTimeSec,
      totalTimeFormatted: formatTime(effectiveTotalTimeSec),
      avgPaceSecPerKm,
      avgPaceFormatted: formatPacePerKm(avgPaceSecPerKm),
      avgSpeedKmh: Number(avgSpeedKmh.toFixed(2)),
      firstHalfTime,
      secondHalfTime,
      firstHalfFormatted: formatTime(firstHalfTime),
      secondHalfFormatted: formatTime(secondHalfTime)
    },
    atomicSegments,
    splits: aggregatedSplits
  };
}

export function runCustomScenario(baseConfig, customSpeedDeltasPct, lockTarget = false, compareRefTotalSec = null) {
  const refSim = runSimulation({
    ...baseConfig,
    strategy: 'constant',
    intensityPct: 0
  });

  const referenceTotalSec = refSim.summary.totalTimeSec;
  const diffBaseTotalSec = typeof compareRefTotalSec === 'number' ? compareRefTotalSec : referenceTotalSec;
  const baseSplits = refSim.splits;

  const rawSegments = baseSplits.map((split, idx) => {
    const deltaPct = Number(customSpeedDeltasPct[idx] ?? 0);
    const speedFactor = Math.max(0.5, 1 + deltaPct / 100);
    const rawTime = split.splitTime / speedFactor;
    return {
      ...split,
      deltaPct,
      rawTime
    };
  });

  const rawTotalTime = rawSegments.reduce((acc, s) => acc + s.rawTime, 0) || 1;
  const scale = lockTarget ? (referenceTotalSec / rawTotalTime) : 1;

  let cumTime = 0;
  const finalSplits = rawSegments.map((seg) => {
    const splitTime = seg.rawTime * scale;
    cumTime += splitTime;
    const paceSecPerKm = (splitTime / seg.chunkDist) * 1000;
    const speedKmh = (seg.chunkDist / splitTime) * 3.6;

    return {
      label: seg.label,
      startDist: seg.startDist,
      endDist: seg.endDist,
      chunkDist: seg.chunkDist,
      splitTime,
      cumulativeTime: cumTime,
      paceSecPerKm,
      paceFormatted: formatPacePerKm(paceSecPerKm),
      speedKmh: speedKmh.toFixed(2)
    };
  });

  const totalTimeSec = cumTime;
  const distM = Math.max(100, Number(baseConfig.distanceMeters) || 400);
  const avgPaceSecPerKm = (totalTimeSec / distM) * 1000;
  const avgSpeedKmh = (distM / totalTimeSec) * 3.6;

  return {
    label: lockTarget ? 'Custom (Tempo Bloccato)' : 'Custom What-If',
    summary: {
      totalTimeSec,
      totalTimeFormatted: formatTime(totalTimeSec),
      avgPaceSecPerKm,
      avgPaceFormatted: formatPacePerKm(avgPaceSecPerKm),
      avgSpeedKmh: Number(avgSpeedKmh.toFixed(2)),
      deltaVsTargetSec: totalTimeSec - diffBaseTotalSec
    },
    splits: finalSplits
  };
}

export function generateWhatIfPreset(numSplits, presetKey) {
  const arr = new Array(numSplits).fill(0);
  if (numSplits === 0) return arr;

  switch (presetKey) {
    case 'fast_start':
      return arr.map((_, i) => {
        const p = i / Math.max(1, numSplits - 1);
        if (p <= 0.25) return 3.0;
        if (p >= 0.75) return -1.5;
        return -0.5;
      });

    case 'mid_fade':
      return arr.map((_, i) => {
        const p = i / Math.max(1, numSplits - 1);
        return (p > 0.25 && p < 0.75) ? -3.0 : 0.5;
      });

    case 'last_kick':
      return arr.map((_, i) => {
        const p = i / Math.max(1, numSplits - 1);
        return p >= 0.75 ? 5.0 : -0.5;
      });

    case 'reset_even':
    default:
      return arr;
  }
}

export function compareScenarios(baseConfig, scenACfg, scenBCfg, scenCCfg) {
  const simA = runSimulation({
    ...baseConfig,
    strategy: scenACfg.strategy,
    intensityPct: scenACfg.intensityPct
  });
  simA.label = `A - ${STRATEGY_META[scenACfg.strategy]?.name || scenACfg.strategy}`;

  const simB = runSimulation({
    ...baseConfig,
    strategy: scenBCfg.strategy,
    intensityPct: scenBCfg.intensityPct
  });
  simB.label = `B - ${STRATEGY_META[scenBCfg.strategy]?.name || scenBCfg.strategy}`;

  const simC = runCustomScenario(
    baseConfig,
    scenCCfg.customDeltas,
    scenCCfg.lockTarget,
    simA.summary.totalTimeSec
  );
  simC.label = `C - ${simC.label}`;

  const rows = simA.splits.map((splitA, i) => {
    const splitB = simB.splits[i] || splitA;
    const splitC = simC.splits[i] || splitA;

    return {
      label: splitA.label,
      endDist: splitA.endDist,
      a: splitA,
      b: splitB,
      c: splitC,
      diffCumBvsA: splitB.cumulativeTime - splitA.cumulativeTime,
      diffCumCvsA: splitC.cumulativeTime - splitA.cumulativeTime
    };
  });

  return {
    simA,
    simB,
    simC,
    rows
  };
}

// Chart.js rendering helpers
const chartInstances = new Map();

function getOrDestroyChart(canvasId, config) {
  const canvas = document.getElementById(canvasId);
  if (!canvas || typeof Chart === 'undefined') return null;
  const ctx = canvas.getContext('2d');
  const existing = chartInstances.get(canvasId);
  if (existing) {
    existing.destroy();
  }
  const chart = new Chart(ctx, config);
  chartInstances.set(canvasId, chart);
  return chart;
}

export function renderPaceChart(canvasId, splits, avgPaceSecPerKm) {
  const labels = splits.map((s) => s.label);
  const pacesMinPerKm = splits.map((s) => Number((s.paceSecPerKm / 60).toFixed(3)));
  const avgLine = splits.map(() => Number((avgPaceSecPerKm / 60).toFixed(3)));

  getOrDestroyChart(canvasId, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Passo segmento (min/km)',
          data: pacesMinPerKm,
          borderColor: '#38bdf8',
          backgroundColor: 'rgba(56, 189, 248, 0.16)',
          borderWidth: 2.5,
          tension: 0.3,
          fill: true,
          pointRadius: 3.5
        },
        {
          label: 'Passo medio (min/km)',
          data: avgLine,
          borderColor: 'rgba(148, 163, 184, 0.7)',
          borderDash: [6, 5],
          borderWidth: 1.5,
          pointRadius: 0
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 250 },
      plugins: {
        legend: { labels: { color: '#cbd5e1' } }
      },
      scales: {
        x: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(255,255,255,0.05)' } },
        y: {
          ticks: {
            color: '#94a3b8',
            callback: (val) => {
              const num = Number(val);
              const m = Math.floor(num);
              const s = Math.round((num - m) * 60);
              return `${m}:${String(s).padStart(2, '0')}`;
            }
          },
          grid: { color: 'rgba(255,255,255,0.06)' }
        }
      }
    }
  });
}

export function renderScenarioChart(canvasId, comparison) {
  const labels = comparison.rows.map((r) => r.label);
  const paceA = comparison.rows.map((r) => Number((r.a.paceSecPerKm / 60).toFixed(3)));
  const paceB = comparison.rows.map((r) => Number((r.b.paceSecPerKm / 60).toFixed(3)));
  const paceC = comparison.rows.map((r) => Number((r.c.paceSecPerKm / 60).toFixed(3)));

  getOrDestroyChart(canvasId, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: comparison.simA.label,
          data: paceA,
          borderColor: '#38bdf8',
          borderWidth: 2.4,
          tension: 0.28,
          pointRadius: 3
        },
        {
          label: comparison.simB.label,
          data: paceB,
          borderColor: '#fbbf24',
          borderWidth: 2.4,
          tension: 0.28,
          pointRadius: 3
        },
        {
          label: comparison.simC.label,
          data: paceC,
          borderColor: '#c084fc',
          borderWidth: 2.4,
          tension: 0.28,
          pointRadius: 3
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 220 },
      plugins: {
        legend: { labels: { color: '#cbd5e1' } }
      },
      scales: {
        x: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(255,255,255,0.05)' } },
        y: {
          ticks: {
            color: '#94a3b8',
            callback: (val) => {
              const num = Number(val);
              const m = Math.floor(num);
              const s = Math.round((num - m) * 60);
              return `${m}:${String(s).padStart(2, '0')}`;
            }
          },
          grid: { color: 'rgba(255,255,255,0.06)' }
        }
      }
    }
  });
}

// LocalStorage persistence helpers
const STORAGE_KEY = 'running_simulator_ultimate_v1';

export function getSavedSimulations() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSimulation(config) {
  const list = getSavedSimulations();
  const entry = {
    ...config,
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })
  };
  list.unshift(entry);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 50)));
  return entry;
}

export function deleteSimulation(id) {
  const list = getSavedSimulations().filter((item) => item.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function clearAllSimulations() {
  localStorage.removeItem(STORAGE_KEY);
}
