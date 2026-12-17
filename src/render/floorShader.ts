import * as THREE from 'three';

export const MAX_FLOOR_PULSES = 16;

interface PulseSlot {
  active: boolean;
  x: number;
  z: number;
  currentRadius: number;
  maxRadius: number;
  strength: number;
  elapsed: number;
  duration: number;
  color: THREE.Color;
}

export class CyberFloor {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly pulses: PulseSlot[] = [];
  private readonly pulsePosRadius: THREE.Vector4[] = [];
  private readonly pulseColStrength: THREE.Vector4[] = [];
  private nextSlot = 0;

  constructor() {
    for (let i = 0; i < MAX_FLOOR_PULSES; i++) {
      this.pulses.push({
        active: false,
        x: 0,
        z: 0,
        currentRadius: 0,
        maxRadius: 10,
        strength: 0,
        elapsed: 0,
        duration: 0.8,
        color: new THREE.Color(0x00f0ff),
      });
      this.pulsePosRadius.push(new THREE.Vector4(0, 0, 0, 1));
      this.pulseColStrength.push(new THREE.Vector4(0, 0, 0, 0));
    }

    const geometry = new THREE.PlaneGeometry(180, 180, 1, 1);
    geometry.rotateX(-Math.PI / 2);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uFocusPos: { value: new THREE.Vector2(0, 0) },
        uPulsePosRadius: { value: this.pulsePosRadius },
        uPulseColStrength: { value: this.pulseColStrength },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec3 vWorldPos;
        uniform float uTime;
        uniform vec2 uFocusPos;
        uniform vec4 uPulsePosRadius[${MAX_FLOOR_PULSES}];
        uniform vec4 uPulseColStrength[${MAX_FLOOR_PULSES}];

        // Distance to hexagonal cell edge (NaN-safe)
        float hexEdgeDist(vec2 p) {
          const vec2 s = vec2(1.0, 1.7320508);
          vec4 hC = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
          vec4 h = vec4(p - hC.xy * s, p - (hC.zw + 0.5) * s);
          vec2 nearest = dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw;
          nearest = abs(nearest);
          float d = max(dot(nearest, s * 0.5), nearest.x);
          return abs(0.5 - d);
        }

        // Orthogonal cyber PCB trace grid
        float circuitGrid(vec2 p, float scale, float thickness) {
          vec2 g = abs(fract(p * scale - 0.5) - 0.5) / max(0.0001, scale);
          float line = min(g.x, g.y);
          return 1.0 - smoothstep(0.0, thickness, line);
        }

        void main() {
          vec2 wp = vWorldPos.xz;
          float distFromHero = length(wp - uFocusPos);
          float horizonFade = 1.0 - smoothstep(26.0, 72.0, distFromHero);

          // Deep obsidian cyber base (< 0.05 albedo so floor never washes bloom)
          vec3 baseCol = vec3(0.014, 0.024, 0.052);

          // Subtle hex micro-weave
          float hexD = hexEdgeDist(wp * 0.55);
          float hexLine = 1.0 - smoothstep(0.0, 0.032, hexD);

          // Secondary 2m PCB grid & Primary 8m sector bus lines
          float subGrid = circuitGrid(wp, 0.5, 0.032);
          float mainBus = circuitGrid(wp, 0.125, 0.055);

          // Traveling data packets along main bus lines
          float packetX = sin(wp.x * 1.4 - uTime * 4.2) * 0.5 + 0.5;
          float packetZ = cos(wp.y * 1.4 + uTime * 3.6) * 0.5 + 0.5;
          float dataFlow = mainBus * (0.45 + 0.55 * max(packetX * packetX, packetZ * packetZ));

          vec3 gridCol =
            vec3(0.02, 0.075, 0.14) * subGrid * 0.55 +
            vec3(0.02, 0.09, 0.17) * hexLine * 0.48 +
            vec3(0.04, 0.34, 0.52) * dataFlow * 0.85;

          // Accumulate reactive gameplay energy ripples strictly along circuit traces (keeps obsidian cells dark!)
          vec3 pulseAccum = vec3(0.0);
          float circuitMask = clamp(hexLine * 0.65 + subGrid * 0.55 + mainBus * 1.1, 0.03, 1.25);

          for (int i = 0; i < ${MAX_FLOOR_PULSES}; i++) {
            float strength = uPulseColStrength[i].w;
            if (strength > 0.001) {
              vec2 center = uPulsePosRadius[i].xy;
              float curR = uPulsePosRadius[i].z;
              float maxR = max(0.5, uPulsePosRadius[i].w);
              float d = length(wp - center);

              // Sharp expanding wavefront + subtle inner energized circuit glow
              float ringBand = 1.0 - smoothstep(0.0, 1.05, abs(d - curR));
              float innerGlow = (1.0 - smoothstep(0.0, curR + 0.5, d)) * 0.16;
              float radialAtten = 1.0 - smoothstep(0.0, maxR * 1.1, d);

              float wave = (ringBand * 1.15 + innerGlow) * radialAtten * strength;
              pulseAccum += uPulseColStrength[i].rgb * wave * circuitMask;
            }
          }

          vec3 finalCol = baseCol + (gridCol + min(pulseAccum, vec3(1.35))) * horizonFade;
          gl_FragColor = vec4(finalCol, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.position.y = 0;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
  }

  pushPulse(x: number, z: number, maxRadius: number, strength: number, colorHex: number): void {
    const slot = this.pulses[this.nextSlot];
    this.nextSlot = (this.nextSlot + 1) % MAX_FLOOR_PULSES;

    slot.active = true;
    slot.x = x;
    slot.z = z;
    slot.currentRadius = 0.4;
    slot.maxRadius = Math.max(2.0, maxRadius);
    slot.strength = Math.min(2.4, strength);
    slot.elapsed = 0;
    slot.duration = Math.min(1.35, 0.48 + maxRadius * 0.038);
    slot.color.setHex(colorHex);
  }

  reset(): void {
    for (let i = 0; i < MAX_FLOOR_PULSES; i++) {
      this.pulses[i].active = false;
      this.pulseColStrength[i].set(0, 0, 0, 0);
    }
    this.nextSlot = 0;
  }

  update(dt: number, elapsed: number, focusX: number, focusZ: number): void {
    // Keep plane centered near hero snapped to 8m bus period so infinite movement never runs off floor
    this.mesh.position.x = Math.round(focusX / 8) * 8;
    this.mesh.position.z = Math.round(focusZ / 8) * 8;

    this.material.uniforms.uTime.value = elapsed;
    (this.material.uniforms.uFocusPos.value as THREE.Vector2).set(focusX, focusZ);

    for (let i = 0; i < MAX_FLOOR_PULSES; i++) {
      const p = this.pulses[i];
      if (!p.active) {
        this.pulseColStrength[i].w = 0;
        continue;
      }
      p.elapsed += dt;
      const t = Math.min(1, p.elapsed / p.duration);
      // Ease-out expansion
      const ease = 1 - (1 - t) * (1 - t);
      p.currentRadius = 0.35 + (p.maxRadius - 0.35) * ease;
      const fade = (1 - t) * p.strength;

      this.pulsePosRadius[i].set(p.x, p.z, p.currentRadius, p.maxRadius);
      // Controlled HDR pulse intensity so floor traces glow crisply without washing out hero
      this.pulseColStrength[i].set(p.color.r * 1.05, p.color.g * 1.05, p.color.b * 1.05, fade);

      if (t >= 1) {
        p.active = false;
        this.pulseColStrength[i].w = 0;
      }
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
