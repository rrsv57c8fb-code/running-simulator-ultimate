import { computeAtomicSegments } from './strategy-engine.js';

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
  const mins = Math.floor(secPerKm / 60);
  const secs = secPerKm % 60;
  return `${mins}:${secs.toFixed(1).padStart(4, '0')} /km`;
}

export function runSimulation(config) {
  const { distanceMeters, targetTimeSec, strategy, intensityPct, splitGranularity } = config;

  const atomicSegments = computeAtomicSegments({
    distanceMeters,
    targetTimeSec,
    strategy,
    intensityPct
  });

  const avgPaceSecPerKm = (targetTimeSec / distanceMeters) * 1000;
  const avgSpeedKmh = (distanceMeters / targetTimeSec) * 3.6;

  const halfDist = distanceMeters / 2;
  let firstHalfTime = 0;

  for (const seg of atomicSegments) {
    if (seg.cumulativeDistance <= halfDist) {
      firstHalfTime += seg.segmentTime;
    } else if (seg.cumulativeDistance - seg.segmentDistance < halfDist) {
      const ratio = (halfDist - (seg.cumulativeDistance - seg.segmentDistance)) / seg.segmentDistance;
      firstHalfTime += seg.segmentTime * ratio;
    }
  }
  const secondHalfTime = targetTimeSec - firstHalfTime;

  const aggregatedSplits = [];
  const stepsPerSplit = Math.max(1, Math.round(splitGranularity / 100));

  for (let i = 0; i < atomicSegments.length; i += stepsPerSplit) {
    const chunk = atomicSegments.slice(i, i + stepsPerSplit);
    const startDist = chunk[0].cumulativeDistance - chunk[0].segmentDistance;
    const endDist = chunk[chunk.length - 1].cumulativeDistance;
    const chunkDist = endDist - startDist;
    const chunkTime = chunk.reduce((acc, s) => acc + s.segmentTime, 0);
    const cumTime = chunk[chunk.length - 1].cumulativeTime;

    const paceSecPerKm = (chunkTime / chunkDist) * 1000;
    const speedKmh = (chunkDist / chunkTime) * 3.6;
    const targetChunkTime = (chunkDist / distanceMeters) * targetTimeSec;
    const deltaSec = chunkTime - targetChunkTime;
    const avgEffort = Math.round(chunk.reduce((acc, s) => acc + s.effortPct, 0) / chunk.length);

    aggregatedSplits.push({
      label: `${startDist}–${endDist}m`,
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
    config,
    summary: {
      totalTimeSec: targetTimeSec,
      totalTimeFormatted: formatTime(targetTimeSec),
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
