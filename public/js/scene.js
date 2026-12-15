import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SCATTER_ACTIVE_MS, ZOOM_MAX, ZOOM_MIN } from './constants.js';

const TAU = Math.PI * 2;

const TREE_HEIGHT = 24;
const TREE_RADIUS = 11.2;
const STAR_Y = 13.65;
const ORNAMENT_COUNT = 1900;
const AUTO_YAW_SPEED = 0.18;
const BASE_CAMERA_Z = 52;
const MIN_TREE_HALF_WIDTH = 15.4;
const SCATTER_OUT = 0.68;
const SCATTER_HOLD = 1.24;
const SCATTER_BACK = 0.88;
const SCATTER_DELAY_MAX = 0.28;
const SNOW_WRAP_HEIGHT = 62;
const SNOW_MIN_Y = -31;

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function easeInOutCubic(value) {
  return value < 0.5 ? 4 * value * value * value : 1 - Math.pow(-2 * value + 2, 3) / 2;
}

function makeSoftTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.28, 'rgba(255,255,255,0.82)');
  gradient.addColorStop(0.58, 'rgba(255,255,255,0.27)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeStarGeometry(outerRadius, innerRadius, depth) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = Math.PI / 2 + (i * Math.PI) / 5;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps: 1,
    curveSegments: 1,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.14,
    bevelSegments: 2,
  });
  geometry.center();
  return geometry;
}

function colorFromHsl(h, s, l) {
  return new THREE.Color().setHSL(h, s, l, THREE.SRGBColorSpace);
}

function pickGold(random) {
  return colorFromHsl(0.095 + random() * 0.045, 0.74 + random() * 0.22, 0.46 + random() * 0.18);
}

function pickRed(random) {
  return colorFromHsl(0.985 + random() * 0.025, 0.72 + random() * 0.22, 0.32 + random() * 0.16);
}

function pickGreen(random) {
  return colorFromHsl(0.34 + random() * 0.07, 0.45 + random() * 0.28, 0.11 + random() * 0.16);
}

function createOrnamentData(random) {
  return {
    position: new THREE.Vector3(),
    scatter: new THREE.Vector3(),
    rotation: new THREE.Euler(),
    spin: new THREE.Vector3(),
    scale: 1,
    delay: random() * SCATTER_DELAY_MAX,
    phase: random() * TAU,
    color: null,
    restMatrix: new THREE.Matrix4(),
  };
}

function generateOrnaments(random) {
  const boxGeometry = new THREE.BoxGeometry(0.55, 0.55, 0.55);
  const sphereGeometry = new THREE.SphereGeometry(0.5, 22, 16);

  const greenMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.62,
    metalness: 0.14,
    envMapIntensity: 0.58,
    emissive: 0x001509,
    emissiveIntensity: 0.32,
  });
  const goldMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.17,
    metalness: 1.0,
    envMapIntensity: 1.12,
    emissive: 0x281300,
    emissiveIntensity: 0.2,
  });
  const redMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.17,
    metalness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.1,
    envMapIntensity: 0.8,
    emissive: 0x240000,
    emissiveIntensity: 0.14,
  });

  const types = [
    {
      geometry: boxGeometry,
      material: greenMaterial,
      weight: 0.4,
      color: pickGreen,
    },
    {
      geometry: boxGeometry,
      material: goldMaterial,
      weight: 0.3,
      color: pickGold,
    },
    {
      geometry: sphereGeometry,
      material: goldMaterial,
      weight: 0.2,
      color: pickGold,
    },
    {
      geometry: sphereGeometry,
      material: redMaterial,
      weight: 0.1,
      color: pickRed,
    },
  ];

  for (const type of types) {
    type.items = [];
  }

  for (let i = 0; i < ORNAMENT_COUNT; i += 1) {
    let pick = random();
    let type = types[0];
    for (const candidate of types) {
      pick -= candidate.weight;
      if (pick <= 0) {
        type = candidate;
        break;
      }
    }

    const item = createOrnamentData(random);

    const t = Math.pow(random(), 1.38);
    const y = -TREE_HEIGHT / 2 + t * TREE_HEIGHT;
    const radiusLimit = TREE_RADIUS * (1 - t);
    const radius = radiusLimit * (0.15 + 0.85 * Math.sqrt(random()));
    const angle = t * Math.PI * 31 * 2 + random() * TAU;
    item.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);

    const scatterRadius = 11 + random() * 19;
    const theta = random() * TAU;
    const phi = Math.acos(2 * random() - 1);
    item.scatter.set(
      scatterRadius * Math.sin(phi) * Math.cos(theta) * 1.2,
      scatterRadius * Math.cos(phi) * 0.88 - 1.4,
      scatterRadius * Math.sin(phi) * Math.sin(theta),
    );

    item.rotation.set(random() * TAU, random() * TAU, random() * TAU);
    item.spin.set((random() - 0.5) * 7.5, (random() - 0.5) * 7.5, (random() - 0.5) * 7.5);
    item.scale = 0.38 + Math.pow(random(), 1.2) * 0.62;
    item.color = type.color(random);

    const identity = new THREE.Quaternion().setFromEuler(item.rotation);
    item.restMatrix.compose(item.position, identity, new THREE.Vector3(item.scale, item.scale, item.scale));
    type.items.push(item);
  }

  const groups = [];
  for (const type of types) {
    if (!type.items.length) continue;
    const mesh = new THREE.InstancedMesh(type.geometry, type.material, type.items.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    for (let i = 0; i < type.items.length; i += 1) {
      const item = type.items[i];
      mesh.setMatrixAt(i, item.restMatrix);
      mesh.setColorAt(i, item.color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    groups.push({ mesh, items: type.items });
  }

  return groups;
}

function createSnowLayer({ count, size, opacity, seed, minZ, maxZ }) {
  const random = mulberry32(seed);
  const positions = new Float32Array(count * 3);
  const base = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  const phases = new Float32Array(count);
  const sways = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    const x = (random() - 0.5) * 124;
    const y = SNOW_MIN_Y + random() * SNOW_WRAP_HEIGHT;
    const z = minZ + random() * (maxZ - minZ);
    base[i * 3] = x;
    base[i * 3 + 1] = y;
    base[i * 3 + 2] = z;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    speeds[i] = 0.75 + random() * 1.55;
    phases[i] = random() * TAU;
    sways[i] = 0.16 + random() * 0.62;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: 0xffffff,
    map: makeSoftTexture(),
    size,
    transparent: true,
    opacity,
    sizeAttenuation: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    fog: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 4;
  return { points, positions, base, speeds, phases, sways, count };
}

export class ChristmasTreeScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x02040c, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x02040c);
    this.scene.fog = new THREE.FogExp2(0x02040c, 0.0035);

    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 260);
    this.camera.position.set(0, 2.2, 52);
    this.camera.lookAt(0, 0.9, 0);

    this.mode = 'full';
    this.width = 1;
    this.height = 1;
    this.pixelRatio = 1;
    this.userZoom = 1;
    this.fitZ = BASE_CAMERA_Z;

    this._tempPosition = new THREE.Vector3();
    this._tempEuler = new THREE.Euler();
    this._tempQuaternion = new THREE.Quaternion();
    this._tempScale = new THREE.Vector3();
    this._tempMatrix = new THREE.Matrix4();

    this._setupEnvironment();
    this._setupLights();
    this._setupTree();
    this._setupSnow();

    const renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.44, 0.82);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this._scatterLastStart = null;
    this._scatterWasActive = false;
  }

  _setupEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const environmentScene = new RoomEnvironment();
    const environment = pmrem.fromScene(environmentScene, 0.04);
    this.scene.environment = environment.texture;
    environmentScene.dispose?.();
    pmrem.dispose();
  }

  _setupLights() {
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.36));

    const goldKey = new THREE.SpotLight(0xffd19a, 1050, 0, 0.58, 0.65, 2);
    goldKey.position.set(26, 36, 40);
    this.scene.add(goldKey);

    const blueRim = new THREE.SpotLight(0x6d86ff, 330, 0, 0.9, 0.9, 2);
    blueRim.position.set(-30, 18, -28);
    this.scene.add(blueRim);

    const fill = new THREE.DirectionalLight(0xffe6c2, 0.3);
    fill.position.set(0, 12, 60);
    this.scene.add(fill);
  }

  _setupTree() {
    this.treeGroup = new THREE.Group();
    this.scene.add(this.treeGroup);

    const random = mulberry32(0x5eedc0de);
    this.ornamentGroups = generateOrnaments(random);
    for (const group of this.ornamentGroups) {
      this.treeGroup.add(group.mesh);
    }

    const starGeometry = makeStarGeometry(1.5, 0.64, 0.34);
    const starMaterial = new THREE.MeshStandardMaterial({
      color: 0xffd36a,
      metalness: 1.0,
      roughness: 0.13,
      envMapIntensity: 1.15,
      emissive: 0xff9e1a,
      emissiveIntensity: 0.8,
    });
    const starGroup = new THREE.Group();
    const starA = new THREE.Mesh(starGeometry, starMaterial);
    const starB = new THREE.Mesh(starGeometry, starMaterial);
    starB.rotation.y = Math.PI / 2;
    starGroup.add(starA, starB);
    starGroup.position.y = STAR_Y;
    this.star = starGroup;
    this.treeGroup.add(starGroup);

    const glowMaterial = new THREE.SpriteMaterial({
      map: makeSoftTexture(),
      color: 0xffd489,
      transparent: true,
      opacity: 0.09,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    const glow = new THREE.Sprite(glowMaterial);
    glow.position.set(0, 0, -0.6);
    glow.scale.set(7.2, 7.2, 1);
    starGroup.add(glow);
  }

  _setupSnow() {
    this.snowLayers = [
      createSnowLayer({ count: 1550, size: 0.16, opacity: 0.58, seed: 11, minZ: -32, maxZ: 2 }),
      createSnowLayer({ count: 900, size: 0.32, opacity: 0.72, seed: 23, minZ: -6, maxZ: 20 }),
      createSnowLayer({ count: 320, size: 0.9, opacity: 0.36, seed: 37, minZ: 14, maxZ: 28 }),
    ];
    for (const layer of this.snowLayers) {
      this.scene.add(layer.points);
    }
  }

  setMode(mode) {
    this.mode = mode === 'left' || mode === 'right' ? mode : 'full';
    this._updateProjection();
  }

  resize(width, height, pixelRatio) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.pixelRatio = Math.min(pixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(this.width, this.height);
    this._updateProjection();
  }

  _updateProjection() {
    const width = this.width;
    const height = this.height;
    const fullWidth = this.mode === 'left' || this.mode === 'right' ? width * 2 : width;
    const virtualAspect = fullWidth / height;
    // On narrow/portrait screens the tree must fit horizontally too, otherwise
    // the sides of the base get clipped. Wide screens keep the reference framing.
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov) / 2;
    const widthFitZ = MIN_TREE_HALF_WIDTH / (Math.tan(halfFov) * virtualAspect);
    this.fitZ = Math.max(BASE_CAMERA_Z, widthFitZ);
    this.camera.position.z = this.fitZ / this.userZoom;

    if (this.mode === 'left' || this.mode === 'right') {
      const offsetX = this.mode === 'left' ? 0 : width;
      this.camera.aspect = virtualAspect;
      this.camera.setViewOffset(fullWidth, height, offsetX, 0, width, height);
    } else {
      this.camera.clearViewOffset();
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }
  }

  _updateSnow(time) {
    for (const layer of this.snowLayers) {
      const { positions, base, speeds, phases, sways, count } = layer;
      for (let i = 0; i < count; i += 1) {
        const i3 = i * 3;
        const wrapped = ((base[i3 + 1] - time * speeds[i] - SNOW_MIN_Y) % SNOW_WRAP_HEIGHT + SNOW_WRAP_HEIGHT) % SNOW_WRAP_HEIGHT;
        positions[i3 + 1] = SNOW_MIN_Y + wrapped;
        positions[i3] = base[i3] + Math.sin(time * 0.22 + phases[i]) * sways[i];
      }
      layer.points.geometry.attributes.position.needsUpdate = true;
    }
  }

  _restoreOrnaments() {
    for (const group of this.ornamentGroups) {
      const { mesh, items } = group;
      for (let i = 0; i < items.length; i += 1) {
        mesh.setMatrixAt(i, items[i].restMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  _updateScatter(scatterStart, nowMs) {
    if (scatterStart == null || !Number.isFinite(scatterStart)) {
      if (this._scatterWasActive) {
        this._restoreOrnaments();
        this._scatterWasActive = false;
      }
      this._scatterLastStart = null;
      return;
    }

    const elapsed = (nowMs - scatterStart) / 1000;
    const isActive = elapsed >= 0 && elapsed < SCATTER_ACTIVE_MS / 1000;

    if (!isActive) {
      if (this._scatterWasActive) {
        this._restoreOrnaments();
        this._scatterWasActive = false;
      }
      this._scatterLastStart = scatterStart;
      return;
    }

    this._scatterWasActive = true;
    this._scatterLastStart = scatterStart;

    for (const group of this.ornamentGroups) {
      const { mesh, items } = group;
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const localElapsed = elapsed - item.delay;
        let progress = 0;
        if (localElapsed > 0) {
          if (localElapsed < SCATTER_OUT) {
            const p = localElapsed / SCATTER_OUT;
            progress = 1 - Math.pow(1 - p, 3);
          } else if (localElapsed < SCATTER_OUT + SCATTER_HOLD) {
            progress = 1;
          } else if (localElapsed < SCATTER_OUT + SCATTER_HOLD + SCATTER_BACK) {
            const p = (localElapsed - SCATTER_OUT - SCATTER_HOLD) / SCATTER_BACK;
            progress = 1 - easeInOutCubic(clamp01(p));
          } else {
            progress = 0;
          }
        }

        if (progress <= 0) {
          mesh.setMatrixAt(i, item.restMatrix);
          continue;
        }

        const scatterLift = progress;
        const driftX = Math.sin(localElapsed * 0.55 + item.phase) * 0.55 * scatterLift;
        const driftY = Math.cos(localElapsed * 0.62 + item.phase * 0.7) * 0.4 * scatterLift;
        this._tempPosition.set(
          THREE.MathUtils.lerp(item.position.x, item.scatter.x, progress) + driftX,
          THREE.MathUtils.lerp(item.position.y, item.scatter.y, progress) + driftY,
          THREE.MathUtils.lerp(item.position.z, item.scatter.z, progress),
        );
        this._tempEuler.set(
          item.rotation.x + item.spin.x * localElapsed * progress,
          item.rotation.y + item.spin.y * localElapsed * progress,
          item.rotation.z + item.spin.z * localElapsed * progress,
        );
        this._tempQuaternion.setFromEuler(this._tempEuler);
        const localScale = item.scale * (1 - 0.14 * progress);
        this._tempScale.setScalar(localScale);
        this._tempMatrix.compose(this._tempPosition, this._tempQuaternion, this._tempScale);
        mesh.setMatrixAt(i, this._tempMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  render({ time, yaw, zoom = 1, scatterStart = null, nowMs = Date.now() }) {
    const nextZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Number.isFinite(zoom) ? zoom : 1));
    if (nextZoom !== this.userZoom) {
      this.userZoom = nextZoom;
      this.camera.position.z = this.fitZ / this.userZoom;
    }
    this.treeGroup.rotation.y = time * AUTO_YAW_SPEED + (yaw || 0);
    this._updateSnow(time);
    this._updateScatter(scatterStart, nowMs);
    this.composer.render();
  }
}

export function createChristmasTreeScene(canvas) {
  return new ChristmasTreeScene(canvas);
}

