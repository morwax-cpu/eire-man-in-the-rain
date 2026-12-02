import * as THREE from 'three';

export interface RainEnvironment {
  group: THREE.Group;
  lampLight: THREE.PointLight;
  update: (
    dt: number,
    elapsed: number,
    distanceWalked: number,
    rainIntensity: number,
    rustProgress: number,
    dripAnchors: THREE.Object3D[]
  ) => void;
  spawnFootstepSplash: (x: number, z: number) => void;
  dispose: () => void;
}

// Pre-allocated scratch helpers (Zero GC in render loop)
const _dummy = new THREE.Object3D();
const _vec3 = new THREE.Vector3();
const _dropColor = new THREE.Color();
const _cleanDropColor = new THREE.Color(0x9ca0a4);
const _rustDropColor = new THREE.Color(0xa63f14);
const _rippleColor = new THREE.Color();

const ROAD_LENGTH = 72;
const ROAD_REPEAT_Z = 14;

function createWetAsphaltTextures(maxAnisotropy: number): {
  albedoMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;

  // 1. Albedo: dark rain-slicked Levinsky pedestrian market stone pavers (מדרחוב שוק לוינסקי)
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  aCtx.fillStyle = '#0e0e0f';
  aCtx.fillRect(0, 0, size, size);

  // Interlocking gray-charcoal pedestrian market stone pavers (real Midrachov Levinsky paving!)
  const pRows = 16;
  const pCols = 10;
  const pw = size / pCols;
  const ph = size / pRows;
  for (let r = 0; r < pRows; r++) {
    const shift = (r % 2) * (pw * 0.5);
    for (let c = -1; c <= pCols; c++) {
      const shade = 20 + Math.floor(Math.random() * 14);
      const warm = Math.floor(Math.random() * 3);
      aCtx.fillStyle = `rgb(${shade + warm},${shade + Math.floor(warm * 0.5)},${shade})`;
      aCtx.fillRect(c * pw + shift + 1.5, r * ph + 1.5, pw - 3, ph - 3);
    }
  }

  // Wet rainwater grit & subtle stone mottling
  for (let i = 0; i < 3600; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 12 + Math.floor(Math.random() * 20);
    aCtx.fillStyle = `rgba(${v + 1},${v},${v - 1},0.36)`;
    aCtx.fillRect(x, y, 2, 2);
  }

  // Subtle cast-iron market drainage gutter grates along both edges of the pedestrian street
  aCtx.fillStyle = '#09090a';
  aCtx.fillRect(10, 0, 14, size);
  aCtx.fillRect(size - 24, 0, 14, size);
  aCtx.fillStyle = '#252423';
  for (let y = 0; y < size; y += 12) {
    aCtx.fillRect(12, y, 10, 5);
    aCtx.fillRect(size - 22, y, 10, 5);
  }

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.RepeatWrapping;
  albedoMap.repeat.set(1, ROAD_REPEAT_Z);
  albedoMap.anisotropy = maxAnisotropy;

  // 2. Roughness: dark glossy rainwater puddles reflecting Levinsky shop signs & string lights
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#5e5e5e';
  rCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 18; i++) {
    const cx = Math.random() * size;
    const cy = Math.random() * size;
    const rx = 50 + Math.random() * 110;
    const ry = 40 + Math.random() * 95;
    const grad = rCtx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(rx, ry));
    grad.addColorStop(0, 'rgba(10,10,10,0.96)');
    grad.addColorStop(0.55, 'rgba(22,22,22,0.8)');
    grad.addColorStop(1, 'rgba(94,94,94,0)');
    rCtx.fillStyle = grad;
    rCtx.beginPath();
    rCtx.ellipse(cx, cy, rx, ry, Math.random() * Math.PI, 0, Math.PI * 2);
    rCtx.fill();
  }

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, ROAD_REPEAT_Z);
  roughnessMap.anisotropy = maxAnisotropy;

  // 3. Bump map: fine wet tarmac grit
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  for (let i = 0; i < 5200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const h = 95 + Math.floor(Math.random() * 75);
    bCtx.fillStyle = `rgb(${h},${h},${h})`;
    bCtx.fillRect(x, y, 2, 2);
  }
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1, ROAD_REPEAT_Z);
  bumpMap.anisotropy = maxAnisotropy;

  return { albedoMap, roughnessMap, bumpMap };
}

// Tel Aviv Akershtein interlocking concrete sidewalk pavers
function createSidewalkTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, size, size);

  const rows = 16;
  const cols = 8;
  const rw = size / cols;
  const rh = size / rows;
  for (let r = 0; r < rows; r++) {
    const shift = (r % 2) * (rw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const shade = 44 + Math.floor(Math.random() * 18);
      ctx.fillStyle = `rgb(${shade + 2},${shade + 1},${shade})`;
      ctx.fillRect(c * rw + shift + 1.5, r * rh + 1.5, rw - 3, rh - 3);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, ROAD_REPEAT_Z * 2);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

// Tel Aviv iconic red-and-white / stone painted sidewalk curb texture
function createTelAvivCurbTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  // Weathered dark iron-gray & umber-brown curb segments
  const segs = 4;
  const segW = w / segs;
  for (let i = 0; i < segs; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#362720' : '#40403f';
    ctx.fillRect(i * segW, 0, segW, h);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(0,0,0,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0.62)');
    ctx.fillStyle = g;
    ctx.fillRect(i * segW, 0, segW, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 1);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

// Procedural Hebrew Levinsky Market Illuminated Shop Sign Texture
function createHebrewShopSignTexture(
  titleHe: string,
  subtitleHe: string,
  bgHex: string,
  textHex: string,
  borderHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = 512;
  const h = 144;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, w, h);

  // Inner backlit lightbox vignette
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 20, w * 0.5, h * 0.5, w * 0.58);
  grad.addColorStop(0, 'rgba(255,255,255,0.14)');
  grad.addColorStop(1, 'rgba(0,0,0,0.34)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = textHex;
  ctx.font = '700 54px "Rubik", "Heebo", sans-serif';
  ctx.fillText(titleHe, w * 0.5, subtitleHe ? h * 0.43 : h * 0.52);

  if (subtitleHe) {
    ctx.fillStyle = borderHex;
    ctx.font = '500 24px "Heebo", sans-serif';
    ctx.fillText(subtitleHe, w * 0.5, h * 0.78);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

// Weathered charcoal-and-steel Tel Aviv Street Sign: "רח' לוינסקי / LEVINSKY ST."
function createTelAvivStreetSignTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 384;
  const h = 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1b1d1f';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#8b8378';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#cfc7bc';
  ctx.direction = 'rtl';
  ctx.font = '700 50px "Rubik", "Heebo", sans-serif';
  ctx.fillText("רח' לוינסקי", w * 0.5, h * 0.42);

  ctx.direction = 'ltr';
  ctx.fillStyle = '#999084';
  ctx.font = '600 24px "Heebo", sans-serif';
  ctx.fillText('LEVINSKY ST.', w * 0.5, h * 0.76);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

// Striped market fabric awning texture
function createAwningTexture(stripeA: string, stripeB: string, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const stripes = 8;
  const sw = canvas.width / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? stripeA : stripeB;
    ctx.fillRect(i * sw, 0, sw, canvas.height);
  }
  // Damp rain darkening gradient toward lower lip
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, 'rgba(0,0,0,0.12)');
  g.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

// Warm illuminated Levinsky spice-shop display window texture (jars, spice sacks, warm tungsten light)
function createShopWindowTexture(warmHex: string, isClosedShutter: boolean, maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  if (isClosedShutter) {
    // Corrugated dark-iron roll-down shutter closed for the rainy night
    ctx.fillStyle = '#1b1b1c';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 10) {
      ctx.fillStyle = '#272625';
      ctx.fillRect(0, y, w, 4);
      ctx.fillStyle = '#111111';
      ctx.fillRect(0, y + 7, w, 2);
    }
    ctx.strokeStyle = 'rgba(130, 96, 72, 0.18)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(w * 0.36, h * 0.62, 34, 0.2, 4.4);
    ctx.stroke();
  } else {
    // Dim moody sepia-brown glowing interior spice & deli window
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, warmHex);
    grad.addColorStop(0.6, '#4a3525');
    grad.addColorStop(1, '#17110d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Shelves with shadowed spice jars
    ctx.fillStyle = 'rgba(20, 14, 10, 0.8)';
    ctx.fillRect(10, 82, w - 20, 8);
    ctx.fillRect(10, 148, w - 20, 8);

    for (let i = 0; i < 6; i++) {
      const jx = 24 + i * 36;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(92, 62, 42, 0.82)' : 'rgba(110, 92, 70, 0.76)';
      ctx.fillRect(jx, 50, 22, 32);
      ctx.fillStyle = 'rgba(18, 13, 10, 0.85)';
      ctx.fillRect(jx - 1, 45, 24, 6);

      ctx.fillStyle = i % 3 === 0 ? 'rgba(78, 48, 34, 0.85)' : 'rgba(72, 66, 58, 0.8)';
      ctx.fillRect(jx + 2, 118, 20, 30);
    }

    // Dark burlap spice sacks lined up along bottom of window
    for (let i = 0; i < 4; i++) {
      const sx = 34 + i * 58;
      ctx.fillStyle = '#33271e';
      ctx.beginPath();
      ctx.ellipse(sx, 226, 26, 36, 0, 0, Math.PI * 2);
      ctx.fill();
      const spiceCols = ['#6e5034', '#523022', '#664028', '#4a453b'];
      ctx.fillStyle = spiceCols[i % spiceCols.length];
      ctx.beginPath();
      ctx.ellipse(sx, 196, 18, 10, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dark iron window mullions
    ctx.strokeStyle = '#121212';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 0);
    ctx.lineTo(w * 0.5, h);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface LevinskyBuildingConfig {
  facadeColor: number;
  stories: number;
  signTitle: string;
  signSub: string;
  signBg: string;
  signText: string;
  signBorder: string;
  awningA: string;
  awningB: string;
  leftShopOpen: boolean;
  rightShopOpen: boolean;
  hasStreetSign?: boolean;
  streetFeature?: 'hakatan' | 'spiceCrates' | 'cafeStools';
}

// Builds a rich multi-part Tel Aviv Bauhaus / Levinsky Market storefront building
function buildLevinskyBuilding(
  cfg: LevinskyBuildingConfig,
  side: -1 | 1,
  shared: {
    railingMat: THREE.MeshStandardMaterial;
    darkTrimMat: THREE.MeshStandardMaterial;
    litAptWindowMat: THREE.MeshBasicMaterial;
    darkAptWindowMat: THREE.MeshStandardMaterial;
    acMat: THREE.MeshStandardMaterial;
    streetSignMat: THREE.MeshBasicMaterial;
    openShopMat: THREE.MeshBasicMaterial;
    closedShutterMat: THREE.MeshStandardMaterial;
    disposables: Array<{ dispose: () => void }>;
  },
  maxAnisotropy: number
): THREE.Group {
  const bldg = new THREE.Group();
  const widthZ = 8.4; // width along the street (Z)
  const depthX = 4.2;
  const heightY = 3.6 + cfg.stories * 2.8;

  // Inner street-facing X coordinate in local group space (facade sits at x = 0, building extends outward in +side*X)
  const dir = side; // -1 = left side of street (facade faces +X), +1 = right side (facade faces -X)
  const faceX = 0;

  // 1. Main weathered Tel Aviv stucco building body
  const wallGeo = new THREE.BoxGeometry(depthX, heightY, widthZ);
  const wallMat = new THREE.MeshStandardMaterial({
    color: cfg.facadeColor,
    roughness: 0.88,
    metalness: 0.04,
  });
  const wall = new THREE.Mesh(wallGeo, wallMat);
  wall.position.set(dir * (depthX * 0.5), heightY * 0.5, 0);
  bldg.add(wall);
  shared.disposables.push(wallGeo, wallMat);

  // Rooftop Bauhaus parapet cornice
  const corniceGeo = new THREE.BoxGeometry(depthX + 0.25, 0.28, widthZ + 0.2);
  const cornice = new THREE.Mesh(corniceGeo, wallMat);
  cornice.position.set(dir * (depthX * 0.5 - 0.08), heightY + 0.14, 0);
  bldg.add(cornice);
  shared.disposables.push(corniceGeo);

  // 2. Ground-floor Levinsky spice & deli storefronts (two bays per building, shared window textures)
  const winGeo = new THREE.PlaneGeometry(3.35, 2.55);
  shared.disposables.push(winGeo);

  const bays = [
    { z: -2.05, isOpen: cfg.leftShopOpen },
    { z: 2.05, isOpen: cfg.rightShopOpen },
  ];

  for (const bay of bays) {
    const winMesh = new THREE.Mesh(
      winGeo,
      bay.isOpen ? shared.openShopMat : shared.closedShutterMat
    );
    winMesh.position.set(faceX - dir * 0.04, 1.48, bay.z);
    winMesh.rotation.y = dir === -1 ? Math.PI / 2 : -Math.PI / 2;
    bldg.add(winMesh);

    // Subtle muted sepia-umber light pool on wet sidewalk outside open shops
    if (bay.isOpen) {
      const spillGeo = new THREE.PlaneGeometry(3.4, 2.2);
      const spillMat = new THREE.MeshBasicMaterial({
        color: 0x99795c,
        transparent: true,
        opacity: 0.085,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const spill = new THREE.Mesh(spillGeo, spillMat);
      spill.rotation.x = -Math.PI / 2;
      spill.position.set(faceX - dir * 1.15, 0.155, bay.z);
      bldg.add(spill);
      shared.disposables.push(spillGeo, spillMat);
    }
  }

  // 3. Illuminated Hebrew Market Sign Fascia above the ground floor
  const signTex = createHebrewShopSignTexture(
    cfg.signTitle,
    cfg.signSub,
    cfg.signBg,
    cfg.signText,
    cfg.signBorder,
    maxAnisotropy
  );
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const signBoxGeo = new THREE.BoxGeometry(0.18, 0.92, 4.4);
  const signFrame = new THREE.Mesh(signBoxGeo, shared.darkTrimMat);
  signFrame.position.set(faceX - dir * 0.1, 3.28, -0.3);
  bldg.add(signFrame);

  const signFaceGeo = new THREE.PlaneGeometry(4.28, 0.82);
  const signFace = new THREE.Mesh(signFaceGeo, signMat);
  signFace.position.set(faceX - dir * 0.205, 3.28, -0.3);
  signFace.rotation.y = dir === -1 ? Math.PI / 2 : -Math.PI / 2;
  bldg.add(signFace);
  shared.disposables.push(signTex, signMat, signBoxGeo, signFaceGeo);

  // Optional iconic Tel Aviv blue-and-white street sign ("רח' לוינסקי / LEVINSKY ST.")
  if (cfg.hasStreetSign) {
    const stSignGeo = new THREE.PlaneGeometry(1.45, 0.62);
    const stSign = new THREE.Mesh(stSignGeo, shared.streetSignMat);
    stSign.position.set(faceX - dir * 0.06, 3.45, 3.15);
    stSign.rotation.y = dir === -1 ? Math.PI / 2 : -Math.PI / 2;
    bldg.add(stSign);
    shared.disposables.push(stSignGeo);
  }

  // 4. Slanted Striped Levinsky Market Awning over the sidewalk
  const awningTex = createAwningTexture(cfg.awningA, cfg.awningB, maxAnisotropy);
  const awningMat = new THREE.MeshStandardMaterial({
    map: awningTex,
    roughness: 0.72,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const awningGeo = new THREE.PlaneGeometry(1.55, 6.9);
  const awning = new THREE.Mesh(awningGeo, awningMat);
  awning.position.set(faceX - dir * 0.72, 2.66, 0);
  awning.rotation.x = -Math.PI / 2;
  awning.rotation.y = dir === -1 ? 0.32 : -0.32;
  bldg.add(awning);
  shared.disposables.push(awningTex, awningMat, awningGeo);

  // 5. Upper-story Bauhaus recessed balconies, horizontal concrete ledges, shutters & AC units
  const balconyGeo = new THREE.BoxGeometry(0.95, 0.16, 4.6);
  const railGeo = new THREE.BoxGeometry(0.05, 0.78, 4.55);
  const aptWinGeo = new THREE.PlaneGeometry(1.15, 1.48);
  const acGeo = new THREE.BoxGeometry(0.36, 0.44, 0.62);
  shared.disposables.push(balconyGeo, railGeo, aptWinGeo, acGeo);

  for (let floor = 0; floor < cfg.stories; floor++) {
    const fy = 4.25 + floor * 2.75;

    // Signature Tel Aviv Bauhaus projecting horizontal balcony slab
    const slab = new THREE.Mesh(balconyGeo, wallMat);
    slab.position.set(faceX - dir * 0.42, fy, 0.2);
    bldg.add(slab);

    // Horizontal metal balcony railing
    const rail = new THREE.Mesh(railGeo, shared.railingMat);
    rail.position.set(faceX - dir * 0.86, fy + 0.44, 0.2);
    bldg.add(rail);

    // 3 upper-story windows (some softly lit inside with warm apartment glow)
    for (let w = 0; w < 3; w++) {
      const wz = -2.6 + w * 2.6;
      const isLit = (floor + w + (side > 0 ? 1 : 0)) % 3 === 0;
      const aptWin = new THREE.Mesh(
        aptWinGeo,
        isLit ? shared.litAptWindowMat : shared.darkAptWindowMat
      );
      aptWin.position.set(faceX - dir * 0.04, fy + 1.05, wz);
      aptWin.rotation.y = dir === -1 ? Math.PI / 2 : -Math.PI / 2;
      bldg.add(aptWin);
    }

    // Classic Tel Aviv external AC box on alternating stories
    if (floor === 0) {
      const ac = new THREE.Mesh(acGeo, shared.acMat);
      ac.position.set(faceX - dir * 0.2, fy + 0.45, -3.35);
      bldg.add(ac);
    }
  }

  // 6. Authentic Levinsky Market sidewalk street-life props (HaKatan sidewalk tables, spice crates, cafe stools)
  if (cfg.streetFeature === 'hakatan') {
    // HaKatan (מסעדת הקטן, Levinsky 46): intimate sidewalk bistro tables with muted white/stone tablecloths & dark iron chairs
    const clothMat = new THREE.MeshStandardMaterial({
      color: 0x8f8a82,
      roughness: 0.85,
      metalness: 0.02,
    });
    const tableLegMat = new THREE.MeshStandardMaterial({
      color: 0x161617,
      roughness: 0.55,
      metalness: 0.65,
    });
    const candleMat = new THREE.MeshBasicMaterial({ color: 0xc9a374 });
    const tableTopGeo = new THREE.BoxGeometry(0.68, 0.34, 0.68);
    const legGeo = new THREE.CylinderGeometry(0.024, 0.032, 0.72, 6);
    const chairSeatGeo = new THREE.BoxGeometry(0.34, 0.04, 0.34);
    const chairBackGeo = new THREE.BoxGeometry(0.34, 0.42, 0.035);
    const candleGeo = new THREE.CylinderGeometry(0.022, 0.026, 0.06, 6);
    const boardGeo = new THREE.BoxGeometry(0.06, 0.92, 0.52);
    shared.disposables.push(
      clothMat,
      tableLegMat,
      candleMat,
      tableTopGeo,
      legGeo,
      chairSeatGeo,
      chairBackGeo,
      candleGeo,
      boardGeo
    );

    for (const tz of [-1.85, 0.45, 2.2]) {
      const tx = faceX - dir * 1.12;
      const top = new THREE.Mesh(tableTopGeo, clothMat);
      top.position.set(tx, 0.72, tz);
      bldg.add(top);

      const leg = new THREE.Mesh(legGeo, tableLegMat);
      leg.position.set(tx, 0.48, tz);
      bldg.add(leg);

      const candle = new THREE.Mesh(candleGeo, candleMat);
      candle.position.set(tx, 0.92, tz);
      bldg.add(candle);

      // Pair of dark bistro chairs flanking each HaKatan sidewalk table
      for (const czOff of [-0.52, 0.52]) {
        const seat = new THREE.Mesh(chairSeatGeo, tableLegMat);
        seat.position.set(tx, 0.52, tz + czOff);
        bldg.add(seat);

        const back = new THREE.Mesh(chairBackGeo, tableLegMat);
        back.position.set(tx, 0.74, tz + czOff * 1.28);
        bldg.add(back);
      }
    }

    // Small sidewalk menu A-frame chalkboard outside HaKatan
    const board = new THREE.Mesh(boardGeo, shared.darkTrimMat);
    board.position.set(faceX - dir * 0.68, 0.58, -3.15);
    board.rotation.y = dir * 0.25;
    bldg.add(board);
  } else if (cfg.streetFeature === 'spiceCrates') {
    // Stacked weathered wooden spice & dried-fruit market crates outside Tavlinei Pereg / Yom Tov
    const crateMat = new THREE.MeshStandardMaterial({
      color: 0x3b2c20,
      roughness: 0.9,
      metalness: 0.04,
    });
    const crateGeo = new THREE.BoxGeometry(0.52, 0.36, 0.68);
    shared.disposables.push(crateMat, crateGeo);

    for (const cz of [-2.4, -1.65, 1.8]) {
      const c1 = new THREE.Mesh(crateGeo, crateMat);
      c1.position.set(faceX - dir * 0.52, 0.32, cz);
      bldg.add(c1);
    }
    const cTop = new THREE.Mesh(crateGeo, crateMat);
    cTop.position.set(faceX - dir * 0.5, 0.68, -2.05);
    cTop.rotation.y = 0.14;
    bldg.add(cTop);
  } else if (cfg.streetFeature === 'cafeStools') {
    // Compact Levinsky 41 / Ouzeria sidewalk round iron cafe tables & stools
    const cafeMat = new THREE.MeshStandardMaterial({
      color: 0x262422,
      roughness: 0.52,
      metalness: 0.58,
    });
    const topGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.04, 12);
    const stemGeo = new THREE.CylinderGeometry(0.025, 0.04, 0.74, 6);
    const stoolGeo = new THREE.CylinderGeometry(0.16, 0.18, 0.46, 8);
    shared.disposables.push(cafeMat, topGeo, stemGeo, stoolGeo);

    for (const tz of [-1.2, 1.45]) {
      const tx = faceX - dir * 1.05;
      const top = new THREE.Mesh(topGeo, cafeMat);
      top.position.set(tx, 0.86, tz);
      bldg.add(top);

      const stem = new THREE.Mesh(stemGeo, cafeMat);
      stem.position.set(tx, 0.49, tz);
      bldg.add(stem);

      for (const sz of [-0.46, 0.46]) {
        const stool = new THREE.Mesh(stoolGeo, cafeMat);
        stool.position.set(tx, 0.37, tz + sz);
        bldg.add(stool);
      }
    }
  }

  return bldg;
}

// Overhead Levinsky cafe string-light garland (גרילנדה) arching across the rainy street
function buildStringLightGarland(
  cableMat: THREE.MeshBasicMaterial,
  bulbMat: THREE.MeshBasicMaterial,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const garland = new THREE.Group();
  const spanHalfX = 4.85;
  const pts: THREE.Vector3[] = [];
  const segs = 18;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = THREE.MathUtils.lerp(-spanHalfX, spanHalfX, t);
    // Natural catenary sag in center of the street
    const sag = Math.sin(t * Math.PI) * 0.85;
    pts.push(new THREE.Vector3(x, 5.15 - sag, 0));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const cableGeo = new THREE.TubeGeometry(curve, 24, 0.012, 4, false);
  garland.add(new THREE.Mesh(cableGeo, cableMat));
  disposables.push(cableGeo);

  // Warm glowing Edison bulbs spaced along the draping cable
  const bulbGeo = new THREE.SphereGeometry(0.055, 8, 6);
  disposables.push(bulbGeo);
  const bulbCount = 9;
  for (let i = 1; i <= bulbCount; i++) {
    const p = curve.getPoint(i / (bulbCount + 1));
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(p.x, p.y - 0.07, p.z);
    garland.add(bulb);
  }

  return garland;
}

export function createRainEnvironment(maxAnisotropy: number): RainEnvironment {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Wet Levinsky St. Asphalt Roadway (center lane, x in [-2.85, +2.85])
  const streetTex = createWetAsphaltTextures(maxAnisotropy);
  disposables.push(streetTex.albedoMap, streetTex.roughnessMap, streetTex.bumpMap);

  const groundGeo = new THREE.PlaneGeometry(6.0, ROAD_LENGTH);
  const groundMat = new THREE.MeshStandardMaterial({
    map: streetTex.albedoMap,
    roughnessMap: streetTex.roughnessMap,
    bumpMap: streetTex.bumpMap,
    bumpScale: 0.025,
    roughness: 0.56,
    metalness: 0.2,
    envMapIntensity: 1.55,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  ground.receiveShadow = true;
  group.add(ground);
  disposables.push(groundGeo, groundMat);

  // 2. Elevated Tel Aviv Akershtein Sidewalks & Painted Curbs on both sides
  const sidewalkTex = createSidewalkTexture(maxAnisotropy);
  const curbTex = createTelAvivCurbTexture(maxAnisotropy);
  disposables.push(sidewalkTex, curbTex);

  const sidewalkGeo = new THREE.PlaneGeometry(3.2, ROAD_LENGTH);
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: sidewalkTex,
    roughness: 0.52,
    metalness: 0.08,
    envMapIntensity: 1.1,
  });
  const curbGeo = new THREE.BoxGeometry(0.18, 0.14, ROAD_LENGTH);
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTex,
    roughness: 0.65,
    metalness: 0.06,
  });
  disposables.push(sidewalkGeo, sidewalkMat, curbGeo, curbMat);

  for (const side of [-1, 1]) {
    const sw = new THREE.Mesh(sidewalkGeo, sidewalkMat);
    sw.rotation.x = -Math.PI / 2;
    sw.position.set(side * 4.5, 0.14, 0);
    sw.receiveShadow = true;
    group.add(sw);

    const curb = new THREE.Mesh(curbGeo, curbMat);
    curb.position.set(side * 2.95, 0.07, 0);
    curb.receiveShadow = true;
    group.add(curb);
  }

  // Soft contact shadow directly under the walking character
  const contactTex = createContactShadowTexture();
  const contactGeo = new THREE.PlaneGeometry(1.35, 1.35);
  const contactMat = new THREE.MeshBasicMaterial({
    map: contactTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  });
  const contactShadow = new THREE.Mesh(contactGeo, contactMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.008;
  group.add(contactShadow);
  disposables.push(contactTex, contactGeo, contactMat);

  // 3. Cycling Levinsky Street Tel Aviv Buildings (Cohesive Iron-Matched Brown, Ash-Gray & Charcoal Palette)
  const railingMat = new THREE.MeshStandardMaterial({
    color: 0x171718,
    roughness: 0.58,
    metalness: 0.68,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x121213,
    roughness: 0.62,
    metalness: 0.48,
  });
  const litAptWindowMat = new THREE.MeshBasicMaterial({ color: 0x8f775e });
  const darkAptWindowMat = new THREE.MeshStandardMaterial({
    color: 0x131314,
    roughness: 0.28,
    metalness: 0.42,
  });
  const acMat = new THREE.MeshStandardMaterial({
    color: 0x454340,
    roughness: 0.78,
    metalness: 0.22,
  });
  const streetSignTex = createTelAvivStreetSignTexture(maxAnisotropy);
  const streetSignMat = new THREE.MeshBasicMaterial({ map: streetSignTex });
  disposables.push(
    railingMat,
    darkTrimMat,
    litAptWindowMat,
    darkAptWindowMat,
    acMat,
    streetSignTex,
    streetSignMat
  );

  // Shared storefront window & closed roll-down shutter materials (fast & low GPU memory for 24 unique shops)
  const openShopTex = createShopWindowTexture('#8a6b4e', false, maxAnisotropy);
  const closedShutterTex = createShopWindowTexture('#1b1b1c', true, maxAnisotropy);
  const openShopMat = new THREE.MeshBasicMaterial({ map: openShopTex });
  const closedShutterMat = new THREE.MeshStandardMaterial({
    map: closedShutterTex,
    roughness: 0.62,
    metalness: 0.58,
  });
  disposables.push(openShopTex, closedShutterTex, openShopMat, closedShutterMat);

  // 12 completely unique real Levinsky Street businesses on the hero LEFT backdrop (zero repeats across 1.5 minutes!)
  const leftConfigs: LevinskyBuildingConfig[] = [
    {
      facadeColor: 0x33302d,
      stories: 2,
      signTitle: 'מנו וינו',
      signSub: 'חנות יין ובוטיק · לוינסקי 32',
      signBg: '#191615',
      signText: '#cbbba6',
      signBorder: '#76614d',
      awningA: '#26211e',
      awningB: '#4b4743',
      leftShopOpen: true,
      rightShopOpen: false,
    },
    {
      // Block 1 (baseZ = -2.6): visible immediately as the walk begins
      facadeColor: 0x36322e,
      stories: 2,
      signTitle: 'טוני ואסתר',
      signSub: 'קפה · בר · שוק לוינסקי 39',
      signBg: '#181615',
      signText: '#d0c2ae',
      signBorder: '#7d6954',
      awningA: '#26221f',
      awningB: '#4c4844',
      leftShopOpen: true,
      rightShopOpen: true,
      hasStreetSign: true,
      streetFeature: 'cafeStools',
    },
    {
      facadeColor: 0x2e2f30,
      stories: 2,
      signTitle: 'קפה לוינסקי 41',
      signSub: 'גזוז טבעי · קפה · לוינסקי 41',
      signBg: '#171718',
      signText: '#c4b8a8',
      signBorder: '#756657',
      awningA: '#232324',
      awningB: '#4a4743',
      leftShopOpen: true,
      rightShopOpen: true,
      streetFeature: 'cafeStools',
    },
    {
      // Cafe Yaya (לוינסקי 42) — iconic Levinsky Market coffee & pastry stop!
      facadeColor: 0x38322c,
      stories: 3,
      signTitle: 'קפה יאיא',
      signSub: 'YAYA · קפה · מאפים וכריכים · לוינסקי 42',
      signBg: '#1a1512',
      signText: '#d4c5b0',
      signBorder: '#8a6f54',
      awningA: '#2b221c',
      awningB: '#514b45',
      leftShopOpen: true,
      rightShopOpen: true,
      streetFeature: 'cafeStools',
    },
    {
      facadeColor: 0x3d352e,
      stories: 2,
      signTitle: 'מעדניית יום טוב',
      signSub: 'גבינות · זיתים · חלבה · לוינסקי 43',
      signBg: '#1f1712',
      signText: '#cbb9a4',
      signBorder: '#785e47',
      awningA: '#36271e',
      awningB: '#524b44',
      leftShopOpen: true,
      rightShopOpen: false,
      streetFeature: 'spiceCrates',
    },
    {
      // HaKatan (מסעדת הקטן, לוינסקי 46) with its iconic white-tablecloth sidewalk bistro tables
      facadeColor: 0x332f2b,
      stories: 3,
      signTitle: 'מסעדת הקטן',
      signSub: 'הקטן · בר אוכל · לוינסקי 46',
      signBg: '#171513',
      signText: '#d6c8b4',
      signBorder: '#8c7258',
      awningA: '#22201e',
      awningB: '#4a4641',
      leftShopOpen: true,
      rightShopOpen: true,
      streetFeature: 'hakatan',
    },
    {
      facadeColor: 0x38332e,
      stories: 2,
      signTitle: 'תבליני פרג',
      signSub: 'תבלינים · חליטות · קפה · לוינסקי 46',
      signBg: '#1c1510',
      signText: '#cbb9a1',
      signBorder: '#7d624a',
      awningA: '#2d211b',
      awningB: '#4f4943',
      leftShopOpen: true,
      rightShopOpen: true,
      hasStreetSign: true,
      streetFeature: 'spiceCrates',
    },
    {
      facadeColor: 0x302e2c,
      stories: 2,
      signTitle: 'תבלינסקי',
      signSub: 'תבלינים טהורים · לוינסקי 57',
      signBg: '#191614',
      signText: '#c7b8a3',
      signBorder: '#745e49',
      awningA: '#28231f',
      awningB: '#4b4743',
      leftShopOpen: true,
      rightShopOpen: false,
      streetFeature: 'spiceCrates',
    },
    {
      facadeColor: 0x35312d,
      stories: 3,
      signTitle: 'קפה אטלס',
      signSub: 'קליית קפה · תבלינים ותה · לוינסקי',
      signBg: '#181513',
      signText: '#c9bba8',
      signBorder: '#78634e',
      awningA: '#29221d',
      awningB: '#4d4843',
      leftShopOpen: true,
      rightShopOpen: true,
    },
    {
      facadeColor: 0x39322c,
      stories: 2,
      signTitle: 'פיצוחי קליפורניה',
      signSub: 'אגוזים · פירות יבשים · לוינסקי 53',
      signBg: '#1c1612',
      signText: '#cbb8a1',
      signBorder: '#7a5f47',
      awningA: '#30241c',
      awningB: '#504a44',
      leftShopOpen: true,
      rightShopOpen: true,
      streetFeature: 'spiceCrates',
    },
    {
      facadeColor: 0x2f3031,
      stories: 2,
      signTitle: 'אהרוניקו',
      signSub: 'דגים כבושים · גבינות · לוינסקי 68',
      signBg: '#161718',
      signText: '#c2bbb2',
      signBorder: '#6e6a64',
      awningA: '#232425',
      awningB: '#494745',
      leftShopOpen: false,
      rightShopOpen: true,
    },
    {
      facadeColor: 0x3a322b,
      stories: 2,
      signTitle: 'תבליני חבשוש',
      signSub: 'תערובות תבלינים · שוק לוינסקי',
      signBg: '#1d1611',
      signText: '#cdbba4',
      signBorder: '#80644a',
      awningA: '#32251d',
      awningB: '#514b44',
      leftShopOpen: true,
      rightShopOpen: true,
      streetFeature: 'spiceCrates',
    },
  ];

  // 12 completely distinct real Levinsky Market neighbors across the street (Right side)
  const rightConfigs: LevinskyBuildingConfig[] = [
    {
      facadeColor: 0x34312d,
      stories: 2,
      signTitle: 'חיים רפאל',
      signSub: 'מעדנייה סלוניקאית · לוינסקי 36',
      signBg: '#171718',
      signText: '#c9bba8',
      signBorder: '#736c63',
      awningA: '#262422',
      awningB: '#4f4b46',
      leftShopOpen: true,
      rightShopOpen: false,
      hasStreetSign: true,
      streetFeature: 'spiceCrates',
    },
    {
      facadeColor: 0x2d2e30,
      stories: 2,
      signTitle: 'בורקס לוינסקי',
      signSub: 'בורקס טורקי · מאפים · לוינסקי 40',
      signBg: '#161617',
      signText: '#bfb9b0',
      signBorder: '#6b6761',
      awningA: '#242425',
      awningB: '#484542',
      leftShopOpen: false,
      rightShopOpen: true,
    },
    {
      facadeColor: 0x3b332c,
      stories: 3,
      signTitle: 'אוזריה',
      signSub: 'ביסטרו ים־תיכוני · לוינסקי 43',
      signBg: '#1e1611',
      signText: '#c4b099',
      signBorder: '#7a5f46',
      awningA: '#33241c',
      awningB: '#504a44',
      leftShopOpen: true,
      rightShopOpen: true,
      streetFeature: 'cafeStools',
    },
    {
      facadeColor: 0x32312f,
      stories: 2,
      signTitle: 'לופו מעדני דגים',
      signSub: 'דגים מלוחים · חמוצים ודליקטסים',
      signBg: '#171616',
      signText: '#c5bcb0',
      signBorder: '#6f6961',
      awningA: '#252423',
      awningB: '#4a4743',
      leftShopOpen: true,
      rightShopOpen: false,
    },
    {
      facadeColor: 0x3a342e,
      stories: 2,
      signTitle: 'קונדיטוריה אלברט',
      signSub: 'עוגיות שקדים ומרציפן · פינת מטלון',
      signBg: '#1d1713',
      signText: '#ccbba6',
      signBorder: '#7c654f',
      awningA: '#2e241d',
      awningB: '#4f4a44',
      leftShopOpen: true,
      rightShopOpen: true,
    },
    {
      facadeColor: 0x38312b,
      stories: 2,
      signTitle: 'פיצוחי משה ובניו',
      signSub: 'קלייה במקום · פירות יבשים',
      signBg: '#1c1511',
      signText: '#c8b49d',
      signBorder: '#7d6048',
      awningA: '#33261d',
      awningB: '#504a43',
      leftShopOpen: true,
      rightShopOpen: true,
      streetFeature: 'spiceCrates',
    },
    {
      facadeColor: 0x332f2c,
      stories: 3,
      signTitle: 'המסעדה של דלית ואבי',
      signSub: 'מרקי קובה ביתיים · לוינסקי 53',
      signBg: '#1a1513',
      signText: '#cbbba7',
      signBorder: '#78604b',
      awningA: '#2a221d',
      awningB: '#4d4843',
      leftShopOpen: true,
      rightShopOpen: true,
      streetFeature: 'cafeStools',
    },
    {
      facadeColor: 0x37322d,
      stories: 2,
      signTitle: 'קליית שם טוב',
      signSub: 'פיצוחים · תבלינים וקטניות',
      signBg: '#1b1612',
      signText: '#c6b6a2',
      signBorder: '#745e49',
      awningA: '#2b231d',
      awningB: '#4c4844',
      leftShopOpen: true,
      rightShopOpen: false,
      streetFeature: 'spiceCrates',
    },
    {
      facadeColor: 0x39322b,
      stories: 2,
      signTitle: 'בקלאווה מחרום',
      signSub: 'ממתקים מזרחיים · שוק לוינסקי',
      signBg: '#1d1511',
      signText: '#cdb9a2',
      signBorder: '#7e6248',
      awningA: '#31241c',
      awningB: '#4f4a44',
      leftShopOpen: true,
      rightShopOpen: true,
    },
    {
      facadeColor: 0x2f2f30,
      stories: 2,
      signTitle: 'בורקס פוני',
      signSub: 'בורקס טורקי ותיק · פינת העלייה',
      signBg: '#171718',
      signText: '#c1bbb3',
      signBorder: '#6c6862',
      awningA: '#242425',
      awningB: '#494643',
      leftShopOpen: false,
      rightShopOpen: true,
    },
    {
      facadeColor: 0x36312d,
      stories: 2,
      signTitle: 'פיצוחי הר סיני',
      signSub: 'אגוזים · פירות יבשים ותבלינים',
      signBg: '#1b1612',
      signText: '#c8b7a2',
      signBorder: '#765f4a',
      awningA: '#2c231d',
      awningB: '#4e4944',
      leftShopOpen: true,
      rightShopOpen: true,
      streetFeature: 'spiceCrates',
    },
    {
      facadeColor: 0x332e2b,
      stories: 3,
      signTitle: 'דלידה',
      signSub: 'בר־מסעדה · שוק לוינסקי',
      signBg: '#181412',
      signText: '#cebfa9',
      signBorder: '#80664e',
      awningA: '#28201b',
      awningB: '#4c4742',
      leftShopOpen: true,
      rightShopOpen: true,
      streetFeature: 'cafeStools',
    },
  ];

  const sharedBuildingDeps = {
    railingMat,
    darkTrimMat,
    litAptWindowMat,
    darkAptWindowMat,
    acMat,
    streetSignMat,
    openShopMat,
    closedShutterMat,
    disposables,
  };

  const bldgSpacing = 9.4;
  const cyclingBlocks: { group: THREE.Group; baseZ: number }[] = [];

  // Tel Aviv sidewalk bollards, cast-iron streetlamps & dim antique sepia overhead string lights
  const bollardGeo = new THREE.CylinderGeometry(0.065, 0.072, 0.72, 10);
  const bollardRingGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.08, 10);
  const lampPoleGeo = new THREE.CylinderGeometry(0.036, 0.055, 4.35, 8);
  const lampGlobeGeo = new THREE.SphereGeometry(0.16, 12, 10);
  const lampHaloGeo = new THREE.SphereGeometry(0.42, 10, 8);
  const bollardMat = new THREE.MeshStandardMaterial({
    color: 0x1a1a1b,
    roughness: 0.45,
    metalness: 0.75,
  });
  const bollardReflectMat = new THREE.MeshBasicMaterial({ color: 0x8d8982 });
  const lampGlobeMat = new THREE.MeshBasicMaterial({ color: 0xc9ab84 });
  const lampHaloMat = new THREE.MeshBasicMaterial({
    color: 0x997954,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const cableMat = new THREE.MeshBasicMaterial({ color: 0x0e0e0f });
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xb89c7a });
  disposables.push(
    bollardGeo,
    bollardRingGeo,
    lampPoleGeo,
    lampGlobeGeo,
    lampHaloGeo,
    bollardMat,
    bollardReflectMat,
    lampGlobeMat,
    lampHaloMat,
    cableMat,
    bulbMat
  );

  const blockCount = leftConfigs.length;
  for (let i = 0; i < blockCount; i++) {
    const block = new THREE.Group();
    const baseZ = -12.0 + i * bldgSpacing;
    block.position.z = baseZ;

    // Left Tel Aviv building (facade at x = -4.9)
    const leftBldg = buildLevinskyBuilding(leftConfigs[i], -1, sharedBuildingDeps, maxAnisotropy);
    leftBldg.position.x = -4.9;
    block.add(leftBldg);

    // Right Tel Aviv building (facade at x = +4.9)
    const rightBldg = buildLevinskyBuilding(rightConfigs[i], 1, sharedBuildingDeps, maxAnisotropy);
    rightBldg.position.x = 4.9;
    block.add(rightBldg);

    // Iconic Tel Aviv sidewalk bollards along both curbs
    for (const side of [-1, 1]) {
      for (const bz of [-2.4, 2.4]) {
        const post = new THREE.Mesh(bollardGeo, bollardMat);
        post.position.set(side * 3.16, 0.5, bz);
        block.add(post);

        const ring = new THREE.Mesh(bollardRingGeo, bollardReflectMat);
        ring.position.set(side * 3.16, 0.72, bz);
        block.add(ring);
      }

      // Vintage dark-iron Tel Aviv streetlamp casting soft sepia night glow behind the open-wire figure
      const lampZ = side === -1 ? -0.4 : 4.1;
      const pole = new THREE.Mesh(lampPoleGeo, bollardMat);
      pole.position.set(side * 3.22, 2.31, lampZ);
      block.add(pole);

      const globe = new THREE.Mesh(lampGlobeGeo, lampGlobeMat);
      globe.position.set(side * 3.22, 4.55, lampZ);
      block.add(globe);

      const halo = new THREE.Mesh(lampHaloGeo, lampHaloMat);
      halo.position.set(side * 3.22, 4.55, lampZ);
      block.add(halo);
    }

    // Overhead Levinsky cafe string-lights arching across the street
    const garland = buildStringLightGarland(cableMat, bulbMat, disposables);
    garland.position.z = 0;
    block.add(garland);

    group.add(block);
    cyclingBlocks.push({ group: block, baseZ });
  }

  // Dynamic muted sepia-amber & smoky-ash bounce lights matching dark iron aesthetic
  const lampLight = new THREE.PointLight(0xb89674, 10.5, 16, 1.65);
  lampLight.position.set(-2.6, 3.8, 1.2);
  group.add(lampLight);

  const neonFillLight = new THREE.PointLight(0x6e6a66, 4.0, 14, 1.8);
  neonFillLight.position.set(2.8, 3.2, -1.8);
  group.add(neonFillLight);

  // 4. Falling Rain Streaks (1,400 instanced smoky silver-gray rain needles)
  const rainCount = 1400;
  const rainGeo = new THREE.CylinderGeometry(0.0032, 0.0018, 0.46, 4, 1, true);
  const rainMat = new THREE.MeshBasicMaterial({
    color: 0xa2a4a6,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, rainCount);
  rainMesh.frustumCulled = false;
  group.add(rainMesh);
  disposables.push(rainGeo, rainMat);

  const rainX = new Float32Array(rainCount);
  const rainY = new Float32Array(rainCount);
  const rainZ = new Float32Array(rainCount);
  const rainSpeed = new Float32Array(rainCount);
  const rainLen = new Float32Array(rainCount);

  for (let i = 0; i < rainCount; i++) {
    rainX[i] = (Math.random() - 0.5) * 10.5;
    rainY[i] = Math.random() * 8.5;
    rainZ[i] = (Math.random() - 0.5) * 14;
    rainSpeed[i] = 8.5 + Math.random() * 5.0;
    rainLen[i] = 0.7 + Math.random() * 0.9;
  }

  // 5. Puddle Raindrop Ripples + Footstep Splash Rings
  const rippleCount = 68;
  const rippleGeo = new THREE.RingGeometry(0.76, 1.0, 22);
  rippleGeo.rotateX(-Math.PI / 2);
  const rippleMat = new THREE.MeshBasicMaterial({
    color: 0x99958f,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const rippleMesh = new THREE.InstancedMesh(rippleGeo, rippleMat, rippleCount);
  rippleMesh.frustumCulled = false;
  group.add(rippleMesh);
  disposables.push(rippleGeo, rippleMat);

  const ripX = new Float32Array(rippleCount);
  const ripZ = new Float32Array(rippleCount);
  const ripAge = new Float32Array(rippleCount);
  const ripMaxAge = new Float32Array(rippleCount);
  const ripMaxScale = new Float32Array(rippleCount);

  const AMBIENT_RIPPLES = 56;
  for (let i = 0; i < AMBIENT_RIPPLES; i++) {
    ripX[i] = (Math.random() - 0.5) * 5.2;
    ripZ[i] = (Math.random() - 0.5) * 8.5;
    ripAge[i] = Math.random() * 0.7;
    ripMaxAge[i] = 0.45 + Math.random() * 0.4;
    ripMaxScale[i] = 0.08 + Math.random() * 0.14;
  }
  for (let i = AMBIENT_RIPPLES; i < rippleCount; i++) {
    ripAge[i] = 10;
    ripMaxAge[i] = 0.75;
    ripMaxScale[i] = 0.42;
  }
  let nextFootRippleSlot = AMBIENT_RIPPLES;

  const spawnFootstepSplash = (x: number, z: number) => {
    for (let k = 0; k < 2; k++) {
      const idx = nextFootRippleSlot;
      nextFootRippleSlot =
        nextFootRippleSlot + 1 >= rippleCount ? AMBIENT_RIPPLES : nextFootRippleSlot + 1;
      ripX[idx] = x + (Math.random() - 0.5) * 0.08;
      ripZ[idx] = z + (Math.random() - 0.5) * 0.08;
      ripAge[idx] = k * -0.09;
      ripMaxAge[idx] = 0.65 + k * 0.18;
      ripMaxScale[idx] = 0.28 + k * 0.18;
    }
  };

  // 6. Dripping Water / Rust-Tinted Droplets Falling off the Character
  const dripCount = 64;
  const dripGeo = new THREE.SphereGeometry(0.0085, 6, 5);
  dripGeo.scale(0.85, 1.9, 0.85);
  const dripMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.12,
    metalness: 0.2,
    transparent: true,
    opacity: 0.85,
  });
  const dripMesh = new THREE.InstancedMesh(dripGeo, dripMat, dripCount);
  dripMesh.frustumCulled = false;
  group.add(dripMesh);
  disposables.push(dripGeo, dripMat);

  const dripX = new Float32Array(dripCount);
  const dripY = new Float32Array(dripCount);
  const dripZ = new Float32Array(dripCount);
  const dripVy = new Float32Array(dripCount);
  const dripActive = new Uint8Array(dripCount);
  const dripTimer = new Float32Array(dripCount);

  for (let i = 0; i < dripCount; i++) {
    dripTimer[i] = Math.random() * 1.4;
    dripActive[i] = 0;
  }

  let prevDistance = 0;

  const update = (
    dt: number,
    elapsed: number,
    distanceWalked: number,
    rainIntensity: number,
    rustProgress: number,
    dripAnchors: THREE.Object3D[]
  ) => {
    const deltaWalk = distanceWalked - prevDistance;
    prevDistance = distanceWalked;

    // 1. Scroll wet Levinsky asphalt & sidewalks BACKWARD (-Z) in exact lockstep with forward (+Z) walk!
    // On PlaneGeometry rotated -PI/2 around X, decreasing offset.y moves features toward -Z (behind character).
    const roadScroll = -distanceWalked * (ROAD_REPEAT_Z / ROAD_LENGTH);
    streetTex.albedoMap.offset.y = roadScroll;
    streetTex.roughnessMap.offset.y = roadScroll;
    streetTex.bumpMap.offset.y = roadScroll;
    sidewalkTex.offset.y = roadScroll * 2;
    curbTex.offset.x = distanceWalked * (16 / ROAD_LENGTH);

    // 2. Stream 12 unique Levinsky Street blocks BACKWARD (-Z) without repeating any business during the 1.5m film
    const totalSpan = bldgSpacing * cyclingBlocks.length;
    let closestBlockZ = 999;
    for (const blk of cyclingBlocks) {
      const z =
        (((blk.baseZ - distanceWalked + totalSpan * 0.5) % totalSpan) + totalSpan) % totalSpan -
        totalSpan * 0.5;
      blk.group.position.z = z;
      // Cull far blocks beyond fog horizon so 12 unique blocks render as fast as 4
      blk.group.visible = Math.abs(z) < 26;
      if (Math.abs(z) < Math.abs(closestBlockZ)) {
        closestBlockZ = z;
      }
    }

    // Move warm amber & teal Levinsky shop bounce lights with the passing storefronts
    lampLight.position.set(-2.6, 3.85, closestBlockZ + 0.8);
    lampLight.intensity = 11.8 + Math.sin(elapsed * 4.7) * 0.45;
    neonFillLight.position.set(2.8, 3.1, closestBlockZ - 1.4);

    // 3. Update slanted rain streaks
    const windTiltX = -0.12 - rainIntensity * 0.08;
    const windTiltZ = -0.1 - rainIntensity * 0.06;
    const activeRain = Math.floor(rainCount * (0.42 + rainIntensity * 0.58));
    rainMat.opacity = 0.22 + rainIntensity * 0.22;

    for (let i = 0; i < rainCount; i++) {
      if (i >= activeRain) {
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        rainMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      const spd = rainSpeed[i] * (0.85 + rainIntensity * 0.45);
      rainY[i] -= spd * dt;
      rainX[i] += windTiltX * spd * dt;
      rainZ[i] += (windTiltZ * spd - deltaWalk * 1.4) * dt;

      if (rainY[i] < 0) {
        rainY[i] = 6.8 + Math.random() * 2.4;
        rainX[i] = (Math.random() - 0.5) * 9.2;
        rainZ[i] = (Math.random() - 0.5) * 14;
      }

      _dummy.position.set(rainX[i], rainY[i], rainZ[i]);
      _dummy.rotation.set(windTiltZ, 0, -windTiltX);
      _dummy.scale.set(1, rainLen[i] * (0.8 + rainIntensity * 0.55), 1);
      _dummy.updateMatrix();
      rainMesh.setMatrixAt(i, _dummy.matrix);
    }
    rainMesh.instanceMatrix.needsUpdate = true;

    // 4. Update puddle ripples & footstep splash rings (streaming backward along -Z!)
    for (let i = 0; i < rippleCount; i++) {
      ripZ[i] -= deltaWalk;
      ripAge[i] += dt;

      if (i < AMBIENT_RIPPLES && ripAge[i] > ripMaxAge[i]) {
        ripAge[i] = 0;
        ripX[i] = (Math.random() - 0.5) * 5.2;
        ripZ[i] = (Math.random() - 0.5) * 7.5;
        ripMaxAge[i] = (0.42 + Math.random() * 0.35) / (0.8 + rainIntensity * 0.4);
        ripMaxScale[i] = 0.08 + Math.random() * 0.14;
      }

      const age = ripAge[i];
      const maxA = ripMaxAge[i];
      if (age < 0 || age > maxA) {
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        rippleMesh.setMatrixAt(i, _dummy.matrix);
      } else {
        const p = age / maxA;
        const sc = THREE.MathUtils.lerp(0.02, ripMaxScale[i], Math.sqrt(p));
        _dummy.position.set(ripX[i], 0.014, ripZ[i]);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(sc, 1, sc);
        _dummy.updateMatrix();
        rippleMesh.setMatrixAt(i, _dummy.matrix);

        const fade = (1.0 - p) * (i >= AMBIENT_RIPPLES ? 1.0 : 0.72);
        // Footstep splashes pick up rusty brown runoff water as the character heavily corrodes
        if (i >= AMBIENT_RIPPLES) {
          const rustTint = THREE.MathUtils.smoothstep(rustProgress, 0.3, 0.9);
          _rippleColor.setRGB(
            THREE.MathUtils.lerp(0.68, 0.74, rustTint) * fade,
            THREE.MathUtils.lerp(0.65, 0.34, rustTint) * fade,
            THREE.MathUtils.lerp(0.62, 0.16, rustTint) * fade
          );
        } else {
          _rippleColor.setRGB(0.68 * fade, 0.65 * fade, 0.62 * fade);
        }
        rippleMesh.setColorAt(i, _rippleColor);
      }
    }
    rippleMesh.instanceMatrix.needsUpdate = true;
    if (rippleMesh.instanceColor) rippleMesh.instanceColor.needsUpdate = true;

    // 5. Update dripping rainwater / rust droplets shedding off the character
    _dropColor.lerpColors(
      _cleanDropColor,
      _rustDropColor,
      THREE.MathUtils.smoothstep(rustProgress, 0.12, 0.85)
    );
    const anchorLen = dripAnchors.length;
    for (let i = 0; i < dripCount; i++) {
      if (!dripActive[i]) {
        dripTimer[i] -= dt * (0.7 + rainIntensity * 1.1);
        if (dripTimer[i] <= 0 && anchorLen > 0) {
          const anchor = dripAnchors[Math.floor(Math.random() * anchorLen)];
          anchor.getWorldPosition(_vec3);
          dripX[i] = _vec3.x + (Math.random() - 0.5) * 0.04;
          dripY[i] = _vec3.y;
          dripZ[i] = _vec3.z + (Math.random() - 0.5) * 0.04;
          dripVy[i] = -0.35 - Math.random() * 0.45;
          dripActive[i] = 1;
        }
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        dripMesh.setMatrixAt(i, _dummy.matrix);
      } else {
        dripVy[i] -= 7.2 * dt;
        dripY[i] += dripVy[i] * dt;
        dripZ[i] -= deltaWalk * 0.35;
        if (dripY[i] <= 0.02) {
          dripActive[i] = 0;
          dripTimer[i] = 0.18 + Math.random() * 0.95;
          _dummy.scale.set(0, 0, 0);
        } else {
          _dummy.position.set(dripX[i], dripY[i], dripZ[i]);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.setScalar(0.85 + Math.random() * 0.25);
        }
        _dummy.updateMatrix();
        dripMesh.setMatrixAt(i, _dummy.matrix);
        dripMesh.setColorAt(i, _dropColor);
      }
    }
    dripMesh.instanceMatrix.needsUpdate = true;
    if (dripMesh.instanceColor) dripMesh.instanceColor.needsUpdate = true;
  };

  const dispose = () => {
    for (const d of disposables) d.dispose();
  };

  return {
    group,
    lampLight,
    update,
    spawnFootstepSplash,
    dispose,
  };
}
