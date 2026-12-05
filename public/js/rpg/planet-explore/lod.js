// HITO 3 - level-of-detail policy for streamed terrain chunks.
//
// Two levels only: full resolution near the player, 2x-subsampled far away.
// Thresholds are in chunk units (Chebyshev distance from the player chunk),
// so they stay resolution-independent. Hysteresis is intentionally left out:
// chunk meshes are cheap to rebuild and popping is masked by skirts
// (see chunks.js). Revisit if shimmer appears in playtesting.
//
// Zero dependencies on purpose: unit-testable in Node.
export const LOD_NEAR = 0; // full resolution
export const LOD_FAR = 1; // 2x subsample
export const LOD0_DIST = 1; // Chebyshev distance <= this => LOD_NEAR
export const LOD_SUBSAMPLE = 2; // grid step for LOD_FAR

/** LOD level (0|1) for a chunk at Chebyshev distance d from the player. */
export function lodForDistance(d) {
  return d <= LOD0_DIST ? LOD_NEAR : LOD_FAR;
}

/** Grid step (1|2) for an LOD level. */
export const stepForLod = lod => (lod === LOD_NEAR ? 1 : LOD_SUBSAMPLE);
