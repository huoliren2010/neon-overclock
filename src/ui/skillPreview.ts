// 2-Second Looping Procedural 2D Canvas Dynamic Skill Previews for Upgrade Cards

interface PreviewSlot {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  targetId: string;
}

export class SkillPreviewAnimator {
  private slots: PreviewSlot[] = [];
  private rafId: number | null = null;
  private startTs = 0;

  bind(entries: Array<{ canvas: HTMLCanvasElement; targetId: string }>): void {
    this.stop();
    this.slots = [];
    for (const e of entries) {
      const ctx = e.canvas.getContext('2d');
      if (ctx) {
        this.slots.push({ canvas: e.canvas, ctx, targetId: e.targetId });
      }
    }
    if (this.slots.length === 0) return;
    this.startTs = performance.now();
    this.drawFrame(0.35);

    const loop = (now: number) => {
      const t = (((now - this.startTs) / 1000) % 2.0) / 2.0; // 0..1 every 2.0s
      this.drawFrame(t);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.slots = [];
  }

  private drawFrame(phase: number): void {
    for (const s of this.slots) {
      this.renderCardCanvas(s.ctx, s.canvas.width, s.canvas.height, s.targetId, phase);
    }
  }

  private renderCardCanvas(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    id: string,
    t: number
  ): void {
    ctx.clearRect(0, 0, w, h);

    // Deep obsidian cyber grid backdrop
    ctx.fillStyle = '#050a16';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(0, 210, 255, 0.12)';
    ctx.lineWidth = 1;
    const step = 18;
    const scroll = (t * step * 2) % step;
    for (let x = -step + scroll; x < w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 8; y < h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const cx = w * 0.34;
    const cy = h * 0.54;

    if (id.includes('glaive')) {
      this.drawGlaivePreview(ctx, w, h, cx, cy, id, t);
    } else if (id.includes('rail')) {
      this.drawRailPreview(ctx, w, h, cx, cy, id, t);
    } else if (id.includes('bits')) {
      this.drawBitsPreview(ctx, w, h, cx, cy, id, t);
    } else if (id.includes('missile')) {
      this.drawMissilePreview(ctx, w, h, cx, cy, id, t);
    } else {
      this.drawPassivePreview(ctx, w, h, id, t);
    }
  }

  private drawHeroDot(ctx: CanvasRenderingContext2D, x: number, y: number, color = '#00f0ff'): void {
    ctx.save();
    ctx.strokeStyle = '#ffc845';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawEnemyDot(ctx: CanvasRenderingContext2D, x: number, y: number, flash = false): void {
    ctx.fillStyle = flash ? '#ffffff' : '#ff1744';
    ctx.beginPath();
    ctx.arc(x, y, 4.8, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawGlaivePreview(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    cx: number,
    cy: number,
    id: string,
    t: number
  ): void {
    this.drawHeroDot(ctx, cx, cy);
    const enemies = [
      [w * 0.62, h * 0.32],
      [w * 0.68, h * 0.56],
      [w * 0.58, h * 0.76],
    ];

    if (id === 'evo_glaive_halo') {
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(t * Math.PI * 4 * (i % 2 === 0 ? 1 : -1) + i);
        ctx.scale(1, 0.55 + i * 0.14);
        ctx.strokeStyle = i === 1 ? '#80ffff' : '#00e8ff';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, 26 + i * 5, 0, Math.PI * 1.75);
        ctx.stroke();
        ctx.restore();
      }
      for (const [ex, ey] of enemies) this.drawEnemyDot(ctx, ex - 18, ey, (t * 8) % 1 < 0.3);
      return;
    }

    const swing = (t * 2) % 1;
    const hit = swing > 0.2 && swing < 0.65;
    for (const [ex, ey] of enemies) this.drawEnemyDot(ctx, ex, ey, hit);

    ctx.save();
    ctx.strokeStyle = id === 'evo_glaive_void' ? '#b8f8ff' : '#00f0ff';
    ctx.shadowColor = '#00f0ff';
    ctx.shadowBlur = 10;
    ctx.lineWidth = 6 * (1 - swing * 0.6);
    ctx.beginPath();
    ctx.arc(cx + 8, cy, 38, -0.85 + swing * 0.5, 0.85 + swing * 0.5);
    ctx.stroke();

    if (id === 'evo_glaive_void') {
      ctx.strokeStyle = '#d946ef';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx + 18, cy - 26);
      ctx.lineTo(cx + 68, cy + 26);
      ctx.moveTo(cx + 68, cy - 26);
      ctx.lineTo(cx + 18, cy + 26);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawRailPreview(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    cx: number,
    cy: number,
    id: string,
    t: number
  ): void {
    this.drawHeroDot(ctx, w * 0.16, cy, '#38f8ff');
    const nodes = [
      [w * 0.42, h * 0.28],
      [w * 0.64, h * 0.72],
      [w * 0.84, h * 0.36],
      [w * 0.74, h * 0.22],
    ];
    const pulse = 1 - ((t * 2) % 1);

    for (const [nx, ny] of nodes) this.drawEnemyDot(ctx, nx, ny, pulse > 0.55);

    ctx.save();
    if (id === 'evo_rail_lance') {
      ctx.strokeStyle = `rgba(0, 255, 224, ${0.35 + pulse * 0.6})`;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(w * 0.18, cy);
      ctx.lineTo(w * 0.92, cy);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(w * 0.18, cy);
      ctx.lineTo(w * 0.92, cy);
      ctx.stroke();
    } else {
      const color = id === 'evo_rail_web' ? '#b366ff' : '#38f8ff';
      ctx.strokeStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 8;
      ctx.lineWidth = 3.5 * pulse + 1;
      ctx.beginPath();
      ctx.moveTo(w * 0.16, cy);
      const count = id === 'evo_rail_web' ? nodes.length : 3;
      for (let i = 0; i < count; i++) {
        ctx.lineTo(nodes[i][0], nodes[i][1]);
      }
      if (id === 'evo_rail_web') ctx.lineTo(nodes[0][0], nodes[0][1]);
      ctx.stroke();
    }
    ctx.restore();
    void cx;
  }

  private drawBitsPreview(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    cx: number,
    cy: number,
    id: string,
    t: number
  ): void {
    const centerX = id === 'evo_bits_valkyrie' ? w * 0.64 : w * 0.42;
    this.drawHeroDot(ctx, w * 0.3, cy);
    if (id === 'evo_bits_valkyrie') {
      this.drawEnemyDot(ctx, centerX, cy, (t * 6) % 1 < 0.4);
    } else {
      this.drawEnemyDot(ctx, w * 0.78, h * 0.38, (t * 4) % 1 < 0.3);
    }

    const bitCount = id === 'evo_bits_valkyrie' ? 5 : 4;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < bitCount; i++) {
      const ang = t * Math.PI * 2 + (i / bitCount) * Math.PI * 2;
      const bx = centerX + Math.cos(ang) * 24;
      const by = cy + Math.sin(ang) * 18;
      pts.push([bx, by]);
      ctx.fillStyle = '#4df4ff';
      ctx.fillRect(bx - 3, by - 3, 6, 6);
    }

    if (id === 'evo_bits_tesla') {
      ctx.strokeStyle = '#70f4ff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let i = 0; i <= pts.length; i++) {
        const [px, py] = pts[i % pts.length];
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px + Math.sin(i * 9 + t * 30) * 3, py);
      }
      ctx.stroke();
    } else {
      const targetX = id === 'evo_bits_valkyrie' ? centerX : w * 0.78;
      const targetY = id === 'evo_bits_valkyrie' ? cy : h * 0.38;
      const boltT = (t * 3) % 1;
      for (const [bx, by] of pts) {
        const lx = bx + (targetX - bx) * boltT;
        const ly = by + (targetY - by) * boltT;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(lx - 2, ly - 2, 4, 4);
      }
    }
    void cx;
  }

  private drawMissilePreview(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    _cx: number,
    _cy: number,
    id: string,
    t: number
  ): void {
    const sx = w * 0.2;
    const sy = h * 0.72;
    const tx = w * 0.76;
    const ty = h * 0.72;
    this.drawHeroDot(ctx, sx, sy, '#ffa826');
    this.drawEnemyDot(ctx, tx, ty, t > 0.78);

    const count = id === 'evo_missile_apoc' ? 4 : 2;
    for (let m = 0; m < count; m++) {
      const mt = (t + m * 0.16) % 1;
      ctx.strokeStyle = 'rgba(255, 168, 38, 0.78)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let s = 0; s <= 12; s++) {
        const u = (s / 12) * mt;
        const px = sx + (tx - sx + (m - 1) * 10) * u;
        const py = sy - 4 * u * (1 - u) * (h * 0.56);
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      const headX = sx + (tx - sx + (m - 1) * 10) * mt;
      const headY = sy - 4 * mt * (1 - mt) * (h * 0.56);
      ctx.fillStyle = '#fff0b8';
      ctx.beginPath();
      ctx.arc(headX, headY, 3.2, 0, Math.PI * 2);
      ctx.fill();

      if (mt > 0.82) {
        ctx.strokeStyle = id === 'evo_missile_apoc' ? '#c084fc' : '#ffc845';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(tx + (m - 1) * 8, ty, (mt - 0.8) * 85, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  private drawPassivePreview(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    id: string,
    t: number
  ): void {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const col = id.includes('heal')
      ? '#22ff88'
      : id.includes('credit')
        ? '#f5b942'
        : '#00e8ff';

    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    const r = 16 + Math.sin(t * Math.PI * 2) * 4;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + t * Math.PI * 2;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
