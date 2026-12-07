// simulator.js — Running Simulator (Standalone Classic Script)
const STRATEGY_META = {
  constant: {
    name: 'Ritmo Costante',
    hasIntensity: false,
    description: 'Passo uniforme per minimizzare il costo energetico di accelerazione/decelerazione.'
  },
  negative: {
    name: 'Negative Split',
    hasIntensity: true,
    description: 'Prima parte controllata per preservare D′/glicogeno e seconda metà in progressione.'
  },
  positive: {
    name: 'Positive Split',
    hasIntensity: true,
    description: 'Avvio più rapido per capitalizzare freschezza neuromuscolare, con gestione finale.'
  },
  aggressive: {
    name: 'Partenza Forte + Finale',
    hasIntensity: true,
    description: 'Scatto iniziale per posizione/ritmo e volata finale, con recupero controllato nel mezzo.'
  },
  progressive: {
    name: 'Progressione Continua',
    hasIntensity: true,
    description: 'Accelerazione lineare costante fino al traguardo senza strappi improvvisi.'
  }
};

const SURFACE_META = {
  track: {
    name: 'Pista',
    lapMeters: 400,
    speedMultiplier: 1.0,
    hint: 'Riferimento standard (1.00x) · Giro da 400m.'
  },
  road: {
    name: 'Strada',
    lapMeters: 1000,
    speedMultiplier: 0.985,
    hint: 'Asfalto (-1.5% velocità media).'
  },
  cross: {
    name: 'Cross / Sterrato',
    lapMeters: 500,
    speedMultiplier: 0.935,
    hint: 'Fondo irregolare (-6.5% velocità media).'
  }
};

function computeCourseFactor({ distanceMeters, surface = 'track', elevationGainM = 0, elevationLossM = 0 }) {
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

function formatTime(totalSeconds, includeDecimals = true) {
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

function formatPacePerKm(secPerKm) {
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

function computeAtomicSegments({ distanceMeters, targetTimeSec, strategy = 'constant', intensityPct = 0 }) {
  const safeDist = Math.max(100, Number(distanceMeters) || 400);
  const safeTime = Math.max(1, Number(targetTimeSec) || 60);
  const stepMeters = 50;
  const count = Math.max(1, Math.ceil(safeDist / stepMeters));

  const rawWeights = [];
  for (let i = 0; i < count; i++) {
    const startDist = i * stepMeters;
    const endDist = Math.min(safeDist, (i + 1) * stepMeters);
    const segDist = Math.max(1, endDist - startDist);
    const midProgress = ((startDist + endDist) / 2) / safeDist;
    const speedDeltaPct = getStrategySpeedDeltaPct(strategy, intensityPct, midProgress);
    const speedFactor = Math.max(0.55, 1 + speedDeltaPct / 100);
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

  if (segments.length > 0) {
    const last = segments[segments.length - 1];
    const diff = safeTime - last.cumulativeTime;
    last.segmentTime = Math.max(0.01, last.segmentTime + diff);
    last.cumulativeTime = safeTime;
  }

  return segments;
}

function runSimulation(config) {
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
  const stepsPerSplit = Math.max(1, Math.round(splitGranularity / 50));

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

function evaluatePhysiologicalModel(sim, distM, totalTimeSec, netClimbPerKm) {
  const meanSpeedMps = distM / Math.max(1, totalTimeSec);
  const csFactor = distM <= 800 ? 0.88 : distM <= 1500 ? 0.91 : distM <= 3000 ? 0.94 : 0.965;
  const criticalSpeedMps = Math.max(2.2, meanSpeedMps * csFactor);

  const dPrimeTotalM = distM <= 800 ? 230 : distM <= 1500 ? 190 : distM <= 3000 ? 150 : 120;
  let dPrimeRemainingM = dPrimeTotalM;
  let minDPrimePct = 100;
  let depletionViolation = 0;

  let kineticCostSum = 0;
  let prevSpeedMps = meanSpeedMps;
  let finalSurgeSpeedDeltaPct = 0;

  const totalSegs = sim.atomicSegments.length;

  sim.atomicSegments.forEach((seg, idx) => {
    const dt = Math.max(0.01, seg.segmentTime);
    const v = seg.segmentDistance / dt;
    const progress = (idx + 0.5) / Math.max(1, totalSegs);

    const climbLoad = netClimbPerKm > 0 ? 1 + Math.min(0.25, (netClimbPerKm / 100) * 0.4) : 1;
    const effectiveSpeed = v * climbLoad;

    if (effectiveSpeed > criticalSpeedMps) {
      const consumedM = (effectiveSpeed - criticalSpeedMps) * dt;
      dPrimeRemainingM -= consumedM;
    } else {
      const recoveryRate = progress > 0.7 ? 0.18 : 0.32;
      const recoveredM = (criticalSpeedMps - effectiveSpeed) * dt * recoveryRate;
      dPrimeRemainingM = Math.min(dPrimeTotalM, dPrimeRemainingM + recoveredM);
    }

    const dPrimePct = (dPrimeRemainingM / dPrimeTotalM) * 100;
    if (dPrimePct < minDPrimePct) minDPrimePct = dPrimePct;
    if (dPrimeRemainingM < 0) {
      depletionViolation += Math.abs(dPrimeRemainingM);
    }

    const dv = Math.abs(v - prevSpeedMps);
    kineticCostSum += Math.pow(dv / Math.max(1, meanSpeedMps), 1.6);
    prevSpeedMps = v;

    if (progress >= 0.8) {
      const relDelta = ((v - meanSpeedMps) / meanSpeedMps) * 100;
      if (relDelta > finalSurgeSpeedDeltaPct) finalSurgeSpeedDeltaPct = relDelta;
    }
  });

  const dPrimeRemainingAtFinishPct = Math.max(0, Number(((dPrimeRemainingM / dPrimeTotalM) * 100).toFixed(1)));
  const minDPrimeReservePct = Math.max(0, Number(minDPrimePct.toFixed(1)));
  const kineticCostScore = Number((kineticCostSum * 100).toFixed(2));

  return {
    dPrimeRemainingAtFinishPct,
    minDPrimeReservePct,
    depletionViolation: Number(depletionViolation.toFixed(1)),
    kineticCostScore,
    finalSurgePct: Number(finalSurgeSpeedDeltaPct.toFixed(1))
  };
}

function buildDetailedStrategyRationale({
  strategy,
  intensityPct,
  distM,
  surface,
  netClimbPerKm,
  priority,
  halfDiffSec,
  phys,
  peakEffort
}) {
  const points = [];
  const splitDeltaAbs = Math.abs(halfDiffSec).toFixed(2);

  if (strategy === 'negative') {
    if (halfDiffSec > 0.05) {
      points.push(`Seconda metà più veloce di ${splitDeltaAbs}s (intensità ${intensityPct}%): evita l'accumulo precoce di lattato e conserva riserva anaerobica (D′ residuo minimo ${phys.minDPrimeReservePct}%).`);
    } else {
      points.push(`Distribuzione equilibrata con intensità ${intensityPct}%, utile per chiudere in controllo senza cali bruschi.`);
    }
  } else if (strategy === 'progressive') {
    points.push(`Accelerazione graduale (${intensityPct}%): consente l'adattamento progressivo del passo e riduce il costo cinetico delle variazioni di velocità.`);
  } else if (strategy === 'constant') {
    points.push(`Ritmo uniforme dall'avvio al traguardo: minimizza la spesa energetica extra legata ai cambi di ritmo e mantiene lo sforzo medio stabile (picco ${peakEffort}%).`);
  } else if (strategy === 'aggressive') {
    points.push(`Avvio e chiusura decisi (${intensityPct}%): richiede elevata tolleranza al lattato e gestione attenta nel tratto centrale per non esaurire D′ troppo presto.`);
  } else {
    points.push(`Prima metà più rapida (intensità ${intensityPct}%): sfrutta la freschezza iniziale ma espone a maggiore fatica nella seconda parte se il ritmo non viene calibrato.`);
  }

  if (surface === 'cross' || netClimbPerKm > 15) {
    points.push(`Su cross o dislivello positivo (${netClimbPerKm.toFixed(1)} m/km netti), evitare partenze a tutta impedisce di pagare dazio sulle salite e sui tratti tecnici.`);
  } else if (distM <= 800) {
    points.push(`Nel giro/mezzo-fondo veloce (${distM}m), calibrare l'intensità evita il blocco muscolare negli ultimi 150-200m.`);
  } else {
    points.push(`Sulle distanze aerobiche (${distM}m), la gestione della riserva D′ e del ritmo medio è determinante per il risultato finale.`);
  }

  if (priority === 'negative_kick') {
    points.push(`Priorità Chiusura Forte attiva: privilegia soluzioni che lasciano margine per accelerare nell'ultima fase di gara.`);
  } else if (priority === 'steady_control') {
    points.push(`Priorità Massima Regolarità attiva: penalizza gli strappi e premia la stabilità del passo.`);
  } else {
    points.push(`Priorità Equilibrata attiva: bilancia sostenibilità fisiologica, costo dei cambi di ritmo e capacità di spingere nel finale.`);
  }

  return {
    summary: points[0],
    points
  };
}

function recommendBestStrategy(config, priority = 'balanced') {
  const distM = Math.max(100, Number(config.distanceMeters) || 800);
  const surface = config.surface || 'track';
  const gain = Math.max(0, Number(config.elevationGainM) || 0);
  const loss = Math.max(0, Number(config.elevationLossM) || 0);
  const distKm = distM / 1000;
  const netClimbPerKm = (gain - loss) / Math.max(0.2, distKm);

  const candidates = [];
  const strategies = Object.keys(STRATEGY_META);
  const intensities = [1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 9.0];

  for (const strat of strategies) {
    const hasInt = STRATEGY_META[strat].hasIntensity;
    const testInts = hasInt ? intensities : [0];

    for (const inten of testInts) {
      const sim = runSimulation({
        ...config,
        strategy: strat,
        intensityPct: inten
      });

      const phys = evaluatePhysiologicalModel(sim, distM, sim.summary.totalTimeSec, netClimbPerKm);
      const efforts = sim.atomicSegments.map((s) => s.effortPct);
      const peakEffort = Math.max(...efforts);
      const halfDiffSec = sim.summary.firstHalfTime - sim.summary.secondHalfTime;
      const isNegativeLike = halfDiffSec > 0.05;

      let physScore = 92;
      if (phys.depletionViolation > 0) {
        physScore -= Math.min(35, phys.depletionViolation * 0.45);
      }
      if (phys.minDPrimeReservePct < 12 && distM > 800) {
        physScore -= (12 - phys.minDPrimeReservePct) * 1.1;
      }
      if (peakEffort > 98) {
        physScore -= (peakEffort - 98) * 2.4;
      }
      physScore -= Math.min(18, phys.kineticCostScore * 0.65);

      let eventScore = 80;
      if (distM <= 400) {
        if (strat === 'positive' || strat === 'aggressive') eventScore = 91;
        else if (strat === 'progressive' || strat === 'negative') eventScore = 85;
        else eventScore = 78;
      } else if (distM <= 800) {
        if (strat === 'negative' || strat === 'progressive') eventScore = 94;
        else if (strat === 'aggressive') eventScore = 86;
        else if (strat === 'constant') eventScore = 80;
        else eventScore = 67;
      } else if (distM <= 3000) {
        if (strat === 'negative') eventScore = 96;
        else if (strat === 'progressive') eventScore = 89;
        else if (strat === 'constant') eventScore = 84;
        else if (strat === 'aggressive') eventScore = 68;
        else eventScore = 58;
      } else {
        if (strat === 'negative') eventScore = 97;
        else if (strat === 'constant') eventScore = 88;
        else if (strat === 'progressive') eventScore = 85;
        else if (strat === 'positive') eventScore = 54;
        else eventScore = 50;
      }

      let terrainScore = 82;
      if (surface === 'cross' || netClimbPerKm > 15) {
        if (strat === 'progressive' || strat === 'negative') terrainScore = 93;
        else if (strat === 'constant') terrainScore = 85;
        else terrainScore = 62;
      } else if (surface === 'road') {
        if (strat === 'negative' || strat === 'constant') terrainScore = 91;
        else terrainScore = 76;
      } else {
        terrainScore = isNegativeLike || strat === 'constant' ? 89 : 79;
      }

      const idealInt = distM <= 400 ? 4.5 : distM <= 800 ? 5.0 : distM <= 2500 ? 3.5 : 2.5;
      const intPenalty = hasInt ? Math.abs(inten - idealInt) * 2.2 : (distM >= 1500 ? 2 : 5);

      let rawScore = physScore * 0.42 + eventScore * 0.36 + terrainScore * 0.22 - intPenalty;

      if (priority === 'negative_kick') {
        rawScore += (isNegativeLike ? 7 : -9) + Math.min(7, Math.max(-4, halfDiffSec * 1.1)) + Math.min(5, phys.finalSurgePct * 0.6);
      } else if (priority === 'steady_control') {
        rawScore += (strat === 'constant' ? 11 : 0) - phys.kineticCostScore * 0.85;
      } else {
        rawScore += (isNegativeLike ? 3.5 : 0) - phys.kineticCostScore * 0.35;
      }

      const finalScore = Math.max(45, Math.min(99, Number(rawScore.toFixed(1))));

      const explanation = buildDetailedStrategyRationale({
        strategy: strat,
        intensityPct: inten,
        distM,
        surface,
        netClimbPerKm,
        priority,
        halfDiffSec,
        phys,
        peakEffort
      });

      candidates.push({
        strategy: strat,
        name: STRATEGY_META[strat].name,
        intensityPct: inten,
        score: finalScore,
        peakEffort,
        dPrimeReservePct: phys.minDPrimeReservePct,
        firstHalfFormatted: sim.summary.firstHalfFormatted,
        secondHalfFormatted: sim.summary.secondHalfFormatted,
        totalTimeFormatted: sim.summary.totalTimeFormatted,
        avgPaceFormatted: sim.summary.avgPaceFormatted,
        reason: explanation.summary,
        whyPoints: explanation.points
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const bestPerStrategy = [];
  const seen = new Set();
  for (const c of candidates) {
    if (!seen.has(c.strategy)) {
      seen.add(c.strategy);
      bestPerStrategy.push(c);
    }
  }

  return {
    best: bestPerStrategy[0],
    ranking: bestPerStrategy
  };
}

function runCustomScenario(baseConfig, customSpeedDeltasPct, lockTarget = false, compareRefTotalSec = null) {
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

function generateWhatIfPreset(numSplits, presetKey) {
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

function compareScenarios(baseConfig, scenACfg, scenBCfg, scenCCfg) {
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
    scenCCfg.lockTarget,
    simA.summary.totalTimeSec
  );
  simC.label = `C · ${simC.label}`;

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

  return { simA, simB, simC, rows };
}

if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    const radius = Math.min(Number(r) || 0, Math.abs(w) / 2, Math.abs(h) / 2);
    this.beginPath();
    this.moveTo(x + radius, y);
    this.lineTo(x + w - radius, y);
    this.quadraticCurveTo(x + w, y, x + w, y + radius);
    this.lineTo(x + w, y + h - radius);
    this.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    this.lineTo(x + radius, y + h);
    this.quadraticCurveTo(x, y + h, x, y + h - radius);
    this.lineTo(x, y + radius);
    this.quadraticCurveTo(x, y, x + radius, y);
    this.closePath();
    return this;
  };
}

const nativeChartState = new Map();

function formatMinPerKmTick(val) {
  const num = Number(val);
  if (!isFinite(num) || num <= 0) return '0:00';
  let mins = Math.floor(num);
  let secs = Math.round((num - mins) * 60);
  if (secs === 60) {
    mins += 1;
    secs = 0;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function drawNativeLineChart(canvasId, spec) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  nativeChartState.set(canvasId, spec);

  const parent = canvas.parentElement;
  const rect = parent ? parent.getBoundingClientRect() : canvas.getBoundingClientRect();
  const logicalW = Math.max(280, Math.round(rect.width || canvas.clientWidth || 720));
  const logicalH = Math.max(200, Math.round(rect.height || canvas.clientHeight || 260));

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const targetW = Math.round(logicalW * dpr);
  const targetH = Math.round(logicalH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, logicalW, logicalH);

  const { labels = [], datasets = [] } = spec;
  const allVals = [];
  datasets.forEach((ds) => {
    (ds.data || []).forEach((v) => {
      if (typeof v === 'number' && isFinite(v)) allVals.push(v);
    });
  });

  if (!labels.length || !allVals.length) {
    ctx.fillStyle = '#C7C7D1';
    ctx.font = '500 13px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Nessun dato da visualizzare', logicalW / 2, logicalH / 2);
    ctx.restore();
    return;
  }

  let minVal = Math.min(...allVals);
  let maxVal = Math.max(...allVals);
  if (Math.abs(maxVal - minVal) < 0.08) {
    minVal -= 0.12;
    maxVal += 0.12;
  } else {
    const pad = (maxVal - minVal) * 0.16;
    minVal = Math.max(0.5, minVal - pad);
    maxVal += pad;
  }

  const padTop = 34;
  const padRight = 18;
  const padBottom = 34;
  const padLeft = 50;
  const plotW = Math.max(60, logicalW - padLeft - padRight);
  const plotH = Math.max(60, logicalH - padTop - padBottom);

  // Legend at top
  ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
  let legendX = padLeft;
  const legendY = 14;
  datasets.forEach((ds) => {
    const labelText = ds.label || '';
    const textW = ctx.measureText(labelText).width;
    if (legendX + textW + 24 <= logicalW - 8) {
      ctx.fillStyle = ds.borderColor || '#2997FF';
      ctx.beginPath();
      ctx.arc(legendX + 5, legendY, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#E5E5EA';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, legendX + 14, legendY);
      legendX += textW + 28;
    }
  });

  // Horizontal grid lines + Y axis ticks
  const yTicks = 4;
  ctx.font = '500 11px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let i = 0; i <= yTicks; i++) {
    const ratio = i / yTicks;
    const val = maxVal - ratio * (maxVal - minVal);
    const y = padTop + ratio * plotH;

    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotW, y);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#9A9AA8';
    ctx.fillText(formatMinPerKmTick(val), padLeft - 8, y);
  }

  // X axis labels
  const n = labels.length;
  const maxXLabels = Math.max(2, Math.floor(plotW / 68));
  const stepX = Math.max(1, Math.ceil(n / maxXLabels));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#9A9AA8';

  for (let i = 0; i < n; i += stepX) {
    const x = n === 1 ? padLeft + plotW / 2 : padLeft + (i / (n - 1)) * plotW;
    ctx.fillText(labels[i], x, padTop + plotH + 9);
  }
  if (n > 1 && (n - 1) % stepX !== 0) {
    const lastX = padLeft + plotW;
    ctx.fillText(labels[n - 1], lastX - 10, padTop + plotH + 9);
  }

  // Datasets
  datasets.forEach((ds) => {
    const pts = (ds.data || []).map((val, i) => {
      const x = n === 1 ? padLeft + plotW / 2 : padLeft + (i / (n - 1)) * plotW;
      const normY = (val - minVal) / Math.max(1e-6, maxVal - minVal);
      const y = padTop + (1 - normY) * plotH;
      return { x, y, val };
    });

    if (!pts.length) return;

    if (ds.fill && pts.length > 1) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, padTop + plotH);
      pts.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.lineTo(pts[pts.length - 1].x, padTop + plotH);
      ctx.closePath();
      ctx.fillStyle = ds.backgroundColor || 'rgba(41, 151, 255, 0.14)';
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.beginPath();
    if (Array.isArray(ds.dash)) ctx.setLineDash(ds.dash);
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.strokeStyle = ds.borderColor || '#2997FF';
    ctx.lineWidth = ds.borderWidth || 2.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    if ((ds.pointRadius ?? 3) > 0 && pts.length <= 24) {
      pts.forEach((p) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, ds.pointRadius || 3, 0, Math.PI * 2);
        ctx.fillStyle = ds.borderColor || '#2997FF';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#101218';
        ctx.stroke();
      });
    }
  });

  ctx.restore();
}

function redrawAllNativeCharts() {
  nativeChartState.forEach((spec, canvasId) => {
    drawNativeLineChart(canvasId, spec);
  });
}

function renderPaceChart(canvasId, splits, avgPaceSecPerKm) {
  const labels = splits.map((s) => s.label);
  const pacesMinPerKm = splits.map((s) => Number((s.paceSecPerKm / 60).toFixed(3)));
  const avgLine = splits.map(() => Number((avgPaceSecPerKm / 60).toFixed(3)));

  drawNativeLineChart(canvasId, {
    labels,
    datasets: [
      {
        label: 'Passo tratto (min/km)',
        data: pacesMinPerKm,
        borderColor: '#2997FF',
        backgroundColor: 'rgba(41, 151, 255, 0.16)',
        borderWidth: 2.5,
        fill: true,
        pointRadius: 3.5
      },
      {
        label: 'Passo medio',
        data: avgLine,
        borderColor: 'rgba(199, 199, 209, 0.7)',
        dash: [5, 5],
        borderWidth: 1.5,
        pointRadius: 0
      }
    ]
  });
}

function renderScenarioChart(canvasId, comparison) {
  const labels = comparison.rows.map((r) => r.label);
  const paceA = comparison.rows.map((r) => Number((r.a.paceSecPerKm / 60).toFixed(3)));
  const paceB = comparison.rows.map((r) => Number((r.b.paceSecPerKm / 60).toFixed(3)));
  const paceC = comparison.rows.map((r) => Number((r.c.paceSecPerKm / 60).toFixed(3)));

  drawNativeLineChart(canvasId, {
    labels,
    datasets: [
      {
        label: comparison.simA.label,
        data: paceA,
        borderColor: '#2997FF',
        borderWidth: 2.4,
        pointRadius: 3
      },
      {
        label: comparison.simB.label,
        data: paceB,
        borderColor: '#FFB340',
        borderWidth: 2.4,
        pointRadius: 3
      },
      {
        label: comparison.simC.label,
        data: paceC,
        borderColor: '#D07BFF',
        borderWidth: 2.4,
        pointRadius: 3
      }
    ]
  });
}

const STORAGE_KEY = 'running_simulator_ios_v1';
function getSavedSimulations() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveSimulation(config) {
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

function deleteSimulation(id) {
  const list = getSavedSimulations().filter((item) => item.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

function clearAllSimulations() {
  localStorage.removeItem(STORAGE_KEY);
}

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

  advisorPriority: document.getElementById('advisor-priority'),
  advisorBestName: document.getElementById('advisor-best-name'),
  advisorScoreBadge: document.getElementById('advisor-score-badge'),
  advisorReason: document.getElementById('advisor-reason'),
  advisorMetaRow: document.getElementById('advisor-meta-row'),
  btnApplyBestStrategy: document.getElementById('btn-apply-best-strategy'),
  advisorRankingList: document.getElementById('advisor-ranking-list'),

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
  toastContainer: document.getElementById('toast-container')
};

let customDeltas = [];
let activePreset = 'fast_start';
let saveBtnTimeout = null;
let currentTab = 'builder';
let latestBestRecommendation = null;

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
  if (tSec <= 0) {
    return { dist: 0, paceSecPerKm: (totalTime / totalDist) * 1000, done: false };
  }
  if (tSec >= totalTime) {
    const lastSeg = simResult.atomicSegments[simResult.atomicSegments.length - 1];
    const pace = lastSeg
      ? (lastSeg.segmentTime / lastSeg.segmentDistance) * 1000
      : (totalTime / totalDist) * 1000;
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

function getTrackGeometry(w, h) {
  const isCompact = w < 640;
  if (isCompact) {
    // Vertical capsule track optimized for phone screens
    const cx = w / 2;
    const cy = h / 2 + 4;
    const straightLen = Math.max(85, Math.min(135, h * 0.34));
    const outerR = Math.max(58, Math.min(86, w * 0.23));
    return {
      orientation: 'vertical',
      cx,
      cy,
      straightLen,
      outerR,
      mainLaneR: outerR - 10,
      refLaneR: outerR - 22,
      innerR: outerR - 32
    };
  }

  // Horizontal stadium track for tablets and desktop
  const cx = w / 2;
  const cy = h / 2 + 4;
  const straightLen = Math.max(150, Math.min(360, w * 0.38));
  const outerR = Math.max(66, Math.min(104, h * 0.36));
  return {
    orientation: 'horizontal',
    cx,
    cy,
    straightLen,
    outerR,
    mainLaneR: outerR - 10,
    refLaneR: outerR - 22,
    innerR: outerR - 32
  };
}

function sampleTrackPoint(progress01, laneRadius, geom) {
  const { orientation, cx, cy, straightLen } = geom;
  const r = laneRadius;
  const halfS = straightLen / 2;
  const arcLen = Math.PI * r;
  const perimeter = 2 * straightLen + 2 * arcLen;
  const u = (((progress01 % 1) + 1) % 1);
  let d = u * perimeter;

  if (orientation === 'vertical') {
    // Start bottom-center going right along bottom arc, up right straight, top arc, down left straight
    if (d <= arcLen * 0.5) {
      const theta = -Math.PI / 2 + (d / r);
      return {
        x: cx + Math.cos(theta) * r,
        y: cy + halfS + Math.sin(theta) * r
      };
    }
    d -= arcLen * 0.5;

    if (d <= straightLen) {
      return {
        x: cx + r,
        y: (cy + halfS) - d
      };
    }
    d -= straightLen;

    if (d <= arcLen) {
      const theta = d / r;
      return {
        x: cx + Math.cos(theta) * r,
        y: cy - halfS - Math.sin(theta) * r
      };
    }
    d -= arcLen;

    if (d <= straightLen) {
      return {
        x: cx - r,
        y: (cy - halfS) + d
      };
    }
    d -= straightLen;

    const theta = Math.PI + (d / r);
    return {
      x: cx + Math.cos(theta) * r,
      y: cy + halfS + Math.sin(theta) * r
    };
  }

  // Horizontal stadium loop
  if (d <= halfS) {
    return { x: cx + d, y: cy + r };
  }
  d -= halfS;

  if (d <= arcLen) {
    const theta = Math.PI / 2 - (d / r);
    return {
      x: cx + halfS + Math.cos(theta) * r,
      y: cy + Math.sin(theta) * r
    };
  }
  d -= arcLen;

  if (d <= straightLen) {
    return {
      x: (cx + halfS) - d,
      y: cy - r
    };
  }
  d -= straightLen;

  if (d <= arcLen) {
    const theta = -Math.PI / 2 - (d / r);
    return {
      x: cx - halfS + Math.cos(theta) * r,
      y: cy + Math.sin(theta) * r
    };
  }
  d -= arcLen;

  return {
    x: (cx - halfS) + Math.min(halfS, d),
    y: cy + r
  };
}

function drawTrackLoop(ctx, geom, r) {
  const { orientation, cx, cy, straightLen } = geom;
  const halfS = straightLen / 2;
  ctx.beginPath();
  if (orientation === 'vertical') {
    ctx.moveTo(cx + r, cy + halfS);
    ctx.lineTo(cx + r, cy - halfS);
    ctx.arc(cx, cy - halfS, r, 0, Math.PI, true);
    ctx.lineTo(cx - r, cy + halfS);
    ctx.arc(cx, cy + halfS, r, Math.PI, Math.PI * 2, true);
  } else {
    ctx.moveTo(cx - halfS, cy + r);
    ctx.lineTo(cx + halfS, cy + r);
    ctx.arc(cx + halfS, cy, r, Math.PI / 2, -Math.PI / 2, true);
    ctx.lineTo(cx - halfS, cy - r);
    ctx.arc(cx - halfS, cy, r, -Math.PI / 2, Math.PI / 2, true);
  }
  ctx.closePath();
}

function drawRunnerDot(ctx, pt, w, options) {
  const {
    color = '#2997FF',
    glowColor = 'rgba(41, 151, 255, 0.35)',
    radius = 7,
    label = ''
  } = options;

  ctx.save();
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, radius + 4, 0, Math.PI * 2);
  ctx.fillStyle = glowColor;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  if (label) {
    ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
    const textW = ctx.measureText(label).width;
    const boxW = textW + 10;
    const boxH = 18;
    const bx = Math.min(w - boxW - 6, Math.max(6, pt.x - boxW / 2));
    const by = Math.max(6, pt.y - radius - 22);

    ctx.fillStyle = 'rgba(18, 18, 24, 0.9)';
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 6);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + boxW / 2, by + boxH / 2);
  }
  ctx.restore();
}

function renderRealisticTrackFrame() {
  const canvas = els.trackCanvas;
  if (!canvas || !trackAnim.activeResult || !trackAnim.refResult) return;

  const wrapRect = canvas.parentElement ? canvas.parentElement.getBoundingClientRect() : null;
  const rect = canvas.getBoundingClientRect();
  const logicalW = Math.max(280, Math.round(rect.width || (wrapRect && wrapRect.width) || canvas.clientWidth || 800));
  const logicalH = Math.max(240, Math.round(rect.height || (wrapRect && wrapRect.height) || canvas.clientHeight || 270));

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const targetW = Math.round(logicalW * dpr);
  const targetH = Math.round(logicalH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.scale(dpr, dpr);

  const geom = getTrackGeometry(logicalW, logicalH);

  ctx.clearRect(0, 0, logicalW, logicalH);
  ctx.fillStyle = '#101218';
  ctx.fillRect(0, 0, logicalW, logicalH);

  drawTrackLoop(ctx, geom, geom.outerR);
  ctx.fillStyle = '#1E2533';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.stroke();

  drawTrackLoop(ctx, geom, geom.mainLaneR);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([5, 5]);
  ctx.stroke();
  ctx.setLineDash([]);

  drawTrackLoop(ctx, geom, geom.innerR);
  ctx.fillStyle = '#151720';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.stroke();

  // Start / finish line
  ctx.beginPath();
  if (geom.orientation === 'vertical') {
    ctx.moveTo(geom.cx - geom.innerR, geom.cy + geom.straightLen / 2);
    ctx.lineTo(geom.cx - geom.outerR, geom.cy + geom.straightLen / 2);
  } else {
    ctx.moveTo(geom.cx, geom.cy + geom.innerR);
    ctx.lineTo(geom.cx, geom.cy + geom.outerR);
  }
  ctx.strokeStyle = '#38E069';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Center info label inside inner infield
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = geom.orientation === 'vertical'
    ? '700 12px -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif'
    : '700 15px -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif';
  ctx.fillText(trackAnim.activeResult.config.name, geom.cx, geom.cy - 8);

  ctx.fillStyle = '#C7C7D1';
  ctx.font = geom.orientation === 'vertical'
    ? '500 10px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif'
    : '500 12px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
  ctx.fillText(
    `${trackAnim.activeResult.course.surfaceName} · ${trackAnim.activeResult.config.distanceMeters}m`,
    geom.cx,
    geom.cy + 10
  );

  const lapLen = trackAnim.activeResult.course.lapLength;
  const mainState = getDistanceAtTime(trackAnim.activeResult, trackAnim.simTimeSec);
  const refState = getDistanceAtTime(trackAnim.refResult, trackAnim.simTimeSec);

  const mainProgress = (mainState.dist % lapLen) / lapLen;
  const refProgress = (refState.dist % lapLen) / lapLen;

  const mainPt = sampleTrackPoint(mainProgress, geom.mainLaneR, geom);
  const refPt = sampleTrackPoint(refProgress, geom.refLaneR, geom);

  if (trackAnim.simTimeSec > 0) {
    trackAnim.trailMain.push({ x: mainPt.x, y: mainPt.y });
    if (trackAnim.trailMain.length > 16) trackAnim.trailMain.shift();
  } else {
    trackAnim.trailMain = [];
  }

  if (trackAnim.trailMain.length > 1) {
    for (let i = 1; i < trackAnim.trailMain.length; i++) {
      const alpha = (i / trackAnim.trailMain.length) * 0.45;
      ctx.beginPath();
      ctx.moveTo(trackAnim.trailMain[i - 1].x, trackAnim.trailMain[i - 1].y);
      ctx.lineTo(trackAnim.trailMain[i].x, trackAnim.trailMain[i].y);
      ctx.strokeStyle = `rgba(41, 151, 255, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }

  drawRunnerDot(ctx, refPt, logicalW, {
    color: '#FFB340',
    glowColor: 'rgba(255, 179, 64, 0.32)',
    radius: 6.5,
    label: `Base ${Math.round(refState.dist)}m`
  });

  drawRunnerDot(ctx, mainPt, logicalW, {
    color: '#2997FF',
    glowColor: 'rgba(41, 151, 255, 0.4)',
    radius: 7.5,
    label: `Strat ${Math.round(mainState.dist)}m`
  });

  els.telemMainPos.textContent = `${mainState.dist.toFixed(1)}m / ${trackAnim.activeResult.config.distanceMeters}m`;
  els.telemMainPace.textContent = formatPacePerKm(mainState.paceSecPerKm);
  els.telemRefPos.textContent = `${refState.dist.toFixed(1)}m`;
  els.telemClock.textContent = formatTime(trackAnim.simTimeSec);

  const gapM = mainState.dist - refState.dist;
  const gapSign = gapM > 0.05 ? '+' : '';
  els.telemGapBadge.textContent = `${gapSign}${gapM.toFixed(1)}m`;
  els.telemGapBadge.style.color = gapM >= -0.05 ? 'var(--green)' : 'var(--orange)';

  ctx.restore();
}

function tickTrackAnimation(nowMs) {
  if (trackAnim.lastFrameMs === null) trackAnim.lastFrameMs = nowMs;
  const dtSec = Math.min(0.1, (nowMs - trackAnim.lastFrameMs) / 1000);
  trackAnim.lastFrameMs = nowMs;

  if (trackAnim.playing && trackAnim.activeResult) {
    const mult = parseFloat(els.simSpeedSelect?.value || '1') || 1;
    const maxTime = Math.max(
      trackAnim.activeResult.summary.totalTimeSec,
      trackAnim.refResult?.summary.totalTimeSec || 0
    );

    trackAnim.simTimeSec += dtSec * mult;
    if (trackAnim.simTimeSec > maxTime + 0.5) {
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

function showToast(message) {
  if (!els.toastContainer) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  els.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('toast-out');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
  }, 2000);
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
  els.navIndicator.style.transform = `translateX(${activeBtn.offsetLeft - 4}px)`;
}

function updateSavedBadge() {
  const count = getSavedSimulations().length;
  if (els.savedCount) els.savedCount.textContent = String(count);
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
    name: els.raceName.value.trim() || 'Simulazione',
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

function applyStrategyChoice(strategy, intensityPct) {
  els.strategySelect.value = strategy;
  if (STRATEGY_META[strategy]?.hasIntensity) {
    els.strategyIntensity.value = String(intensityPct);
  }
  trackAnim.simTimeSec = 0;
  trackAnim.trailMain = [];
  updateUI();
  showToast(`Applicata ${STRATEGY_META[strategy]?.name || strategy}`);
}

function updateStrategyAdvisor(config) {
  const priority = els.advisorPriority?.value || 'balanced';
  const rec = recommendBestStrategy(config, priority);
  latestBestRecommendation = rec.best;

  if (!rec.best) return;

  els.advisorBestName.textContent = rec.best.name;
  els.advisorScoreBadge.textContent = `Score ${rec.best.score}/100`;
  els.advisorReason.innerHTML = (rec.best.whyPoints && rec.best.whyPoints.length)
    ? `<ul class="advisor-why-list">${rec.best.whyPoints.map((pt) => `<li>${pt}</li>`).join('')}</ul>`
    : rec.best.reason;
  els.advisorMetaRow.innerHTML = `
    <span>Intensità: <strong>${rec.best.intensityPct}%</strong></span>
    <span>1ª/2ª: <strong>${rec.best.firstHalfFormatted} / ${rec.best.secondHalfFormatted}</strong></span>
    <span>Picco: <strong>${rec.best.peakEffort}%</strong></span>
    <span>D′ min: <strong>${rec.best.dPrimeReservePct ?? '--'}%</strong></span>
  `;

  const isAlreadyActive =
    config.strategy === rec.best.strategy &&
    (!STRATEGY_META[rec.best.strategy]?.hasIntensity || Number(config.intensityPct) === Number(rec.best.intensityPct));

  if (els.btnApplyBestStrategy) {
    els.btnApplyBestStrategy.textContent = isAlreadyActive ? 'Strategia Attiva' : 'Applica Migliore';
    els.btnApplyBestStrategy.disabled = isAlreadyActive;
  }

  if (els.advisorRankingList) {
    els.advisorRankingList.innerHTML = rec.ranking.slice(0, 4).map((item, idx) => `
      <button type="button" class="rank-row ${item.strategy === config.strategy ? 'is-current' : ''}" data-strat="${item.strategy}" data-int="${item.intensityPct}">
        <span class="rank-pos">#${idx + 1}</span>
        <span class="rank-name">${item.name}</span>
        <span class="rank-detail">${item.intensityPct > 0 ? item.intensityPct + '%' : 'Base'} · ${item.score}</span>
      </button>
    `).join('');

    els.advisorRankingList.querySelectorAll('.rank-row').forEach((row) => {
      row.addEventListener('click', () => {
        applyStrategyChoice(row.dataset.strat, parseFloat(row.dataset.int));
      });
    });
  }
}

function renderSplitsTable(splits) {
  els.splitsTableBody.innerHTML = splits.map((split) => {
    const deltaSign = split.deltaSec > 0.005 ? '+' : '';
    const deltaClass = split.deltaSec < -0.01
      ? 'delta-fast'
      : split.deltaSec > 0.01
        ? 'delta-slow'
        : 'delta-neutral';

    return `
      <tr>
        <td><strong>${split.label}</strong></td>
        <td>${split.lapNum}</td>
        <td>${split.chunkDist} m</td>
        <td><strong>${formatTime(split.splitTime)}</strong></td>
        <td>${formatTime(split.cumulativeTime)}</td>
        <td>${split.paceFormatted}</td>
        <td>${split.speedKmh} km/h</td>
        <td class="${deltaClass}">${deltaSign}${split.deltaSec.toFixed(2)}s</td>
        <td>${split.effortPct}%</td>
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

  els.customSplitsEditor.querySelectorAll('.custom-delta-slider').forEach((slider) => {
    slider.addEventListener('input', () => {
      const idx = parseInt(slider.dataset.idx, 10);
      const val = parseFloat(slider.value);
      customDeltas[idx] = val;
      const lbl = document.getElementById(`custom-val-${idx}`);
      if (lbl) lbl.textContent = `${val > 0 ? '+' : ''}${val.toFixed(1)}%`;

      activePreset = 'custom';
      els.whatifPresets.querySelectorAll('.chip-btn').forEach((b) => b.classList.remove('active'));
      updateScenarioLab();
    });
  });
}

function renderScenarioSummaryCards(comp) {
  const deltaC = comp.simC.summary.deltaVsTargetSec;
  const deltaCText = Math.abs(deltaC) < 0.01
    ? 'Pari ad A'
    : `${deltaC > 0 ? '+' : ''}${deltaC.toFixed(2)}s vs A`;

  els.scenarioSummaryCards.innerHTML = `
    <div class="scen-kpi-card card-a">
      <div class="scen-card-head"><span>${comp.simA.label}</span></div>
      <div class="scen-card-time">${comp.simA.summary.totalTimeFormatted}</div>
      <div class="scen-card-sub">Passo ${comp.simA.summary.avgPaceFormatted}</div>
    </div>

    <div class="scen-kpi-card card-b">
      <div class="scen-card-head"><span>${comp.simB.label}</span></div>
      <div class="scen-card-time">${comp.simB.summary.totalTimeFormatted}</div>
      <div class="scen-card-sub">Passo ${comp.simB.summary.avgPaceFormatted}</div>
    </div>

    <div class="scen-kpi-card card-c">
      <div class="scen-card-head"><span>${comp.simC.label}</span></div>
      <div class="scen-card-time">${comp.simC.summary.totalTimeFormatted}</div>
      <div class="scen-card-sub">${deltaCText} · ${comp.simC.summary.avgPaceFormatted}</div>
    </div>
  `;
}

function renderScenarioCompareTable(rows) {
  els.scenarioCompareTableBody.innerHTML = rows.map((r) => {
    const formatDiff = (sec) => {
      if (Math.abs(sec) < 0.01) return `<span class="delta-neutral">0.00s</span>`;
      const cls = sec < 0 ? 'delta-fast' : 'delta-slow';
      return `<span class="${cls}">${sec > 0 ? '+' : ''}${sec.toFixed(2)}s</span>`;
    };

    return `
      <tr>
        <td><strong>${r.label}</strong></td>
        <td>${r.a.paceFormatted} <span class="hint-inline">(${formatTime(r.a.cumulativeTime)})</span></td>
        <td>${r.b.paceFormatted} <span class="hint-inline">(${formatTime(r.b.cumulativeTime)})</span></td>
        <td>${formatDiff(r.diffCumBvsA)}</td>
        <td>${r.c.paceFormatted} <span class="hint-inline">(${formatTime(r.c.cumulativeTime)})</span></td>
        <td>${formatDiff(r.diffCumCvsA)}</td>
      </tr>
    `;
  }).join('');
}

function updateScenarioLab() {
  const baseConfig = getCurrentConfig();
  const refSim = runSimulation({ ...baseConfig, strategy: 'constant', intensityPct: 0 });
  els.scenRaceRef.textContent = `${baseConfig.distanceMeters}m · ${formatTime(refSim.summary.totalTimeSec)}`;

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

function updateUI() {
  const config = getCurrentConfig();
  const meta = STRATEGY_META[config.strategy] || STRATEGY_META.constant;

  els.timeInputLabel.textContent = config.paceMode === 'course_adjusted'
    ? 'Tempo Base (mm:ss.cc)'
    : 'Tempo Obiettivo (mm:ss.cc)';

  updateRangeFill();
  els.intensityVal.textContent = `${config.intensityPct}%`;
  els.strategyDesc.textContent = meta.description;
  els.intensityGroup.style.opacity = meta.hasIntensity ? '1' : '0.45';
  els.strategyIntensity.disabled = !meta.hasIntensity;

  const result = runSimulation(config);
  const refResult = runSimulation({ ...config, strategy: 'constant', intensityPct: 0 });

  trackAnim.activeResult = result;
  trackAnim.refResult = refResult;
  els.trackSimSubtitle.textContent = `Blu: ${meta.name} · Arancio: Ritmo Costante`;
  renderRealisticTrackFrame();

  els.courseLapsInfo.textContent = `${result.course.lapsCount} giri`;
  const signImp = result.course.courseImpactPct > 0 ? '+' : '';
  els.courseImpactInfo.textContent = `${signImp}${result.course.courseImpactPct}%`;
  els.courseSurfaceHint.textContent = result.course.surfaceHint;

  const secPer100 = (result.summary.totalTimeSec / config.distanceMeters) * 100;
  els.targetPacePreview.textContent = `Passo medio ${result.summary.avgPaceFormatted} · ${secPer100.toFixed(2)}s / 100m`;

  els.kpiTotalTime.textContent = result.summary.totalTimeFormatted;
  els.kpiAvgPace.textContent = result.summary.avgPaceFormatted;
  els.kpiAvgSpeed.textContent = `${result.summary.avgSpeedKmh.toFixed(2)} km/h`;
  els.kpiHalfSplits.textContent = `${result.summary.firstHalfFormatted} / ${result.summary.secondHalfFormatted}`;

  els.chartStrategyPill.textContent = meta.name;
  els.tableSummary.textContent = `${result.splits.length} tratti · ${result.course.surfaceName}`;

  updateStrategyAdvisor(config);
  renderSplitsTable(result.splits);
  renderPaceChart('paceChart', result.splits, result.summary.avgPaceSecPerKm);
  syncCustomSplitsEditor(result.splits);
  updateScenarioLab();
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
  els.targetMin.value = Math.floor(totalCs / 6000);
  els.targetSec.value = Math.floor((totalCs % 6000) / 100);
  els.targetCs.value = totalCs % 100;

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
  els.navBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName));
  updateNavIndicator();

  els.tabBuilder.classList.toggle('hidden', tabName !== 'builder');
  els.tabScenario.classList.toggle('hidden', tabName !== 'scenario');
  els.tabSaved.classList.toggle('hidden', tabName !== 'saved');

  if (tabName === 'builder') {
    renderRealisticTrackFrame();
    const paceSpec = nativeChartState.get('paceChart');
    if (paceSpec) drawNativeLineChart('paceChart', paceSpec);
  }
  if (tabName === 'scenario') {
    updateScenarioLab();
    const scenSpec = nativeChartState.get('scenarioChart');
    if (scenSpec) drawNativeLineChart('scenarioChart', scenSpec);
  }
  if (tabName === 'saved') {
    renderSavedList();
  }
}

function renderSavedList() {
  const list = getSavedSimulations();
  updateSavedBadge();

  if (list.length === 0) {
    els.savedList.innerHTML = `<p class="hint">Nessuna simulazione salvata.</p>`;
    return;
  }

  els.savedList.innerHTML = list.map((item) => `
    <div class="saved-card" data-id="${item.id}">
      <div class="saved-card-header">
        <h4>${item.name}</h4>
        <span class="badge-val">${item.distanceMeters}m</span>
      </div>
      <div class="saved-meta">
        ${formatTime(item.targetTimeSec)} · ${STRATEGY_META[item.strategy]?.name || item.strategy}
      </div>
      <div class="saved-meta">${item.createdAt}</div>
      <div class="saved-actions">
        <button type="button" class="btn-sm btn-load" data-id="${item.id}">Carica</button>
        <button type="button" class="btn-sm btn-del" data-id="${item.id}">Elimina</button>
      </div>
    </div>
  `).join('');

  els.savedList.querySelectorAll('.btn-load').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = getSavedSimulations().find((s) => s.id === btn.dataset.id);
      if (!target) return;
      loadConfigIntoForm(target);
      switchTab('builder');
      showToast(`Caricata "${target.name}"`);
    });
  });

  els.savedList.querySelectorAll('.btn-del').forEach((btn) => {
    btn.addEventListener('click', () => {
      deleteSimulation(btn.dataset.id);
      renderSavedList();
      showToast('Eliminata');
    });
  });
}

function bindEvents() {
  els.btnApplyBestStrategy?.addEventListener('click', () => {
    if (!latestBestRecommendation) return;
    applyStrategyChoice(latestBestRecommendation.strategy, latestBestRecommendation.intensityPct);
  });

  els.advisorPriority?.addEventListener('change', () => {
    updateStrategyAdvisor(getCurrentConfig());
  });

  els.btnPlaySim?.addEventListener('click', () => {
    trackAnim.playing = !trackAnim.playing;
    trackAnim.lastFrameMs = null;
    els.btnPlaySim.textContent = trackAnim.playing ? 'Pausa' : 'Avvia';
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
    if (els.btnPlaySim) els.btnPlaySim.textContent = trackAnim.playing ? 'Pausa' : 'Avvia';
  });

  window.addEventListener('resize', () => {
    updateNavIndicator();
    renderRealisticTrackFrame();
    redrawAllNativeCharts();
  });

  els.distanceSelect?.addEventListener('change', () => {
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
  ].forEach((el) => {
    if (!el) return;
    const evt = el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(evt, () => {
      trackAnim.simTimeSec = 0;
      trackAnim.trailMain = [];
      updateUI();
    });
  });

  [
    els.scenAStrategy,
    els.scenAIntensity,
    els.scenBStrategy,
    els.scenBIntensity,
    els.scenCLockTarget
  ].forEach((el) => {
    if (!el) return;
    const evt = (el.tagName === 'SELECT' || el.type === 'checkbox') ? 'change' : 'input';
    el.addEventListener(evt, updateScenarioLab);
  });

  els.whatifPresets?.querySelectorAll('.chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      els.whatifPresets.querySelectorAll('.chip-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activePreset = btn.dataset.preset;
      const baseSplits = runSimulation(getCurrentConfig()).splits;
      customDeltas = generateWhatIfPreset(baseSplits.length, activePreset);
      syncCustomSplitsEditor(baseSplits);
      updateScenarioLab();
    });
  });

  els.btnSaveSim?.addEventListener('click', () => {
    const cfg = getCurrentConfig();
    saveSimulation(cfg);
    updateSavedBadge();

    if (saveBtnTimeout) clearTimeout(saveBtnTimeout);
    const labelEl = els.btnSaveSim.querySelector('.btn-label');
    if (labelEl) labelEl.textContent = 'Salvata';
    showToast(`"${cfg.name}" salvata`);

    saveBtnTimeout = setTimeout(() => {
      if (labelEl) labelEl.textContent = 'Salva Simulazione';
    }, 1400);
  });

  els.navBtns.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  els.btnClearAll?.addEventListener('click', () => {
    clearAllSimulations();
    renderSavedList();
    showToast('Archivio svuotato');
  });
}

function initApp() {
  bindEvents();
  updateNavIndicator();
  updateSavedBadge();
  updateUI();
  startTrackLoop();

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      renderRealisticTrackFrame();
      redrawAllNativeCharts();
    });
    if (els.trackCanvas?.parentElement) ro.observe(els.trackCanvas.parentElement);
    const paceWrap = document.getElementById('paceChart')?.parentElement;
    if (paceWrap) ro.observe(paceWrap);
    const scenWrap = document.getElementById('scenarioChart')?.parentElement;
    if (scenWrap) ro.observe(scenWrap);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
