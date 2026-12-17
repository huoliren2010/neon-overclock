import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export interface CyberSceneOptions {
  canvas: HTMLCanvasElement;
  lowPerf?: boolean;
}

export class CyberScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly composer: EffectComposer;
  readonly bloomPass: UnrealBloomPass;
  private envTexture: THREE.Texture | null = null;

  // Stage-B closer 2.5D tactical framing: height = 20.5m, zOffset = +16.2m (~51.7° pitch)
  private readonly camPos = new THREE.Vector3(0, 20.5, 16.2);
  private readonly camLookAt = new THREE.Vector3(0, 0, 0);
  private currentFov = 38;
  private shakeStrength = 0;
  private shakePhase = 0;
  private lowPerf = false;
  private screenShakeEnabled = true;
  private showcaseMode = false;

  constructor(opts: CyberSceneOptions) {
    this.lowPerf = Boolean(opts.lowPerf);

    this.renderer = new THREE.WebGLRenderer({
      canvas: opts.canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });

    const maxDpr = this.lowPerf ? 1.25 : 2.0;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const width = Math.max(1, opts.canvas.clientWidth || window.innerWidth || 1280);
    const height = Math.max(1, opts.canvas.clientHeight || window.innerHeight || 720);

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setClearColor(0x040710, 1);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x040710);
    this.scene.fog = new THREE.FogExp2(0x040710, 0.0132);

    // Studio IBL environment so dark charcoal-titanium & obsidian mecha bevels gleam crisply
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0x5b95dc, 0x080c18, 0.92);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xd8eeff, 1.55);
    keyLight.position.set(14, 26, 16);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x4072ff, 0.9);
    rimLight.position.set(-16, 14, -18);
    this.scene.add(rimLight);

    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.5, 220);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLookAt);

    const isWebGL2 = this.renderer.capabilities.isWebGL2;
    const bloomScale = this.lowPerf ? 0.75 : 1.0;
    const rtType = isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const hdrTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(width * dpr)),
      Math.max(1, Math.floor(height * dpr)),
      {
        type: rtType,
        samples: isWebGL2 && !this.lowPerf ? 4 : 0,
      }
    );

    this.composer = new EffectComposer(this.renderer, hdrTarget);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);

    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(
        Math.max(1, Math.floor(width * bloomScale)),
        Math.max(1, Math.floor(height * bloomScale))
      ),
      0.56,
      0.3,
      0.9
    );
    this.composer.addPass(this.bloomPass);

    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);

    this.renderer.info.autoReset = false;
  }

  setScreenShakeEnabled(enabled: boolean): void {
    this.screenShakeEnabled = enabled;
    if (!enabled) this.shakeStrength = 0;
  }

  isScreenShakeEnabled(): boolean {
    return this.screenShakeEnabled;
  }

  setShowcaseMode(enabled: boolean): void {
    this.showcaseMode = enabled;
  }

  addShake(amount: number): void {
    if (!this.screenShakeEnabled) return;
    this.shakeStrength = Math.min(0.85, Math.max(this.shakeStrength, amount));
  }

  updateCamera(
    dt: number,
    heroX: number,
    heroZ: number,
    heroVx: number,
    heroVz: number,
    isDashing: boolean,
    isBulletTime: boolean
  ): void {
    if (this.showcaseMode) {
      // Dramatic 3D panoramic mecha showcase for Title / Character Select
      const isDesktopWide = this.camera.aspect >= 1.1;
      const targetFov = 35.0;
      this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 10);
      if (Math.abs(this.camera.fov - this.currentFov) > 0.01) {
        this.camera.fov = this.currentFov;
        this.camera.updateProjectionMatrix();
      }
      // Shift lookAt slightly left on wide desktop so the 3D Sculta mecha stands prominently center-right!
      const offsetX = isDesktopWide ? -1.45 : 0.0;
      this.camLookAt.set(heroX + offsetX, 1.05, heroZ);
      this.camPos.set(heroX + offsetX + 0.55, 4.15, heroZ + 6.9);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLookAt);
      return;
    }

    // Active 2.5D combat framing (height = 20.5m, zOffset = +16.2m)
    const targetFov = isDashing ? 40.0 : isBulletTime ? 36.8 : 38.0;
    this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 12);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.01) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    const leadX = heroVx * 0.09;
    const leadZ = heroVz * 0.09;
    const desiredLookX = heroX + leadX;
    const desiredLookZ = heroZ + leadZ;

    const spring = Math.min(1, dt * 14.5);
    this.camLookAt.x += (desiredLookX - this.camLookAt.x) * spring;
    this.camLookAt.y = 0;
    this.camLookAt.z += (desiredLookZ - this.camLookAt.z) * spring;

    let shakeX = 0;
    let shakeZ = 0;
    if (this.screenShakeEnabled && this.shakeStrength > 0.002) {
      this.shakePhase += dt * 48;
      shakeX = Math.sin(this.shakePhase * 1.7) * this.shakeStrength;
      shakeZ = Math.cos(this.shakePhase * 2.3) * this.shakeStrength;
      this.shakeStrength = Math.max(0, this.shakeStrength - dt * 2.8);
    }

    this.camPos.set(
      this.camLookAt.x + shakeX,
      20.5,
      this.camLookAt.z + 16.2 + shakeZ
    );

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLookAt.x, 0, this.camLookAt.z);
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const maxDpr = this.lowPerf ? 1.25 : 2.0;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
  }

  render(): void {
    this.renderer.info.reset();
    this.composer.render();
  }

  dispose(): void {
    this.composer.dispose();
    if (this.envTexture) {
      this.envTexture.dispose();
    }
    this.renderer.dispose();
  }
}
