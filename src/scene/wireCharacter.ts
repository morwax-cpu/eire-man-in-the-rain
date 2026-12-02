import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WireMaterialBundle } from './rustMaterial';

export interface WireCharacterRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftForearm: THREE.Group;
  leftHand: THREE.Group;
  rightShoulder: THREE.Group;
  rightForearm: THREE.Group;
  rightHand: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  leftFoot: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  rightFoot: THREE.Group;
  dripAnchors: THREE.Object3D[];
  dispose: () => void;
}

export interface WalkStepEvents {
  leftFootStrike: boolean;
  rightFootStrike: boolean;
  strideSpeed: number;
}

function makeTube(
  points: THREE.Vector3[],
  radius: number,
  tubularSegments: number,
  radialSegments = 7,
  closed = false
): THREE.TubeGeometry {
  const curve = new THREE.CatmullRomCurve3(points, closed, 'catmullrom', 0.45);
  return new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, closed);
}

// Fine-gauge helical wire coil along Y axis
function makeHelix(
  yStart: number,
  yEnd: number,
  radiusStart: number,
  radiusEnd: number,
  turns: number,
  wireRadius: number,
  opts?: {
    xOffsetFn?: (t: number) => number;
    zOffsetFn?: (t: number) => number;
    wobble?: number;
    radialSegs?: number;
    phase?: number;
    bulgeFn?: (t: number) => number;
  }
): THREE.TubeGeometry {
  const steps = Math.max(24, Math.floor(turns * 14));
  const pts: THREE.Vector3[] = [];
  const wobble = opts?.wobble ?? 0;
  const phase = opts?.phase ?? 0;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = phase + t * turns * Math.PI * 2;
    const baseR = THREE.MathUtils.lerp(radiusStart, radiusEnd, t);
    const bulge = opts?.bulgeFn ? opts.bulgeFn(t) : 0;
    const r = Math.max(0.004, baseR + bulge + Math.sin(t * 17.3) * wobble);
    const y = THREE.MathUtils.lerp(yStart, yEnd, t);
    const ox = opts?.xOffsetFn ? opts.xOffsetFn(t) : 0;
    const oz = opts?.zOffsetFn ? opts.zOffsetFn(t) : 0;
    pts.push(new THREE.Vector3(ox + Math.cos(angle) * r, y, oz + Math.sin(angle) * r));
  }
  return makeTube(pts, wireRadius, Math.min(steps * 2, 240), opts?.radialSegs ?? 6, false);
}

function mergeTubes(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  if (!merged) {
    throw new Error('Failed to merge wire tube geometries');
  }
  return merged;
}

/**
 * Sculptural Open-Wire Head closely faithful to the original uploaded turnaround:
 * - Expressive open wire oval face + subtle double-plane profile arch & rear skull contour
 * - Prominent sculpted C-shaped wire EARS on both sides with inner fold & horizontal brow-temple bridge
 * - Two small, tightly-coiled flat wire-spiral EYES beneath the brow bar + vertical wire nose with tiny nostril curls (NO smile)
 */
function buildHeadMesh(materials: WireMaterialBundle): THREE.Group {
  const group = new THREE.Group();
  const primaryGeos: THREE.BufferGeometry[] = [];
  const bindingGeos: THREE.BufferGeometry[] = [];

  // 1. Primary sculpted face/jawline oval contour (tall expressive oval tapering smoothly to chin)
  const faceOval: THREE.Vector3[] = [];
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const jawTaper = Math.sin(a) < 0 ? 1.0 + Math.sin(a) * 0.24 : 1.0;
    const x = Math.cos(a) * 0.112 * jawTaper;
    const y = 0.168 + Math.sin(a) * 0.162;
    const z = 0.044 - Math.pow(Math.cos(a), 2) * 0.032 + (Math.sin(a) > 0 ? -0.012 : 0.008);
    faceOval.push(new THREE.Vector3(x, y, z));
  }
  primaryGeos.push(makeTube(faceOval, 0.0046, 68, 7, true));

  // 2. Signature secondary offset sculptural wire contour (gives the authentic airy double-oval profile seen in LEFT/RIGHT PROFILE)
  const backOval: THREE.Vector3[] = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const x = Math.cos(a) * 0.104;
    const y = 0.166 + Math.sin(a) * 0.15;
    const z = -0.036 - Math.sin(a) * 0.022 - Math.pow(Math.cos(a), 2) * 0.018;
    backOval.push(new THREE.Vector3(x, y, z));
  }
  primaryGeos.push(makeTube(backOval, 0.0038, 54, 6, true));

  // 3. Sagittal crown-to-nape-to-chin profile wire (gives full 3D depth from right-side camera)
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(0, 0.008, 0.046),
        new THREE.Vector3(0, 0.08, 0.064),
        new THREE.Vector3(0, 0.195, 0.062),
        new THREE.Vector3(0, 0.328, -0.01),
        new THREE.Vector3(0, 0.245, -0.092),
        new THREE.Vector3(0, 0.115, -0.086),
        new THREE.Vector3(0, 0.014, -0.012),
      ],
      0.004,
      58,
      6,
      true
    )
  );

  // 4. Compact, delicate sculpted C-shaped wire EARS (proportional and neatly tucked against face contour)
  for (const side of [-1, 1]) {
    primaryGeos.push(
      makeTube(
        [
          new THREE.Vector3(side * 0.106, 0.212, 0.01),
          new THREE.Vector3(side * 0.128, 0.214, -0.002),
          new THREE.Vector3(side * 0.134, 0.194, -0.01),
          new THREE.Vector3(side * 0.129, 0.168, -0.011),
          new THREE.Vector3(side * 0.118, 0.154, -0.004),
          new THREE.Vector3(side * 0.104, 0.158, 0.008),
        ],
        0.0034,
        28,
        6
      )
    );
    // Subtle inner ear curve
    bindingGeos.push(
      makeTube(
        [
          new THREE.Vector3(side * 0.112, 0.199, 0.005),
          new THREE.Vector3(side * 0.123, 0.192, -0.004),
          new THREE.Vector3(side * 0.12, 0.171, -0.004),
          new THREE.Vector3(side * 0.111, 0.168, 0.004),
        ],
        0.0024,
        14,
        5
      )
    );
  }

  // 5. Signature continuous horizontal brow / temple wire bar spanning neatly between the smaller ears
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(-0.124, 0.212, 0.002),
        new THREE.Vector3(-0.084, 0.214, 0.056),
        new THREE.Vector3(-0.044, 0.224, 0.068),
        new THREE.Vector3(0, 0.216, 0.074),
        new THREE.Vector3(0.044, 0.224, 0.068),
        new THREE.Vector3(0.084, 0.214, 0.056),
        new THREE.Vector3(0.124, 0.212, 0.002),
      ],
      0.0038,
      42,
      6
    )
  );

  // 6. Sculpted vertical wire NOSE dropping from brow bridge down to two tiny coiled nostril curls (exact turnaround detail!)
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(0, 0.216, 0.074),
        new THREE.Vector3(0, 0.165, 0.082),
        new THREE.Vector3(0, 0.122, 0.088),
        new THREE.Vector3(0.015, 0.116, 0.082),
        new THREE.Vector3(0.012, 0.104, 0.076),
        new THREE.Vector3(0, 0.11, 0.082),
        new THREE.Vector3(-0.012, 0.104, 0.076),
        new THREE.Vector3(-0.015, 0.116, 0.082),
        new THREE.Vector3(0, 0.122, 0.088),
      ],
      0.0033,
      36,
      5
    )
  );

  // 7. TWO small, crisp, tightly-coiled flat wire-spiral EYES (matching original coiled-spiral wire style, no smile!)
  const eyeCenters = [
    { cx: -0.044, cy: 0.194, dir: 1 },
    { cx: 0.044, cy: 0.194, dir: -1 },
  ];

  for (const eye of eyeCenters) {
    // Crisp circular outer wire eye frame (radius 0.022)
    const ringPts: THREE.Vector3[] = [];
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const ex = eye.cx + Math.cos(a) * 0.022;
      const ey = eye.cy + Math.sin(a) * 0.022;
      const ez = 0.074 - Math.abs(ex) * 0.18;
      ringPts.push(new THREE.Vector3(ex, ey, ez));
    }
    primaryGeos.push(makeTube(ringPts, 0.0036, 28, 6, true));

    // Tight, unmistakable flat concentric wire spiral inside each eye (3.4 crisp coils like the original!)
    const spiralPts: THREE.Vector3[] = [];
    const spiralTurns = 3.4;
    const spiralSteps = 48;
    for (let i = 0; i <= spiralSteps; i++) {
      const t = i / spiralSteps;
      const angle = eye.dir * t * spiralTurns * Math.PI * 2;
      const r = THREE.MathUtils.lerp(0.0022, 0.0195, t);
      const ex = eye.cx + Math.cos(angle) * r;
      const ey = eye.cy + Math.sin(angle) * r;
      const ez = 0.076 - Math.abs(ex) * 0.18 + (1.0 - t) * 0.0025;
      spiralPts.push(new THREE.Vector3(ex, ey, ez));
    }
    bindingGeos.push(makeTube(spiralPts, 0.0029, 58, 5));
  }

  // Tight wire binding wrap at chin/neck base
  bindingGeos.push(makeHelix(-0.014, 0.02, 0.014, 0.015, 3.2, 0.0034));

  const primaryMesh = new THREE.Mesh(mergeTubes(primaryGeos), materials.primarySteel);
  const bindingMesh = new THREE.Mesh(mergeTubes(bindingGeos), materials.bindingWire);
  primaryMesh.castShadow = true;
  primaryMesh.receiveShadow = true;
  bindingMesh.castShadow = true;
  bindingMesh.receiveShadow = true;
  group.add(primaryMesh, bindingMesh);

  return group;
}

/**
 * Open Wire Ribcage + Slender Exposed Waist Stem + Shoulder Crossbar + Coiled Neck
 * Faithfully matches the original uploaded turnaround:
 * - Distinct slim exposed vertical waist stem below the ribs (open negative space on left & right!)
 * - 7 symmetric pairs of crisp horizontal open-loop wire ribs extending cleanly from the spine
 * - Upper rectangular chest wire loop & crisp horizontal shoulder crossbar with slight tips
 */
function buildTorsoMesh(materials: WireMaterialBundle): THREE.Group {
  const group = new THREE.Group();
  const primaryGeos: THREE.BufferGeometry[] = [];
  const bindingGeos: THREE.BufferGeometry[] = [];

  // Gentle anatomical S-curve spine matching LEFT/RIGHT PROFILE of the original turnaround
  const spineZ = (t: number) => -0.028 - Math.sin(t * Math.PI) * 0.022 + Math.sin(t * Math.PI * 2) * 0.012;

  // 1. Central vertical spine wire running from narrow waist (y=0) up to neck base (y=0.56)
  const spinePts: THREE.Vector3[] = [];
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    spinePts.push(new THREE.Vector3(0, t * 0.56, spineZ(t)));
  }
  primaryGeos.push(makeTube(spinePts, 0.0054, 36, 7));

  // Fine coiled wire wrapped along the slender exposed waist stem (y=0.0..0.19) and dorsal spine
  bindingGeos.push(
    makeHelix(0.0, 0.54, 0.013, 0.012, 28.0, 0.0033, {
      zOffsetFn: (t) => spineZ(t),
      radialSegs: 5,
    })
  );

  // Subtle twin reinforcement vertical wire along the slender lower waist stem (keeps waist crisp & sculptural)
  for (const side of [-1, 1]) {
    primaryGeos.push(
      makeTube(
        [
          new THREE.Vector3(side * 0.012, -0.006, spineZ(0) + 0.008),
          new THREE.Vector3(side * 0.01, 0.095, spineZ(0.18) + 0.012),
          new THREE.Vector3(side * 0.016, 0.21, spineZ(0.38) + 0.014),
        ],
        0.0036,
        16,
        5
      )
    );
  }

  // 2. 7 crisp pairs of open horizontal-loop wire ribs (starting at y=0.205 so waist y=0..0.19 is unmistakably slender!)
  const ribSpecs = [
    { y: 0.455, spanX: 0.112, depthZ: 0.036 },
    { y: 0.415, spanX: 0.122, depthZ: 0.044 },
    { y: 0.375, spanX: 0.125, depthZ: 0.048 },
    { y: 0.335, spanX: 0.12, depthZ: 0.046 },
    { y: 0.295, spanX: 0.11, depthZ: 0.042 },
    { y: 0.255, spanX: 0.096, depthZ: 0.036 },
    { y: 0.215, spanX: 0.078, depthZ: 0.028 },
  ];

  for (const rib of ribSpecs) {
    const tSpine = rib.y / 0.56;
    const sz = spineZ(tSpine);
    for (const side of [-1, 1]) {
      // Hairpin horizontal rib loop extending smoothly outward and gently curving forward in 3D
      primaryGeos.push(
        makeTube(
          [
            new THREE.Vector3(0, rib.y + 0.006, sz),
            new THREE.Vector3(side * rib.spanX * 0.55, rib.y + 0.005, sz + rib.depthZ * 0.45),
            new THREE.Vector3(side * rib.spanX, rib.y, sz + rib.depthZ * 0.85),
            new THREE.Vector3(side * rib.spanX * 0.55, rib.y - 0.006, sz + rib.depthZ * 0.65),
            new THREE.Vector3(0, rib.y - 0.007, sz + 0.012),
          ],
          0.0038,
          24,
          6
        )
      );
    }
  }

  // 3. Signature upper chest open square wire frame directly under the clavicle (seen in FRONT & BACK!)
  const chestZ = spineZ(0.9) + 0.028;
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(-0.074, 0.542, chestZ - 0.01),
        new THREE.Vector3(-0.074, 0.478, chestZ + 0.014),
        new THREE.Vector3(0.074, 0.478, chestZ + 0.014),
        new THREE.Vector3(0.074, 0.542, chestZ - 0.01),
      ],
      0.004,
      24,
      6
    )
  );

  // 4. Crisp horizontal clavicle / shoulder crossbar with slight overhanging wire ends (x = ±0.215)
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(-0.218, 0.542, -0.01),
        new THREE.Vector3(-0.145, 0.548, 0.004),
        new THREE.Vector3(0, 0.548, 0.01),
        new THREE.Vector3(0.145, 0.548, 0.004),
        new THREE.Vector3(0.218, 0.542, -0.01),
      ],
      0.0054,
      32,
      7
    )
  );
  // Rear shoulder brace wire
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(-0.195, 0.542, -0.016),
        new THREE.Vector3(-0.085, 0.538, -0.042),
        new THREE.Vector3(0, 0.548, -0.038),
        new THREE.Vector3(0.085, 0.538, -0.042),
        new THREE.Vector3(0.195, 0.542, -0.016),
      ],
      0.0042,
      26,
      6
    )
  );

  // Small neat shoulder joint coil rings
  for (const side of [-1, 1]) {
    bindingGeos.push(
      makeHelix(0.525, 0.562, 0.017, 0.017, 3.2, 0.0036, {
        xOffsetFn: () => side * 0.195,
        zOffsetFn: () => -0.006,
      })
    );
  }

  // 5. Slender coiled neck stem rising cleanly from y = 0.545 to y = 0.68
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(0, 0.54, -0.028),
        new THREE.Vector3(0, 0.615, -0.012),
        new THREE.Vector3(0, 0.685, 0.002),
      ],
      0.005,
      14,
      7
    )
  );
  bindingGeos.push(
    makeHelix(0.556, 0.67, 0.0155, 0.013, 8.5, 0.0036, {
      zOffsetFn: (t) => THREE.MathUtils.lerp(-0.026, 0.0, t),
    })
  );

  const primaryMesh = new THREE.Mesh(mergeTubes(primaryGeos), materials.primarySteel);
  const bindingMesh = new THREE.Mesh(mergeTubes(bindingGeos), materials.bindingWire);
  primaryMesh.castShadow = true;
  primaryMesh.receiveShadow = true;
  bindingMesh.castShadow = true;
  bindingMesh.receiveShadow = true;
  group.add(primaryMesh, bindingMesh);

  return group;
}

/**
 * Compact, Narrow Sculpted U-Shaped Wire Pelvis & Waist-to-Hip Cradle
 * Directly matches the slender waist & tight inverted-V hip junction of the original turnaround!
 */
function buildPelvisMesh(materials: WireMaterialBundle): THREE.Group {
  const group = new THREE.Group();
  const primaryGeos: THREE.BufferGeometry[] = [];
  const bindingGeos: THREE.BufferGeometry[] = [];

  // Narrow sculpted U / heart-shaped open pelvic wire cradle right beneath the slender waist stem
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(-0.044, 0.036, -0.012),
        new THREE.Vector3(-0.062, -0.012, 0.016),
        new THREE.Vector3(-0.056, -0.054, 0.006),
        new THREE.Vector3(0.0, -0.034, -0.014),
        new THREE.Vector3(0.056, -0.054, 0.006),
        new THREE.Vector3(0.062, -0.012, 0.016),
        new THREE.Vector3(0.044, 0.036, -0.012),
        new THREE.Vector3(0.0, 0.048, -0.026),
      ],
      0.0046,
      42,
      6,
      true
    )
  );

  // Subtle horizontal lower-waist wire tie binding the waist stem cleanly into the pelvic loop
  bindingGeos.push(
    makeHelix(0.014, 0.054, 0.015, 0.014, 4.0, 0.0034, {
      zOffsetFn: () => -0.022,
    })
  );

  // Tightly wound angled hip joint coil collars at x = ±0.056 (narrow inverted-V thigh roots)
  for (const side of [-1, 1]) {
    bindingGeos.push(
      makeHelix(-0.064, -0.018, 0.018, 0.017, 4.2, 0.0036, {
        xOffsetFn: (t) => side * THREE.MathUtils.lerp(0.058, 0.05, t),
        zOffsetFn: () => 0.004,
      })
    );
  }

  const primaryMesh = new THREE.Mesh(mergeTubes(primaryGeos), materials.primarySteel);
  const bindingMesh = new THREE.Mesh(mergeTubes(bindingGeos), materials.bindingWire);
  primaryMesh.castShadow = true;
  primaryMesh.receiveShadow = true;
  bindingMesh.castShadow = true;
  bindingMesh.receiveShadow = true;
  group.add(primaryMesh, bindingMesh);

  return group;
}

/**
 * Slender tapered coiled Upper Arm (shoulder = 0, elbow = -0.34)
 */
function buildUpperArmMesh(side: -1 | 1, materials: WireMaterialBundle): THREE.Group {
  const group = new THREE.Group();
  const primaryGeos: THREE.BufferGeometry[] = [];
  const bindingGeos: THREE.BufferGeometry[] = [];

  // Straight thin steel core wire
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(0, 0.008, 0),
        new THREE.Vector3(side * 0.012, -0.17, 0.004),
        new THREE.Vector3(side * 0.016, -0.34, 0.008),
      ],
      0.0046,
      18,
      6
    )
  );

  // Sleek tapered coil (wider near deltoid/bicep, tapering cleanly to elbow)
  primaryGeos.push(
    makeHelix(-0.02, -0.315, 0.028, 0.016, 12.5, 0.0042, {
      xOffsetFn: (t) => side * t * 0.016,
      zOffsetFn: (t) => t * 0.008,
      bulgeFn: (t) => Math.sin(t * Math.PI) * 0.006,
      phase: side * 0.6,
    })
  );

  // Crisp circular elbow hinge ring
  const elbowPts: THREE.Vector3[] = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    elbowPts.push(
      new THREE.Vector3(
        side * 0.016 + Math.cos(a) * 0.015,
        -0.34 + Math.sin(a) * 0.015,
        0.008
      )
    );
  }
  bindingGeos.push(makeTube(elbowPts, 0.0038, 22, 5, true));

  const primaryMesh = new THREE.Mesh(mergeTubes(primaryGeos), materials.primarySteel);
  const bindingMesh = new THREE.Mesh(mergeTubes(bindingGeos), materials.bindingWire);
  primaryMesh.castShadow = true;
  primaryMesh.receiveShadow = true;
  bindingMesh.castShadow = true;
  bindingMesh.receiveShadow = true;
  group.add(primaryMesh, bindingMesh);

  return group;
}

/**
 * Slender finely-coiled Forearm (elbow = 0, wrist = -0.33)
 */
function buildForearmMesh(side: -1 | 1, materials: WireMaterialBundle): THREE.Group {
  const group = new THREE.Group();
  const primaryGeos: THREE.BufferGeometry[] = [];
  const bindingGeos: THREE.BufferGeometry[] = [];

  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(0, 0.008, 0),
        new THREE.Vector3(side * 0.004, -0.165, 0.01),
        new THREE.Vector3(side * 0.006, -0.33, 0.016),
      ],
      0.0044,
      16,
      6
    )
  );

  // Very fine, sleek continuous spring coil down forearm
  bindingGeos.push(
    makeHelix(-0.016, -0.312, 0.016, 0.012, 16.5, 0.0036, {
      xOffsetFn: (t) => side * t * 0.006,
      zOffsetFn: (t) => t * 0.016,
      radialSegs: 5,
    })
  );

  const primaryMesh = new THREE.Mesh(mergeTubes(primaryGeos), materials.primarySteel);
  const bindingMesh = new THREE.Mesh(mergeTubes(bindingGeos), materials.bindingWire);
  primaryMesh.castShadow = true;
  primaryMesh.receiveShadow = true;
  bindingMesh.castShadow = true;
  bindingMesh.receiveShadow = true;
  group.add(primaryMesh, bindingMesh);

  return group;
}

/**
 * Signature Handmade Wire Hand faithfully matching the original uploaded turnaround:
 * - Clean wire wrist collar + open semicircle wire palm arch
 * - Unmistakable circular wire THUMB LOOP jutting forward near the wrist/radial palm
 * - 4 short, tightly-coiled mini-spring FINGERS fanning cleanly from the palm arc,
 *   each terminating in a crisp tiny circular wire eyelet loop at the fingertip!
 */
function buildHandMesh(side: -1 | 1, materials: WireMaterialBundle): THREE.Group {
  const group = new THREE.Group();
  const primaryGeos: THREE.BufferGeometry[] = [];
  const bindingGeos: THREE.BufferGeometry[] = [];

  const inward = -side; // points slightly inward toward the body's centerline

  // 1. Neat wire wrist collar wrap
  bindingGeos.push(makeHelix(-0.014, 0.006, 0.0115, 0.011, 2.8, 0.0028, { radialSegs: 5 }));

  // 2. Open semicircular wire palm / knuckle arch (exact sculptural shape from FRONT/BACK turnaround!)
  const palmPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 18; i++) {
    const a = (i / 18) * Math.PI; // semicircle from front knuckle (+Z) around bottom to rear knuckle (-Z)
    const pz = Math.cos(a) * 0.03;
    const py = -0.016 - Math.sin(a) * 0.036;
    const px = inward * Math.sin(a) * 0.004;
    palmPts.push(new THREE.Vector3(px, py, pz));
  }
  // Close straight across the wrist-side bar of the palm
  palmPts.push(new THREE.Vector3(0, -0.006, -0.012));
  palmPts.push(new THREE.Vector3(0, -0.006, 0.012));
  primaryGeos.push(makeTube(palmPts, 0.0034, 34, 6, true));

  // 3. Signature Circular Wire THUMB LOOP jutting forward/upward on radial palm (exact turnaround detail!)
  const thumbRing: THREE.Vector3[] = [];
  const thumbCx = inward * 0.005;
  const thumbCy = -0.018;
  const thumbCz = 0.036;
  const thumbR = 0.0155;
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    thumbRing.push(
      new THREE.Vector3(
        thumbCx + Math.cos(a) * 0.002,
        thumbCy + Math.sin(a) * thumbR,
        thumbCz + Math.cos(a) * thumbR
      )
    );
  }
  primaryGeos.push(makeTube(thumbRing, 0.0033, 24, 6, true));

  // Helper to build a genuine tightly-coiled mini-spring finger + tiny round wire eyelet at the fingertip!
  const addCoiledSpringFinger = (cfg: {
    base: THREE.Vector3;
    splayZ: number;   // fan angle in Y-Z plane
    curlIn: number;   // slight natural inward curl toward palm
    length: number;   // coil spring length
    coilR: number;    // spring cylinder radius
    turns: number;    // tight helical coil turns
    tipLoopR: number; // tiny signature round wire loop at fingertip
  }) => {
    // Unit direction vector along finger axis
    const dir = new THREE.Vector3(
      inward * Math.sin(cfg.curlIn),
      -Math.cos(cfg.splayZ) * Math.cos(cfg.curlIn),
      Math.sin(cfg.splayZ) * Math.cos(cfg.curlIn)
    ).normalize();

    // Orthonormal basis (u, v) perpendicular to finger axis
    const refUp = new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(dir, refUp).normalize();
    const v = new THREE.Vector3().crossVectors(dir, u).normalize();

    // Tight mini-spring helix along finger axis
    const steps = Math.max(24, Math.floor(cfg.turns * 12));
    const coilPts: THREE.Vector3[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ang = t * cfg.turns * Math.PI * 2;
      const r = cfg.coilR * THREE.MathUtils.lerp(1.04, 0.88, t);
      const center = cfg.base.clone().addScaledVector(dir, t * cfg.length);
      center.addScaledVector(u, Math.cos(ang) * r);
      center.addScaledVector(v, Math.sin(ang) * r);
      coilPts.push(center);
    }
    bindingGeos.push(makeTube(coilPts, 0.0025, Math.min(steps * 2, 96), 5, false));

    // Tiny signature circular wire eyelet loop right at the tip of the coiled finger!
    const tipCenter = cfg.base.clone().addScaledVector(dir, cfg.length + cfg.tipLoopR * 0.85);
    const tipPts: THREE.Vector3[] = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const pt = tipCenter
        .clone()
        .addScaledVector(dir, Math.sin(a) * cfg.tipLoopR)
        .addScaledVector(u, Math.cos(a) * cfg.tipLoopR);
      tipPts.push(pt);
    }
    primaryGeos.push(makeTube(tipPts, 0.0026, 18, 5, true));
  };

  // 4. Four fanned tightly-coiled mini-spring fingers around the bottom arc of the palm
  // Index finger
  addCoiledSpringFinger({
    base: new THREE.Vector3(inward * 0.002, -0.044, 0.025),
    splayZ: 0.42,
    curlIn: 0.14,
    length: 0.038,
    coilR: 0.0062,
    turns: 3.6,
    tipLoopR: 0.0068,
  });

  // Middle finger (longest)
  addCoiledSpringFinger({
    base: new THREE.Vector3(inward * 0.003, -0.052, 0.008),
    splayZ: 0.12,
    curlIn: 0.18,
    length: 0.044,
    coilR: 0.0064,
    turns: 4.0,
    tipLoopR: 0.007,
  });

  // Ring finger
  addCoiledSpringFinger({
    base: new THREE.Vector3(inward * 0.003, -0.051, -0.01),
    splayZ: -0.16,
    curlIn: 0.22,
    length: 0.04,
    coilR: 0.0061,
    turns: 3.6,
    tipLoopR: 0.0066,
  });

  // Pinky finger
  addCoiledSpringFinger({
    base: new THREE.Vector3(inward * 0.003, -0.043, -0.026),
    splayZ: -0.44,
    curlIn: 0.26,
    length: 0.032,
    coilR: 0.0056,
    turns: 3.2,
    tipLoopR: 0.006,
  });

  const primaryMesh = new THREE.Mesh(mergeTubes(primaryGeos), materials.primarySteel);
  const bindingMesh = new THREE.Mesh(mergeTubes(bindingGeos), materials.bindingWire);
  primaryMesh.castShadow = true;
  primaryMesh.receiveShadow = true;
  bindingMesh.castShadow = true;
  bindingMesh.receiveShadow = true;
  group.add(primaryMesh, bindingMesh);

  return group;
}

/**
 * Sleek, tapered coiled Thigh + iconic distinct circular wire Knee Hinge Ring
 */
function buildThighMesh(side: -1 | 1, materials: WireMaterialBundle): THREE.Group {
  const group = new THREE.Group();
  const primaryGeos: THREE.BufferGeometry[] = [];
  const bindingGeos: THREE.BufferGeometry[] = [];

  // Slender straight femur wire angling slightly outward in an inverted-V from the narrow waist/pelvis
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(0, 0.008, 0),
        new THREE.Vector3(side * 0.024, -0.225, 0.006),
        new THREE.Vector3(side * 0.044, -0.45, 0.004),
      ],
      0.0052,
      20,
      7
    )
  );

  // Clean, sleek tapered helical wire coil along thigh
  primaryGeos.push(
    makeHelix(-0.025, -0.415, 0.032, 0.02, 15.0, 0.0043, {
      xOffsetFn: (t) => side * t * 0.044,
      zOffsetFn: (t) => Math.sin(t * Math.PI) * 0.006,
      bulgeFn: (t) => Math.sin(t * Math.PI) * 0.005,
      phase: side * 0.4,
    })
  );

  // Signature crisp circular wire KNEE HINGE RING (clearly readable in profile & 3/4 view!)
  const kneeRingA: THREE.Vector3[] = [];
  const kneeRingB: THREE.Vector3[] = [];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    kneeRingA.push(
      new THREE.Vector3(
        side * 0.044 + Math.cos(a) * 0.022,
        -0.45 + Math.sin(a) * 0.022,
        0.004 + Math.sin(a) * 0.008
      )
    );
    kneeRingB.push(
      new THREE.Vector3(
        side * 0.044,
        -0.45 + Math.sin(a) * 0.021,
        0.004 + Math.cos(a) * 0.021
      )
    );
  }
  primaryGeos.push(makeTube(kneeRingA, 0.0042, 26, 6, true));
  bindingGeos.push(makeTube(kneeRingB, 0.0038, 26, 6, true));

  const primaryMesh = new THREE.Mesh(mergeTubes(primaryGeos), materials.primarySteel);
  const bindingMesh = new THREE.Mesh(mergeTubes(bindingGeos), materials.bindingWire);
  primaryMesh.castShadow = true;
  primaryMesh.receiveShadow = true;
  bindingMesh.castShadow = true;
  bindingMesh.receiveShadow = true;
  group.add(primaryMesh, bindingMesh);

  return group;
}

/**
 * Ultra-sleek slender straight steel Shin wrapped in fine dense spring coil
 */
function buildShinMesh(side: -1 | 1, materials: WireMaterialBundle): THREE.Group {
  const group = new THREE.Group();
  const primaryGeos: THREE.BufferGeometry[] = [];
  const bindingGeos: THREE.BufferGeometry[] = [];

  // Straight inner steel tibia wire
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(0, 0.012, 0),
        new THREE.Vector3(side * 0.003, -0.235, -0.003),
        new THREE.Vector3(side * 0.005, -0.47, 0),
      ],
      0.005,
      18,
      7
    )
  );

  // Very fine, ultra-sleek continuous spring coil all the way down the shin
  bindingGeos.push(
    makeHelix(-0.022, -0.455, 0.0155, 0.0115, 26.0, 0.0035, {
      xOffsetFn: (t) => side * t * 0.005,
      radialSegs: 5,
    })
  );

  // Small ankle joint ring
  const anklePts: THREE.Vector3[] = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    anklePts.push(new THREE.Vector3(side * 0.005 + Math.cos(a) * 0.014, -0.47, Math.sin(a) * 0.014));
  }
  primaryGeos.push(makeTube(anklePts, 0.0038, 22, 5, true));

  const primaryMesh = new THREE.Mesh(mergeTubes(primaryGeos), materials.primarySteel);
  const bindingMesh = new THREE.Mesh(mergeTubes(bindingGeos), materials.bindingWire);
  primaryMesh.castShadow = true;
  primaryMesh.receiveShadow = true;
  bindingMesh.castShadow = true;
  bindingMesh.receiveShadow = true;
  group.add(primaryMesh, bindingMesh);

  return group;
}

/**
 * Sleek Flat Rounded-Shoe Open-Wire Foot matching the reference video (00:00 - 00:09):
 * Clean rounded shoe-sole perimeter wire, arched instep wire bridge, and parallel wire toe bars!
 */
function buildFootMesh(_side: -1 | 1, materials: WireMaterialBundle): THREE.Group {
  const group = new THREE.Group();
  const primaryGeos: THREE.BufferGeometry[] = [];
  const bindingGeos: THREE.BufferGeometry[] = [];

  const soleY = -0.058;
  const upperY = -0.026;

  // 1. Sleek flat rounded-shoe lower sole loop (heel at z=-0.065, rounded toe at z=+0.175)
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(-0.044, soleY, -0.055),
        new THREE.Vector3(0.0, soleY, -0.072),
        new THREE.Vector3(0.044, soleY, -0.055),
        new THREE.Vector3(0.056, soleY, 0.065),
        new THREE.Vector3(0.052, soleY, 0.145),
        new THREE.Vector3(0.0, soleY, 0.175),
        new THREE.Vector3(-0.052, soleY, 0.145),
        new THREE.Vector3(-0.056, soleY, 0.065),
      ],
      0.0046,
      48,
      7,
      true
    )
  );

  // 2. Upper rounded shoe-rim loop giving a clean sculptural open-cage sandal/shoe silhouette
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(-0.036, upperY, -0.044),
        new THREE.Vector3(0.0, upperY, -0.058),
        new THREE.Vector3(0.036, upperY, -0.044),
        new THREE.Vector3(0.046, upperY, 0.065),
        new THREE.Vector3(0.042, soleY + 0.014, 0.142),
        new THREE.Vector3(0.0, soleY + 0.014, 0.165),
        new THREE.Vector3(-0.042, soleY + 0.014, 0.142),
        new THREE.Vector3(-0.046, upperY, 0.065),
      ],
      0.0038,
      44,
      6,
      true
    )
  );

  // 3. Arched ankle-to-toe instep struts
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(0, 0.004, 0),
        new THREE.Vector3(-0.028, upperY + 0.004, 0.068),
        new THREE.Vector3(-0.034, soleY, 0.148),
      ],
      0.004,
      18,
      6
    )
  );
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(0, 0.004, 0),
        new THREE.Vector3(0.028, upperY + 0.004, 0.068),
        new THREE.Vector3(0.034, soleY, 0.148),
      ],
      0.004,
      18,
      6
    )
  );
  // Heel vertical post
  primaryGeos.push(
    makeTube(
      [
        new THREE.Vector3(0, 0.004, 0),
        new THREE.Vector3(0, upperY, -0.046),
        new THREE.Vector3(0, soleY, -0.064),
      ],
      0.0042,
      14,
      6
    )
  );

  // 4. Clean parallel wire cross-bars across the sole (matches the reference video's crisp flat foot grid!)
  for (const bz of [-0.02, 0.03, 0.08, 0.125]) {
    const hw = bz > 0.11 ? 0.045 : 0.05;
    bindingGeos.push(
      makeTube(
        [
          new THREE.Vector3(-hw, soleY, bz),
          new THREE.Vector3(0, soleY + 0.003, bz),
          new THREE.Vector3(hw, soleY, bz),
        ],
        0.0034,
        10,
        5
      )
    );
  }

  const primaryMesh = new THREE.Mesh(mergeTubes(primaryGeos), materials.primarySteel);
  const bindingMesh = new THREE.Mesh(mergeTubes(bindingGeos), materials.bindingWire);
  primaryMesh.castShadow = true;
  primaryMesh.receiveShadow = true;
  bindingMesh.castShadow = true;
  bindingMesh.receiveShadow = true;
  group.add(primaryMesh, bindingMesh);

  return group;
}

export function createWireCharacter(materials: WireMaterialBundle): WireCharacterRig {
  const root = new THREE.Group();

  // Pelvis sits at y = 1.02 so flat wire soles rest flush on y = 0
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 1.02, 0);
  pelvis.add(buildPelvisMesh(materials));
  root.add(pelvis);

  // Torso attached to top of pelvis
  const torso = new THREE.Group();
  torso.position.set(0, 0.04, 0);
  torso.add(buildTorsoMesh(materials));
  pelvis.add(torso);

  // Neck + Head at top of torso
  const neck = new THREE.Group();
  neck.position.set(0, 0.675, 0.002);
  torso.add(neck);

  const head = buildHeadMesh(materials);
  head.rotation.x = 0.05;
  neck.add(head);

  // Left & Right Arms at clavicle ends (x = ±0.195, y = 0.542)
  const leftShoulder = new THREE.Group();
  leftShoulder.position.set(-0.195, 0.542, -0.006);
  leftShoulder.add(buildUpperArmMesh(-1, materials));
  torso.add(leftShoulder);

  const leftForearm = new THREE.Group();
  leftForearm.position.set(-0.016, -0.34, 0.008);
  leftForearm.add(buildForearmMesh(-1, materials));
  leftShoulder.add(leftForearm);

  const leftHand = new THREE.Group();
  leftHand.position.set(-0.006, -0.33, 0.016);
  leftHand.add(buildHandMesh(-1, materials));
  leftForearm.add(leftHand);

  const rightShoulder = new THREE.Group();
  rightShoulder.position.set(0.195, 0.542, -0.006);
  rightShoulder.add(buildUpperArmMesh(1, materials));
  torso.add(rightShoulder);

  const rightForearm = new THREE.Group();
  rightForearm.position.set(0.016, -0.34, 0.008);
  rightForearm.add(buildForearmMesh(1, materials));
  rightShoulder.add(rightForearm);

  const rightHand = new THREE.Group();
  rightHand.position.set(0.006, -0.33, 0.016);
  rightHand.add(buildHandMesh(1, materials));
  rightForearm.add(rightHand);

  // Left & Right Legs (narrow waist-hip origin flaring gently in inverted-V to knees like the original turnaround!)
  const leftHip = new THREE.Group();
  leftHip.position.set(-0.056, -0.045, 0.004);
  leftHip.add(buildThighMesh(-1, materials));
  pelvis.add(leftHip);

  const leftKnee = new THREE.Group();
  leftKnee.position.set(-0.044, -0.45, 0.004);
  leftKnee.add(buildShinMesh(-1, materials));
  leftHip.add(leftKnee);

  const leftFoot = new THREE.Group();
  leftFoot.position.set(-0.005, -0.47, 0);
  leftFoot.add(buildFootMesh(-1, materials));
  leftKnee.add(leftFoot);

  const rightHip = new THREE.Group();
  rightHip.position.set(0.056, -0.045, 0.004);
  rightHip.add(buildThighMesh(1, materials));
  pelvis.add(rightHip);

  const rightKnee = new THREE.Group();
  rightKnee.position.set(0.044, -0.45, 0.004);
  rightKnee.add(buildShinMesh(1, materials));
  rightHip.add(rightKnee);

  const rightFoot = new THREE.Group();
  rightFoot.position.set(0.005, -0.47, 0);
  rightFoot.add(buildFootMesh(1, materials));
  rightKnee.add(rightFoot);

  // Drip anchors on wire sculpture for falling rainwater / rust droplets
  const dripAnchors: THREE.Object3D[] = [];
  const addAnchor = (parent: THREE.Object3D, x: number, y: number, z: number) => {
    const a = new THREE.Object3D();
    a.position.set(x, y, z);
    parent.add(a);
    dripAnchors.push(a);
  };
  addAnchor(head, 0, 0.02, 0.04);
  addAnchor(leftShoulder, -0.015, -0.04, 0.01);
  addAnchor(rightShoulder, 0.015, -0.04, 0.01);
  addAnchor(leftForearm, -0.01, -0.02, 0.01);
  addAnchor(rightForearm, 0.01, -0.02, 0.01);
  addAnchor(leftHand, 0, -0.14, 0.01);
  addAnchor(rightHand, 0, -0.14, 0.01);
  addAnchor(torso, -0.13, 0.34, 0.02);
  addAnchor(torso, 0.13, 0.34, 0.02);
  addAnchor(leftKnee, 0, -0.02, 0.015);
  addAnchor(rightKnee, 0, -0.02, 0.015);

  const dispose = () => {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry.dispose();
      }
    });
  };

  return {
    root,
    pelvis,
    torso,
    neck,
    head,
    leftShoulder,
    leftForearm,
    leftHand,
    rightShoulder,
    rightForearm,
    rightHand,
    leftHip,
    leftKnee,
    leftFoot,
    rightHip,
    rightKnee,
    rightFoot,
    dripAnchors,
    dispose,
  };
}

let prevHalfCycle = -1;

export function resetWalkEventTracker() {
  prevHalfCycle = -1;
}

// Pre-allocated scratch vectors for exact world-space sole grounding (zero GC in render loop)
const _soleLocalPts = [
  new THREE.Vector3(0, -0.063, -0.072),   // heel
  new THREE.Vector3(-0.052, -0.063, 0.08), // outer ball
  new THREE.Vector3(0.052, -0.063, 0.08),  // inner ball
  new THREE.Vector3(0, -0.063, 0.175),    // toe tip
];
const _soleProbe = new THREE.Vector3();

/**
 * Progressive FORWARD (+Z) walk cycle:
 * - Starts smooth, upright, and fluid in clean raw iron.
 * - As rain corrosion spreads, progressively breaks down into a visibly broken,
 *   asymmetric limping, stuttering, clumsy gait (seized right knee, outward leg drag,
 *   pelvic lurch, slight tired lean, crooked head tilt, and locked clumsy arms) while
 *   keeping both wire soles strictly grounded above y = 0 so feet NEVER clip into the floor.
 */
export function updateWireCharacterWalk(
  rig: WireCharacterRig,
  walkPhase: number,
  rustProgress: number
): WalkStepEvents {
  // Corrosion severity curve: gentle onset around 14%, heavily broken & limping past 55%
  const stiff = THREE.MathUtils.smoothstep(rustProgress, 0.12, 0.96);
  const broken = stiff * stiff; // stronger mechanical seizure & clumsiness in later rust stages

  const strideAmp = THREE.MathUtils.lerp(1.0, 0.56, stiff);

  // Asymmetric mechanical hitch & rusty joint stutter in the walk phase
  const limpWarp =
    stiff * (0.24 * Math.sin(walkPhase) - 0.15 * Math.sin(walkPhase * 2.0)) +
    broken * 0.14 * Math.sin(walkPhase * 3.0) * Math.cos(walkPhase * 5.0);
  const phase = walkPhase + limpWarp;

  const sL = Math.sin(phase);
  const cL = Math.cos(phase);
  const sR = Math.sin(phase + Math.PI);
  const cR = Math.cos(phase + Math.PI);

  // Forward stride speed slows dramatically and hesitates whenever the corroded right leg drags forward
  const hitchSlowdown = 1.0 - stiff * 0.34 * Math.max(0, cR);
  const strideSpeed = THREE.MathUtils.lerp(1.26, 0.46, stiff) * hitchSlowdown;

  // Sharp mechanical jitter impulses simulating seized rusty wire joints catching and popping
  const jointJerks =
    broken *
    (Math.pow(Math.max(0, Math.sin(walkPhase * 3.0)), 4) -
      Math.pow(Math.max(0, Math.sin(walkPhase * 5.0 + 0.9)), 4));

  // Heel strike detection right as forward leg plants (phase = pi/2, 3pi/2)
  const halfCycle = Math.floor((phase - Math.PI * 0.48) / Math.PI);
  let leftFootStrike = false;
  let rightFootStrike = false;
  if (prevHalfCycle !== -1 && halfCycle !== prevHalfCycle) {
    if (((halfCycle % 2) + 2) % 2 === 0) leftFootStrike = true;
    else rightFootStrike = true;
  }
  prevHalfCycle = halfCycle;

  // Pelvis: asymmetric limp sway & rolling hip tilt (final Y height is locked to ground contact below!)
  const clumsyLurch = stiff * (0.048 * sR + 0.022 * Math.sin(phase * 2.0));
  rig.pelvis.position.y = 1.02;
  rig.pelvis.position.x = -sL * 0.018 * strideAmp + clumsyLurch;
  rig.pelvis.rotation.z =
    -cL * 0.026 * strideAmp + stiff * (0.11 + 0.125 * Math.max(0, sR) - 0.055 * Math.max(0, sL));
  rig.pelvis.rotation.y = sL * 0.07 * strideAmp + stiff * (0.12 * sR + 0.06 * jointJerks);

  // Torso: stays mostly upright with ONLY a slight tired forward lean, plus crooked lateral limp sway
  rig.torso.rotation.x =
    0.03 +
    stiff * 0.095 +
    Math.abs(sL) * 0.012 +
    stiff * Math.max(0, sR) * 0.045 +
    jointJerks * 0.032;
  rig.torso.rotation.y = -sL * 0.1 * strideAmp - stiff * (0.13 + 0.11 * sR);
  rig.torso.rotation.z =
    cL * 0.02 * strideAmp - stiff * (0.13 + 0.11 * Math.max(0, sR)) + jointJerks * 0.045;

  // Head & Neck: only a slight forward dip so the face remains clearly visible, with crooked puppet-like tilt & bobble
  rig.neck.rotation.x =
    0.01 +
    stiff * 0.085 +
    Math.sin(phase * 2.0 - 0.4) * (0.012 + stiff * 0.035) +
    jointJerks * 0.04;
  rig.neck.rotation.y =
    Math.sin(phase * 0.4) * 0.06 * (1.0 - stiff * 0.4) + stiff * (0.12 + 0.1 * Math.sin(phase));
  rig.neck.rotation.z =
    Math.sin(phase) * 0.018 + stiff * (0.18 + 0.08 * Math.cos(phase)) - jointJerks * 0.06;

  // Legs: Forward swing bends knee cleanly backward (cos > 0), stance leg drives body FORWARD (cos < 0)
  const leftSwing = Math.max(0, cL);
  const rightSwing = Math.max(0, cR);

  // LEFT LEG (compensating leg: heavier knee buckle when catching weight creates natural limp drop)
  const leftBuckle = stiff * Math.pow(Math.max(0, -cL), 1.3) * 0.28;
  rig.leftHip.rotation.x = -sL * 0.42 * strideAmp - stiff * 0.06;
  rig.leftHip.rotation.z = stiff * (0.04 + leftSwing * 0.055);
  rig.leftKnee.rotation.x =
    Math.pow(leftSwing, 0.85) * 0.72 * strideAmp + 0.035 + leftBuckle + stiff * 0.08;
  const leftAnkleRoll = sL > 0 ? -sL * 0.13 : -sL * 0.14;
  rig.leftFoot.rotation.x =
    -(rig.leftHip.rotation.x + rig.leftKnee.rotation.x) * THREE.MathUtils.lerp(0.9, 0.76, stiff) +
    leftAnkleRoll * strideAmp;

  // RIGHT LEG (badly corroded limping leg facing the right-side camera: seized knee + clumsy outward swing/drag!)
  const rightStrideMult = THREE.MathUtils.lerp(1.0, 0.54, stiff);
  rig.rightHip.rotation.x =
    -sR * 0.42 * strideAmp * rightStrideMult + stiff * 0.05 + jointJerks * 0.065;
  // Clumsy outward circumduction arc as the stiff rusty leg drags forward
  rig.rightHip.rotation.z = -stiff * (0.08 + Math.pow(rightSwing, 0.7) * 0.18);
  // Seized rusty knee loses smooth flexion, locking stiffly with a jerky catch
  const rightKneeFlex =
    Math.pow(rightSwing, 0.85) * 0.72 * strideAmp * THREE.MathUtils.lerp(1.0, 0.28, stiff);
  rig.rightKnee.rotation.x =
    rightKneeFlex + 0.035 + stiff * 0.17 + Math.abs(jointJerks) * 0.08;
  const rightAnkleRoll = sR > 0 ? -sR * 0.13 : -sR * 0.14;
  // Slight stiff toe-droop on the dragging right foot while staying above the stone surface
  rig.rightFoot.rotation.x =
    -(rig.rightHip.rotation.x + rig.rightKnee.rotation.x) * THREE.MathUtils.lerp(0.9, 0.62, stiff) +
    rightAnkleRoll * strideAmp +
    stiff * 0.1 * rightSwing;

  // Arms: Graceful opposite counter-swing early -> broken, asymmetric, clumsy balance-flail & seized elbow when rusted
  const armAmp = THREE.MathUtils.lerp(0.34, 0.11, stiff);

  // Left arm hangs out awkwardly trying to counterbalance the limp
  rig.leftShoulder.rotation.x =
    sL * armAmp + 0.03 + stiff * (0.2 + 0.17 * Math.sin(phase - 0.7));
  rig.leftShoulder.rotation.z = 0.045 + stiff * (0.2 + 0.12 * Math.max(0, sR));
  rig.leftForearm.rotation.x =
    -0.15 - Math.max(0, -sL) * 0.24 * strideAmp - stiff * (0.36 + 0.14 * Math.sin(phase * 2.0));
  rig.leftHand.rotation.x = -0.04 + cL * 0.05 * strideAmp + stiff * 0.24;
  rig.leftHand.rotation.z = stiff * 0.18 * Math.sin(phase);

  // Right arm (closest to right-side camera): seizes crookedly forward/outward with rigid rusted elbow & twitch
  rig.rightShoulder.rotation.x =
    sR * armAmp * THREE.MathUtils.lerp(1.0, 0.25, stiff) + 0.03 + stiff * 0.25 + jointJerks * 0.08;
  rig.rightShoulder.rotation.z = -0.045 - stiff * (0.17 + 0.08 * Math.abs(sR));
  rig.rightForearm.rotation.x =
    -0.15 -
    Math.max(0, -sR) * 0.24 * strideAmp * THREE.MathUtils.lerp(1.0, 0.3, stiff) -
    stiff * 0.58 -
    jointJerks * 0.09;
  rig.rightHand.rotation.x = -0.04 + cR * 0.05 * strideAmp + stiff * 0.3;
  rig.rightHand.rotation.z = -stiff * (0.16 + 0.08 * jointJerks);

  // EXACT WORLD-SPACE SOLE GROUNDING:
  // Compute the lowest point across heel, ball, and toe of BOTH wire feet and seat it flush on y = 0.005
  // so feet NEVER clip or disappear into the wet Levinsky paving stones!
  rig.root.updateMatrixWorld(true);
  let minFootY = Infinity;
  for (let i = 0; i < _soleLocalPts.length; i++) {
    _soleProbe.copy(_soleLocalPts[i]).applyMatrix4(rig.leftFoot.matrixWorld);
    if (_soleProbe.y < minFootY) minFootY = _soleProbe.y;
    _soleProbe.copy(_soleLocalPts[i]).applyMatrix4(rig.rightFoot.matrixWorld);
    if (_soleProbe.y < minFootY) minFootY = _soleProbe.y;
  }
  if (Number.isFinite(minFootY)) {
    rig.pelvis.position.y += 0.005 - minFootY;
  }

  return { leftFootStrike, rightFootStrike, strideSpeed };
}
