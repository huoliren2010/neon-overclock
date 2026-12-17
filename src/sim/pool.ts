export interface Poolable {
  active: boolean;
  poolIndex: number;
}

export class ObjectPool<T extends Poolable> {
  readonly items: T[] = [];
  readonly activeIndices: number[] = [];
  private readonly freeIndices: number[] = [];
  private readonly factory: (poolIndex: number) => T;
  private readonly resetter: (item: T) => void;
  private readonly maxCapacity: number;

  constructor(
    initialCapacity: number,
    maxCapacity: number,
    factory: (poolIndex: number) => T,
    resetter: (item: T) => void
  ) {
    this.factory = factory;
    this.resetter = resetter;
    this.maxCapacity = maxCapacity;
    for (let i = 0; i < initialCapacity; i++) {
      const item = factory(i);
      item.active = false;
      item.poolIndex = i;
      resetter(item);
      this.items.push(item);
    }
    for (let i = initialCapacity - 1; i >= 0; i--) {
      this.freeIndices.push(i);
    }
  }

  alloc(): T | null {
    let idx: number;
    if (this.freeIndices.length > 0) {
      idx = this.freeIndices.pop()!;
    } else if (this.items.length < this.maxCapacity) {
      idx = this.items.length;
      const created = this.factory(idx);
      created.poolIndex = idx;
      this.items.push(created);
    } else {
      return null;
    }

    const item = this.items[idx];
    this.resetter(item);
    item.active = true;
    item.poolIndex = idx;
    this.activeIndices.push(idx);
    return item;
  }

  releaseAtActiveListPos(activeListPos: number): void {
    const poolIdx = this.activeIndices[activeListPos];
    const item = this.items[poolIdx];
    if (!item.active) return;
    this.resetter(item);
    item.active = false;

    const last = this.activeIndices.pop()!;
    if (activeListPos < this.activeIndices.length) {
      this.activeIndices[activeListPos] = last;
    }
    this.freeIndices.push(poolIdx);
  }

  release(item: T): void {
    if (!item.active) return;
    const pos = this.activeIndices.indexOf(item.poolIndex);
    if (pos !== -1) {
      this.releaseAtActiveListPos(pos);
    } else {
      this.resetter(item);
      item.active = false;
    }
  }

  resetAll(): void {
    this.activeIndices.length = 0;
    this.freeIndices.length = 0;
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      this.resetter(item);
      item.active = false;
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      this.freeIndices.push(i);
    }
  }

  get activeCount(): number {
    return this.activeIndices.length;
  }
}
