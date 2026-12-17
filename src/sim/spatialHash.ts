export class SpatialHashGrid {
  private readonly invCellSize: number;
  private readonly buckets = new Map<number, number[]>();
  private readonly usedKeys: number[] = [];
  private readonly entryX: Float32Array;
  private readonly entryZ: Float32Array;
  private readonly entryR: Float32Array;

  constructor(cellSize = 3.0, maxEntities = 2048) {
    this.invCellSize = 1.0 / cellSize;
    this.entryX = new Float32Array(maxEntities);
    this.entryZ = new Float32Array(maxEntities);
    this.entryR = new Float32Array(maxEntities);
  }

  private hashCoords(cx: number, cz: number): number {
    const hx = (cx + 32768) & 0xffff;
    const hz = (cz + 32768) & 0xffff;
    return (hx << 16) | hz;
  }

  clear(): void {
    for (let i = 0; i < this.usedKeys.length; i++) {
      const b = this.buckets.get(this.usedKeys[i]);
      if (b) b.length = 0;
    }
    this.usedKeys.length = 0;
  }

  insert(poolIndex: number, x: number, z: number, radius: number): void {
    this.entryX[poolIndex] = x;
    this.entryZ[poolIndex] = z;
    this.entryR[poolIndex] = radius;

    const cx = Math.floor(x * this.invCellSize);
    const cz = Math.floor(z * this.invCellSize);
    const key = this.hashCoords(cx, cz);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = [];
      this.buckets.set(key, bucket);
    }
    if (bucket.length === 0) {
      this.usedKeys.push(key);
    }
    bucket.push(poolIndex);
  }

  queryRadius(x: number, z: number, radius: number, outPoolIndices: number[], maxEntityRadius = 2.6): number {
    outPoolIndices.length = 0;
    const reach = radius + maxEntityRadius;
    const minCx = Math.floor((x - reach) * this.invCellSize);
    const maxCx = Math.floor((x + reach) * this.invCellSize);
    const minCz = Math.floor((z - reach) * this.invCellSize);
    const maxCz = Math.floor((z + reach) * this.invCellSize);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.buckets.get(this.hashCoords(cx, cz));
        if (!bucket || bucket.length === 0) continue;
        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          const dx = this.entryX[idx] - x;
          const dz = this.entryZ[idx] - z;
          const sumR = radius + this.entryR[idx];
          if (dx * dx + dz * dz <= sumR * sumR) {
            outPoolIndices.push(idx);
          }
        }
      }
    }
    return outPoolIndices.length;
  }

  findNearest(
    x: number,
    z: number,
    maxRange: number,
    excludePoolIndices?: ReadonlySet<number>
  ): number {
    const reach = maxRange + 2.6;
    const minCx = Math.floor((x - reach) * this.invCellSize);
    const maxCx = Math.floor((x + reach) * this.invCellSize);
    const minCz = Math.floor((z - reach) * this.invCellSize);
    const maxCz = Math.floor((z + reach) * this.invCellSize);

    let bestIdx = -1;
    let bestDistSq = maxRange * maxRange;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.buckets.get(this.hashCoords(cx, cz));
        if (!bucket || bucket.length === 0) continue;
        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          if (excludePoolIndices && excludePoolIndices.has(idx)) continue;
          const dx = this.entryX[idx] - x;
          const dz = this.entryZ[idx] - z;
          const d2 = dx * dx + dz * dz;
          if (d2 <= bestDistSq) {
            bestDistSq = d2;
            bestIdx = idx;
          }
        }
      }
    }
    return bestIdx;
  }
}
