import { runSimulation, formatTime, formatPacePerKm } from './race-engine.js';
import { STRATEGY_META } from './strategy-engine.js';

/**
 * Calcola lo Scenario C partendo dalla struttura degli split della gara base
 * e applicando i moltiplicatori di velocita' custom (%) per ciascun segmento.
 * Se lockTarget = true, ribilancia il tempo totale sul targetTimeSec originale.
 */
export function runCustomScenario(baseConfig, customSpeedDeltasPct, lockTarget = false) {
  const evenSim = runSimulation({
    ...baseConfig,
    strategy: 'constant',
    intensityPct: 0
  });

  const baseSplits = evenSim.splits;
  const rawSegments = baseSplits.map((split, idx) => {
    const deltaPct = customSpeedDeltasPct[idx] ?? 0;
    const speedFactor = Math.max(0.5, 1 + deltaPct / 100);
    const rawTime = split.splitTime / speedFactor;
    return {
      ...split,
      deltaPct,
      rawTime
    };
  });

  const rawTotalTime = rawSegments.reduce((acc, s) => acc + s.rawTime, 0);
  const scale = lockTarget ? (baseConfig.targetTimeSec / rawTotalTime) : 1;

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
  const avgPaceSecPerKm = (totalTimeSec / baseConfig.distanceMeters) * 1000;
  const avgSpeedKmh = (baseConfig.distanceMeters / totalTimeSec) * 3.6;

  return {
    label: lockTarget ? 'Custom (Target Bloccato)' : 'Custom What-If',
    summary: {
      totalTimeSec,
      totalTimeFormatted: formatTime(totalTimeSec),
      avgPaceSecPerKm,
      avgPaceFormatted: formatPacePerKm(avgPaceSecPerKm),
      avgSpeedKmh: Number(avgSpeedKmh.toFixed(2)),
      deltaVsTargetSec: totalTimeSec - baseConfig.targetTimeSec
    },
    splits: finalSplits
  };
}

/**
 * Genera i preset rapidi What-If (array di delta % velocita' per ogni split).
 */
export function generateWhatIfPreset(numSplits, presetKey) {
  const arr = new Array(numSplits).fill(0);
  if (numSplits === 0) return arr;

  switch (presetKey) {
    case 'fast_start':
      // Partenza +3% nei primi split, poi leggero assestamento
      return arr.map((_, i) => {
        const p = i / Math.max(1, numSplits - 1);
        if (p <= 0.25) return 3.0;
        if (p >= 0.75) return -1.5;
        return -0.5;
      });

    case 'mid_fade':
      // Calo nella parte centrale di gara (-3%)
      return arr.map((_, i) => {
        const p = i / Math.max(1, numSplits - 1);
        return (p > 0.25 && p < 0.75) ? -3.0 : 0.5;
      });

    case 'last_kick':
      // Volata finale +5% nell'ultimo quarto di gara
      return arr.map((_, i) => {
        const p = i / Math.max(1, numSplits - 1);
        return p >= 0.75 ? 5.0 : -0.5;
      });

    case 'reset_even':
    default:
      return arr;
  }
}

/**
 * Confronta simultaneamente Scenario A, Scenario B e Scenario C.
 */
export function compareScenarios(baseConfig, scenACfg, scenBCfg, scenCCfg) {
  const simA = runSimulation({
    ...baseConfig,
    strategy: scenACfg.strategy,
    intensityPct: scenACfg.intensityPct
  });
  simA.label = `A · ${STRATEGY_META[scenACfg.strategy]?.name || scenACfg.strategy}`;

  const simB = runSimulation({
    ...baseConfig,
    strategy: scenBCfg.strategy,
    intensityPct: scenBCfg.intensityPct
  });
  simB.label = `B · ${STRATEGY_META[scenBCfg.strategy]?.name || scenBCfg.strategy}`;

  const simC = runCustomScenario(
    baseConfig,
    scenCCfg.customDeltas,
    scenCCfg.lockTarget
  );
  simC.label = `C · ${simC.label}`;

  const rows = simA.splits.map((splitA, i) => {
    const splitB = simB.splits[i];
    const splitC = simC.splits[i];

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
