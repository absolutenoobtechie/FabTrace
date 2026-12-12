// FABTRACE 3D Twin & Architectural Campus (Three.js 0.170.0 via importmap).
// Pure ES Module — zero bundler, lazy-loaded with automatic 2D fallback when
// WebGL or external CDN scripts are unavailable (e.g., offline).
//
// Strict Engine Contract (v2.1.0):
// - Never imports engine/sim.js or engine/controller.js.
// - Only reads public fields from the engine `snapshot` passed into `update()`.
// - Never reveals or hints at hidden simulator fault truth.

let threePromise = null;

function hasWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}

export async function loadThree() {
  if (!hasWebGL()) return null;
  if (!threePromise) {
    threePromise = Promise.all([
      import('three'),
      import('three/addons/controls/OrbitControls.js'),
    ])
      .then(([THREE, controls]) => ({ THREE, OrbitControls: controls.OrbitControls }))
      .catch(() => null);
  }
  return threePromise;
}

const finite = v => Number.isFinite(v);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Palette aligned with FABTRACE warm-paper & editorial blueprint identity.
const COLORS = {
  bg: 0xf3ece0,
  plinth: 0xe6dccb,
  plinthEdge: 0xd0c1aa,
  gridMajor: 0xc2b39c,
  gridMinor: 0xd8cbb6,
  wall: 0xfbf8f2,
  wallSide: 0xe5dac8,
  steel: 0x3b3933,
  steelLight: 0x6f675b,
  upwBlue: 0x1a8cff,
  upwBright: 0x4cc3ff,
  upwDeep: 0x0e5ca8,
  reclaimTeal: 0x1e9e89,
  reclaimBright: 0x56c7b4,
  alertOrange: 0xee5a24,
  beaconA: 0x00c2ff,
  beaconB: 0xff6b2b,
  dimTool: 0x8e8679,
  glassTint: 0xd9eef5,
  reclaimGlass: 0xd6efe8,
  dryWarn: 0xe08e26,
};

// Build a smooth piecewise-linear 3D path helper for instanced water pulses.
function buildPathHelper(THREE, pts) {
  const vecs = pts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const segs = [];
  let total = 0;
  for (let i = 1; i < vecs.length; i += 1) {
    const len = vecs[i].distanceTo(vecs[i - 1]);
    segs.push({ a: vecs[i - 1], b: vecs[i], len });
    total += len;
  }
  return {
    vecs,
    total: Math.max(0.001, total),
    sample(s, out) {
      let d = ((s % 1) + 1) % 1 * this.total;
      for (const seg of segs) {
        if (d <= seg.len) {
          const k = seg.len > 0 ? d / seg.len : 0;
          return out.lerpVectors(seg.a, seg.b, k);
        }
        d -= seg.len;
      }
      return out.copy(vecs[vecs.length - 1]);
    },
    tangent(s, out) {
      let d = ((s % 1) + 1) % 1 * this.total;
      for (const seg of segs) {
        if (d <= seg.len) {
          return out.subVectors(seg.b, seg.a).normalize();
        }
        d -= seg.len;
      }
      const last = segs[segs.length - 1];
      return out.subVectors(last.b, last.a).normalize();
    },
  };
}

// Create a crisp 3D pipe tube along waypoints.
function createPipeMesh(THREE, pts, radius, material) {
  const group = new THREE.Group();
  const up = new THREE.Vector3(0, 1, 0);
  const jointGeo = new THREE.SphereGeometry(radius * 1.15, 10, 10);
  for (let i = 1; i < pts.length; i += 1) {
    const a = new THREE.Vector3(...pts[i - 1]);
    const b = new THREE.Vector3(...pts[i]);
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 0.001) continue;
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 10), material);
    cyl.position.addVectors(a, b).multiplyScalar(0.5);
    cyl.quaternion.setFromUnitVectors(up, dir.normalize());
    cyl.castShadow = true;
    cyl.receiveShadow = true;
    group.add(cyl);
    if (i < pts.length - 1) {
      const joint = new THREE.Mesh(jointGeo, material);
      joint.position.copy(b);
      group.add(joint);
    }
  }
  return group;
}

function attachLighting(THREE, scene) {
  const hemi = new THREE.HemisphereLight(0xfffaf0, 0xcabaa2, 1.05);
  hemi.position.set(0, 20, 0);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff5e4, 1.35);
  sun.position.set(16, 26, 14);
  sun.castShadow = true;
  sun.shadow.mapSize.width = 1024;
  sun.shadow.mapSize.height = 1024;
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 65;
  const d = 18;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0xaadce8, 0.45);
  rim.position.set(-14, 10, -12);
  scene.add(rim);
}

// ============================================================================
// FEATURE 1: EXPLORABLE 3D ARCHITECTURAL CAMPUS ENTRANCE (#entranceView)
// ============================================================================

export function createEntrance3D({ host, stage, pins, onChoose, onHover, onFallback }) {
  let disposed = false;
  let paused = false;
  let raf = 0;
  let externalHighlight = null;
  let hoveredId = null;
  let ready = false;
  let renderer = null;
  let resizeObserver = null;
  let cleanupListeners = () => {};

  const api = {
    highlight(id) { externalHighlight = id || null; },
    pause() { paused = true; },
    resume() { paused = false; },
    isReady() { return ready; },
    destroy() {
      disposed = true;
      paused = true;
      cancelAnimationFrame(raf);
      cleanupListeners();
      resizeObserver?.disconnect();
      if (renderer) {
        renderer.dispose();
        renderer.domElement?.remove();
      }
      if (host) host.innerHTML = '';
    },
  };

  loadThree().then(lib => {
    if (disposed) return;
    if (!lib || !host) {
      onFallback?.('Three.js or WebGL unavailable');
      return;
    }
    const { THREE, OrbitControls } = lib;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(COLORS.bg);
    scene.fog = new THREE.Fog(COLORS.bg, 34, 68);

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 120);
    camera.position.set(16.5, 13.5, 17.5);

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.domElement.className = 'ent-3d-canvas';
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.set(-1.5, 0.8, 0.5);
    controls.minDistance = 13;
    controls.maxDistance = 36;
    controls.minPolarAngle = Math.PI * 0.16;
    controls.maxPolarAngle = Math.PI * 0.44;
    controls.enablePan = false;
    controls.update();

    attachLighting(THREE, scene);

    // Exhibition Plinth
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(17.5, 0.7, 12.5),
      new THREE.MeshStandardMaterial({ color: COLORS.plinth, roughness: 0.88 })
    );
    plinth.position.set(0.5, -0.35, 0.5);
    plinth.receiveShadow = true;
    scene.add(plinth);

    const grid = new THREE.GridHelper(16, 16, COLORS.gridMajor, COLORS.gridMinor);
    grid.position.set(0.5, 0.01, 0.5);
    grid.scale.set(1.06, 1, 0.76);
    scene.add(grid);

    const wallMat = new THREE.MeshStandardMaterial({ color: COLORS.wall, roughness: 0.75 });
    const trimMat = new THREE.MeshStandardMaterial({ color: COLORS.wallSide, roughness: 0.82 });
    const steelMat = new THREE.MeshStandardMaterial({ color: COLORS.steel, roughness: 0.5, metalness: 0.35 });
    const accentMat = new THREE.MeshStandardMaterial({ color: COLORS.alertOrange, roughness: 0.45 });
    const upwPipeMat = new THREE.MeshStandardMaterial({ color: COLORS.upwBlue, roughness: 0.3, metalness: 0.15 });
    const reclaimPipeMat = new THREE.MeshStandardMaterial({ color: COLORS.reclaimTeal, roughness: 0.35, metalness: 0.15 });

    const buildings = new Map();
    const pickTargets = [];

    function registerBuilding(id, group, anchorVec) {
      const glowRing = new THREE.Mesh(
        new THREE.RingGeometry(1.7, 2.05, 36),
        new THREE.MeshBasicMaterial({ color: COLORS.alertOrange, transparent: true, opacity: 0, side: THREE.DoubleSide })
      );
      glowRing.rotation.x = -Math.PI / 2;
      glowRing.position.y = 0.03;
      group.add(glowRing);
      group.userData.intentId = id;
      group.traverse(obj => {
        if (obj.isMesh && obj !== glowRing) {
          obj.castShadow = true;
          obj.receiveShadow = true;
          obj.userData.intentId = id;
          pickTargets.push(obj);
        }
      });
      scene.add(group);
      buildings.set(id, { group, anchor: anchorVec, lift: 0, glowRing });
    }

    // 1) UPW Reservoir Tank -> Challenge (Shortages, uncertainty, hard limits)
    {
      const g = new THREE.Group();
      g.position.set(-4.6, 0, 3.3);
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 1.95, 0.25, 28), trimMat);
      pad.position.y = 0.125;
      g.add(pad);

      const glassShell = new THREE.Mesh(
        new THREE.CylinderGeometry(1.42, 1.42, 2.7, 28, 1, true),
        new THREE.MeshPhysicalMaterial({ color: COLORS.glassTint, transparent: true, opacity: 0.36, roughness: 0.15, transmission: 0.25, side: THREE.DoubleSide })
      );
      glassShell.position.y = 1.6;
      g.add(glassShell);

      const innerWater = new THREE.Mesh(
        new THREE.CylinderGeometry(1.32, 1.32, 2.05, 28),
        new THREE.MeshStandardMaterial({ color: COLORS.upwBlue, emissive: COLORS.upwDeep, emissiveIntensity: 0.25, transparent: true, opacity: 0.82, roughness: 0.2 })
      );
      innerWater.position.y = 1.28;
      g.add(innerWater);
      g.userData.waterMesh = innerWater;

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.48, 1.48, 0.14, 28), wallMat);
      cap.position.y = 2.98;
      g.add(cap);

      const pumpHouse = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.95, 1.1), wallMat);
      pumpHouse.position.set(1.75, 0.48, 0.3);
      g.add(pumpHouse);

      const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.24, 0.45), accentMat);
      beacon.position.set(1.75, 1.07, 0.3);
      g.add(beacon);

      registerBuilding('challenge', g, new THREE.Vector3(-4.6, 3.35, 3.3));
    }

    // 2) Reclaim & Purification Plant -> Discover (Understand the problem & idea)
    {
      const g = new THREE.Group();
      g.position.set(0.2, 0, 2.9);
      const base = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.85, 2.2), wallMat);
      base.position.y = 0.425;
      g.add(base);

      // RO / polishing vessels
      for (let i = 0; i < 3; i += 1) {
        const vessel = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 1.45, 16), trimMat);
        vessel.position.set(-1.15 + i * 0.72, 1.55, -0.3);
        g.add(vessel);
      }

      // Reclaim clarifier basin (teal)
      const clarifierRing = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.9, 0.9, 24), wallMat);
      clarifierRing.position.set(1.05, 1.25, 0.1);
      g.add(clarifierRing);

      const clarifierWater = new THREE.Mesh(
        new THREE.CylinderGeometry(0.74, 0.74, 0.12, 24),
        new THREE.MeshStandardMaterial({ color: COLORS.reclaimTeal, emissive: 0x0e4f44, emissiveIntensity: 0.2, roughness: 0.25 })
      );
      clarifierWater.position.set(1.05, 1.68, 0.1);
      g.add(clarifierWater);

      registerBuilding('discover', g, new THREE.Vector3(0.2, 2.7, 2.9));
    }

    // 3) Fab Building -> Operate (Enter the factory & follow a live investigation)
    {
      const g = new THREE.Group();
      g.position.set(4.5, 0, -1.6);
      const hall = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.1, 3.8), wallMat);
      hall.position.y = 1.05;
      g.add(hall);

      // Architectural sawtooth roof ridges + cleanroom skylights
      for (let i = 0; i < 4; i += 1) {
        const ridge = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.42, 3.65), trimMat);
        ridge.position.set(-1.8 + i * 1.2, 2.28, 0);
        ridge.rotation.z = 0.18;
        g.add(ridge);
      }

      // Luminous rinse bay windows on front face
      const winMat = new THREE.MeshStandardMaterial({ color: COLORS.upwBright, emissive: COLORS.upwBlue, emissiveIntensity: 0.35, roughness: 0.2 });
      for (let i = 0; i < 3; i += 1) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.65, 0.08), winMat);
        win.position.set(-1.55 + i * 1.55, 1.05, 1.92);
        g.add(win);
      }

      // Shared M1 Meter Pedestal right outside the Fab intake
      const m1Pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.85, 16), steelMat);
      m1Pedestal.position.set(-3.1, 0.42, 1.2);
      g.add(m1Pedestal);
      const m1Cap = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.14, 16), accentMat);
      m1Cap.position.set(-3.1, 0.9, 1.2);
      g.add(m1Cap);

      registerBuilding('operate', g, new THREE.Vector3(4.5, 3.0, -1.6));
    }

    // 4) Science Lab -> Validate (Method, benchmark evidence, Judge reveal)
    {
      const g = new THREE.Group();
      g.position.set(-3.9, 0, -2.5);
      const body = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.65, 2.3), wallMat);
      body.position.y = 0.825;
      g.add(body);

      const roofBand = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.16, 2.45), steelMat);
      roofBand.position.y = 1.72;
      g.add(roofBand);

      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.62, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.5),
        new THREE.MeshStandardMaterial({ color: COLORS.wallSide, roughness: 0.4, metalness: 0.2 })
      );
      dome.position.set(0.4, 1.78, 0);
      g.add(dome);

      registerBuilding('validate', g, new THREE.Vector3(-3.9, 2.75, -2.5));
    }

    // Campus connecting 3D pipes
    const upwCampusPts = [[-2.9, 0.28, 3.3], [-1.7, 0.28, 3.3], [1.4, 0.28, 2.0], [1.4, 0.28, -0.4], [2.0, 0.28, -0.4]];
    const reclaimCampusPts = [[4.6, 0.22, 0.4], [4.6, 0.22, 2.9], [2.1, 0.22, 2.9]];
    scene.add(createPipeMesh(THREE, upwCampusPts, 0.11, upwPipeMat));
    scene.add(createPipeMesh(THREE, reclaimCampusPts, 0.09, reclaimPipeMat));

    const upwPath = buildPathHelper(THREE, upwCampusPts);
    const reclaimPath = buildPathHelper(THREE, reclaimCampusPts);

    // Instanced water pulses along campus pipes
    const pulseGeo = new THREE.SphereGeometry(0.16, 10, 10);
    const upwPulses = new THREE.InstancedMesh(
      pulseGeo,
      new THREE.MeshStandardMaterial({ color: COLORS.upwBright, emissive: COLORS.upwBlue, emissiveIntensity: 0.7, roughness: 0.2 }),
      18
    );
    const reclaimPulses = new THREE.InstancedMesh(
      pulseGeo,
      new THREE.MeshStandardMaterial({ color: COLORS.reclaimBright, emissive: COLORS.reclaimTeal, emissiveIntensity: 0.65, roughness: 0.2 }),
      10
    );
    scene.add(upwPulses, reclaimPulses);

    // Raycasting for click & hover
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = null;

    function updateHover(clientX, clientY) {
      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickTargets, false);
      const found = hits[0]?.object?.userData?.intentId || null;
      if (found !== hoveredId) {
        hoveredId = found;
        renderer.domElement.style.cursor = found ? 'pointer' : 'grab';
        onHover?.(found);
      }
    }

    const onPointerMove = e => updateHover(e.clientX, e.clientY);
    const onPointerDown = e => { downPos = { x: e.clientX, y: e.clientY }; };
    const onPointerUp = e => {
      if (!downPos) return;
      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      downPos = null;
      if (moved < 7) {
        updateHover(e.clientX, e.clientY);
        if (hoveredId) onChoose?.(hoveredId);
      }
    };
    const onPointerLeave = () => {
      hoveredId = null;
      renderer.domElement.style.cursor = 'grab';
      onHover?.(null);
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    cleanupListeners = () => {
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
    };

    function resize() {
      const w = host.clientWidth || window.innerWidth;
      const h = host.clientHeight || window.innerHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      // Offset viewport slightly right on wide screens so the 3D campus frames cleanly beside the left menu
      if (w > 960 && stage) {
        const sr = stage.getBoundingClientRect();
        const hr = host.getBoundingClientRect();
        const shiftX = -((sr.left - hr.left) * 0.42);
        camera.setViewOffset(w, h, shiftX, 0, w, h);
      } else {
        camera.clearViewOffset();
      }
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    }

    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();

    const dummy = new THREE.Object3D();
    const tmpVec = new THREE.Vector3();
    const projVec = new THREE.Vector3();
    let last = performance.now();
    let elapsed = 0;

    function updatePins() {
      if (!pins) return;
      const w = host.clientWidth || 1;
      const h = host.clientHeight || 1;
      const active = externalHighlight || hoveredId;
      for (const [id, entry] of buildings) {
        const el = pins.querySelector(`[data-pin="${id}"]`);
        if (!el) continue;
        projVec.copy(entry.anchor);
        projVec.y += entry.lift * 0.45;
        projVec.project(camera);
        const visible = projVec.z > -1 && projVec.z < 1 && w > 640;
        el.style.opacity = visible ? '1' : '0';
        if (visible) {
          const sx = (projVec.x * 0.5 + 0.5) * w;
          const sy = (-projVec.y * 0.5 + 0.5) * h;
          el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
          el.classList.toggle('is-hover', active === id);
        }
      }
    }

    function animate(now) {
      if (disposed) return;
      raf = requestAnimationFrame(animate);
      if (paused || document.hidden) { last = now; return; }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!reduced.matches) elapsed += dt;

      const active = externalHighlight || hoveredId;
      for (const [id, entry] of buildings) {
        const targetLift = active === id ? 1 : 0;
        entry.lift = lerp(entry.lift, targetLift, Math.min(1, dt * 8));
        entry.group.position.y = entry.lift * 0.32;
        entry.glowRing.material.opacity = entry.lift * 0.7;
        entry.glowRing.scale.setScalar(1 + entry.lift * 0.08);
      }

      // Gentle water shimmer in UPW Reservoir
      const res = buildings.get('challenge')?.group?.userData?.waterMesh;
      if (res && !reduced.matches) {
        res.position.y = 1.28 + Math.sin(elapsed * 1.8) * 0.04;
      }

      // Update instanced water pulses
      for (let i = 0; i < upwPulses.count; i += 1) {
        const s = (elapsed * 0.16 + i / upwPulses.count) % 1;
        upwPath.sample(s, tmpVec);
        dummy.position.copy(tmpVec);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        upwPulses.setMatrixAt(i, dummy.matrix);
      }
      upwPulses.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < reclaimPulses.count; i += 1) {
        const s = (elapsed * 0.12 + i / reclaimPulses.count) % 1;
        reclaimPath.sample(s, tmpVec);
        dummy.position.copy(tmpVec);
        dummy.scale.setScalar(0.88);
        dummy.updateMatrix();
        reclaimPulses.setMatrixAt(i, dummy.matrix);
      }
      reclaimPulses.instanceMatrix.needsUpdate = true;

      controls.update();
      renderer.render(scene, camera);
      updatePins();
    }

    ready = true;
    raf = requestAnimationFrame(animate);
  });

  return api;
}

// ============================================================================
// FEATURES 2, 3, 4: LIVE 3D FACTORY DIGITAL TWIN (Pipes, Schedule-as-Sensor, Dry Spell)
// ============================================================================

const TOOL_IDS = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'];
const TOOL_ZONE = { T1: 'Z1', T2: 'Z1', T3: 'Z2', T4: 'Z2', T5: 'Z3', T6: 'Z3' };
const ZONE_TOOLS = { Z1: ['T1', 'T2'], Z2: ['T3', 'T4'], Z3: ['T5', 'T6'] };

function areaForNode(id) {
  if (id === 'FRESH') return 'fresh';
  if (id === 'UPW_PLANT' || id === 'UPW_TANK') return 'purify';
  if (id === 'HEADER') return 'meter';
  if (id === 'RECLAIM_TANK' || id === 'UTILITY') return 'reclaim';
  return 'fab';
}

// Extract active or pending schedule-as-a-sensor experiment strictly from snapshot.
function extractExperimentVisualState(snapshot) {
  if (!snapshot) return { active: false };
  const pending = snapshot.pendingApproval?.category === 'experiment' ? snapshot.pendingApproval : null;
  const incident = snapshot.status?.incident || 0;
  const exps = (snapshot.experiments || []).filter(e => e.incident === incident);
  const latestExp = exps[exps.length - 1] || null;
  const running = latestExp && (latestExp.status === 'running' || latestExp.status === 'scheduled' || latestExp.status === 'active');
  const recentObserved = latestExp && latestExp.status === 'observed' && snapshot.status?.phase !== 'resolved';

  const plan = pending?.experiment || (running || recentObserved ? latestExp?.plan : null);
  if (!plan) return { active: false };

  const inv = snapshot.investigation || {};
  const amb = (inv.ambiguity || []).find(item => item.indistinguishable && TOOL_IDS.includes(item.a) && TOOL_IDS.includes(item.b));
  let pair = amb ? [amb.a, amb.b] : null;
  if (!pair) {
    const credTools = (inv.credibleSet || []).filter(id => TOOL_IDS.includes(id));
    if (credTools.length >= 2) pair = [credTools[0], credTools[1]];
  }
  if (!pair && plan.tool && TOOL_ZONE[plan.tool]) {
    pair = ZONE_TOOLS[TOOL_ZONE[plan.tool]];
  }

  return {
    active: true,
    pending: Boolean(pending),
    running: Boolean(running),
    observed: Boolean(recentObserved),
    tool: plan.tool || pair?.[0] || null,
    lot: plan.lot || null,
    fromMinute: plan.fromMinute,
    toMinute: plan.toMinute,
    pair: pair || [],
    kind: plan.kind || 'shift_lot',
  };
}

export function createFactory3D({ host, onSelect, onSelectArea, onFallback }) {
  let disposed = false;
  let paused = false;
  let raf = 0;
  let ready = false;
  let renderer = null;
  let resizeObserver = null;
  let latestSnapshot = null;
  let latestView = {};
  let cleanupListeners = () => {};

  const api = {
    update(snapshot, view = {}) {
      latestSnapshot = snapshot;
      latestView = view;
      syncHud();
    },
    pause() { paused = true; },
    resume() { paused = false; },
    isReady() { return ready; },
    destroy() {
      disposed = true;
      paused = true;
      cancelAnimationFrame(raf);
      cleanupListeners();
      resizeObserver?.disconnect();
      if (renderer) {
        renderer.dispose();
        renderer.domElement?.remove();
      }
      if (host) host.innerHTML = '';
    },
  };

  let hudEl = null;
  function syncHud() {
    if (!hudEl) return;
    const snap = latestSnapshot;
    if (!snap) {
      hudEl.innerHTML = `<span class="hud-chip">3D Digital Twin · Drag to orbit · Scroll to zoom</span>`;
      return;
    }
    const pipes = Object.fromEntries((snap.network?.pipes || []).map(p => [p.id, p]));
    const header = pipes.P_HEADER || {};
    const upw = (snap.plant?.tanks || []).find(t => t.id === 'UPW_TANK');
    const supply = snap.plant?.supply;
    const exp = extractExperimentVisualState(snap);
    const chips = [];
    if (finite(header.measuredLpm)) {
      const gap = finite(header.expectedLpm) ? header.measuredLpm - header.expectedLpm : 0;
      const cls = gap > 0.5 ? 'is-alert' : '';
      chips.push(`<span class="hud-chip ${cls}">M1 ${header.measuredLpm.toFixed(1)} L/min</span>`);
    }
    if (upw && finite(upw.levelL) && finite(upw.capacityL)) {
      const pct = Math.round((upw.levelL / upw.capacityL) * 100);
      chips.push(`<span class="hud-chip ${supply?.restricted ? 'is-dry' : ''}">UPW Tank ${pct}% (${(upw.levelL / 1000).toFixed(1)} m³)</span>`);
    }
    if (supply?.restricted) {
      chips.push(`<span class="hud-chip is-dry">Dry Spell · ${Math.round(supply.freshAllowanceLpm)} L/min cap · UPW Protected</span>`);
    }
    if (exp.active) {
      const label = exp.pending ? 'Proposed shift' : exp.running ? 'Schedule-as-a-Sensor Active' : 'Signal Separated';
      const detail = exp.lot && exp.tool ? ` · ${esc(exp.lot)} on ${esc(exp.tool)}` : '';
      chips.push(`<span class="hud-chip is-sensor">${label}${detail}</span>`);
    }
    if (!chips.length) chips.push(`<span class="hud-chip">3D Digital Twin · Ready</span>`);
    hudEl.innerHTML = chips.join('');
  }

  loadThree().then(lib => {
    if (disposed) return;
    if (!lib || !host) {
      onFallback?.('Three.js or WebGL unavailable');
      return;
    }
    const { THREE, OrbitControls } = lib;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(COLORS.bg);

    const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 140);
    const DEFAULT_CAM = new THREE.Vector3(0.5, 14.5, 19.5);
    const DEFAULT_TARGET = new THREE.Vector3(0.2, 0.8, 0.2);
    camera.position.copy(DEFAULT_CAM);

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.domElement.className = 'factory-3d-canvas';

    host.innerHTML = '';
    host.appendChild(renderer.domElement);
    hudEl = document.createElement('div');
    hudEl.className = 'hud-3d';
    hudEl.setAttribute('aria-live', 'polite');
    host.appendChild(hudEl);
    syncHud();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.target.copy(DEFAULT_TARGET);
    controls.minDistance = 10;
    controls.maxDistance = 38;
    controls.minPolarAngle = Math.PI * 0.12;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.update();

    attachLighting(THREE, scene);

    // Cleanroom Factory Floor Slab
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(22.5, 0.55, 13.5),
      new THREE.MeshStandardMaterial({ color: COLORS.plinth, roughness: 0.9 })
    );
    slab.position.set(0.2, -0.275, 0.2);
    slab.receiveShadow = true;
    scene.add(slab);

    const grid = new THREE.GridHelper(22, 22, COLORS.gridMajor, COLORS.gridMinor);
    grid.position.set(0.2, 0.01, 0.2);
    grid.scale.set(1, 1, 0.6);
    scene.add(grid);

    // Process-Grade vs. Utility Reclaim Separation Curb (visual grade boundary)
    const boundaryBar = new THREE.Mesh(
      new THREE.BoxGeometry(19.5, 0.08, 0.14),
      new THREE.MeshStandardMaterial({ color: COLORS.steelLight, roughness: 0.7 })
    );
    boundaryBar.position.set(0.2, 0.04, 2.55);
    scene.add(boundaryBar);

    const wallMat = new THREE.MeshStandardMaterial({ color: COLORS.wall, roughness: 0.72 });
    const trimMat = new THREE.MeshStandardMaterial({ color: COLORS.wallSide, roughness: 0.82 });
    const steelMat = new THREE.MeshStandardMaterial({ color: COLORS.steel, roughness: 0.45, metalness: 0.4 });

    const pickables = [];
    function tagPickable(obj, nodeId) {
      obj.traverse(child => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          child.userData.nodeId = nodeId;
          pickables.push(child);
        }
      });
    }

    // ── 1) UPW Plant & Translucent 3D UPW Reservoir (Feature 4: Dry Spell Water Level) ──
    const upwGroup = new THREE.Group();
    upwGroup.position.set(-7.8, 0, -1.6);

    const upwPad = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.85, 0.2, 28), trimMat);
    upwPad.position.y = 0.1;
    upwGroup.add(upwPad);

    const UPW_MAX_H = 3.2;
    const upwShell = new THREE.Mesh(
      new THREE.CylinderGeometry(1.38, 1.38, UPW_MAX_H + 0.25, 28, 1, true),
      new THREE.MeshPhysicalMaterial({ color: COLORS.glassTint, transparent: true, opacity: 0.3, roughness: 0.12, side: THREE.DoubleSide })
    );
    upwShell.position.y = (UPW_MAX_H + 0.25) / 2 + 0.2;
    upwGroup.add(upwShell);

    const upwWaterMat = new THREE.MeshStandardMaterial({
      color: COLORS.upwBlue,
      emissive: COLORS.upwDeep,
      emissiveIntensity: 0.28,
      transparent: true,
      opacity: 0.85,
      roughness: 0.18,
    });
    const upwWaterMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.26, 1.26, 1, 28), upwWaterMat);
    upwWaterMesh.position.y = 0.22 + UPW_MAX_H * 0.4;
    upwWaterMesh.scale.y = UPW_MAX_H * 0.8;
    upwGroup.add(upwWaterMesh);

    const upwCap = new THREE.Mesh(new THREE.CylinderGeometry(1.44, 1.44, 0.12, 28), wallMat);
    upwCap.position.y = UPW_MAX_H + 0.5;
    upwGroup.add(upwCap);

    // Reserve threshold ring (glows warm amber during Dry Spell)
    const dryReserveRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.45, 0.055, 10, 32),
      new THREE.MeshStandardMaterial({ color: COLORS.dryWarn, emissive: COLORS.dryWarn, emissiveIntensity: 0.8, transparent: true, opacity: 0 })
    );
    dryReserveRing.rotation.x = Math.PI / 2;
    dryReserveRing.position.y = 1.25;
    upwGroup.add(dryReserveRing);

    tagPickable(upwGroup, 'UPW_TANK');
    scene.add(upwGroup);

    // ── 2) Shared Header Meter M1 (Central Measurement Pedestal) ──
    const m1Group = new THREE.Group();
    m1Group.position.set(-4.3, 0, -1.6);

    const m1Base = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 1.15, 20), steelMat);
    m1Base.position.y = 0.575;
    m1Group.add(m1Base);

    const m1RingMat = new THREE.MeshStandardMaterial({ color: COLORS.upwBright, emissive: COLORS.upwBlue, emissiveIntensity: 0.5, roughness: 0.25 });
    const m1Ring = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.09, 12, 28), m1RingMat);
    m1Ring.rotation.x = Math.PI / 2;
    m1Ring.position.y = 1.2;
    m1Group.add(m1Ring);

    const m1DomeMat = new THREE.MeshStandardMaterial({ color: COLORS.wall, emissive: COLORS.upwBlue, emissiveIntensity: 0.15, roughness: 0.3 });
    const m1Dome = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.52, 0.38, 20), m1DomeMat);
    m1Dome.position.y = 1.38;
    m1Group.add(m1Dome);

    tagPickable(m1Group, 'HEADER');
    scene.add(m1Group);

    // ── 3) Three Process Zones (Z1, Z2, Z3) & Six Rinse Stations (T1..T6) ──
    const toolMeshes = new Map();
    const zonePads = new Map();
    const TOOL_POS = {
      T1: [-1.1, 0, -1.6], T2: [0.7, 0, -1.6],
      T3: [2.9, 0, -1.6], T4: [4.7, 0, -1.6],
      T5: [6.9, 0, -1.6], T6: [8.7, 0, -1.6],
    };
    const ZONE_X = { Z1: -0.2, Z2: 3.8, Z3: 7.8 };

    for (const [zId, zx] of Object.entries(ZONE_X)) {
      const zMat = new THREE.MeshStandardMaterial({ color: 0xede4d4, roughness: 0.85 });
      const zPad = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.16, 4.2), zMat);
      zPad.position.set(zx, 0.08, -1.6);
      tagPickable(zPad, zId);
      scene.add(zPad);
      zonePads.set(zId, { mesh: zPad, mat: zMat });
    }

    for (const id of TOOL_IDS) {
      const [tx, , tz] = TOOL_POS[id];
      const g = new THREE.Group();
      g.position.set(tx, 0.16, tz);

      const bodyMat = new THREE.MeshStandardMaterial({ color: COLORS.wall, roughness: 0.6, transparent: true, opacity: 1 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.75, 1.35), bodyMat);
      body.position.y = 0.875;
      g.add(body);

      const chamberMat = new THREE.MeshStandardMaterial({ color: COLORS.upwBright, emissive: COLORS.upwBlue, emissiveIntensity: 0.1, transparent: true, opacity: 0.72, roughness: 0.2 });
      const chamber = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.62, 1.4), chamberMat);
      chamber.position.set(0, 1.12, 0);
      g.add(chamber);

      // Glowing status beacon on top (used for running state & Schedule-as-a-Sensor twin beacons)
      const beaconMat = new THREE.MeshStandardMaterial({ color: COLORS.steelLight, emissive: 0x000000, emissiveIntensity: 0, roughness: 0.25 });
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.34, 16), beaconMat);
      beacon.position.y = 1.92;
      g.add(beacon);

      // Floor halo ring for Schedule-as-a-Sensor / Suspect / Identified highlight
      const haloMat = new THREE.MeshBasicMaterial({ color: COLORS.beaconA, transparent: true, opacity: 0, side: THREE.DoubleSide });
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.82, 1.06, 28), haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.03;
      g.add(halo);

      tagPickable(g, id);
      scene.add(g);
      toolMeshes.set(id, { group: g, bodyMat, chamberMat, beaconMat, beacon, haloMat, halo, basePos: new THREE.Vector3(tx, 0.16, tz) });
    }

    // ── 4) Strictly Separated Reclaim Treatment Plant & Utility Cooling Loop ──
    const reclaimGroup = new THREE.Group();
    reclaimGroup.position.set(-1.8, 0, 4.4);
    const recPad = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.55, 0.2, 24), trimMat);
    recPad.position.y = 0.1;
    reclaimGroup.add(recPad);

    const REC_MAX_H = 2.1;
    const recShell = new THREE.Mesh(
      new THREE.CylinderGeometry(1.12, 1.12, REC_MAX_H + 0.2, 24, 1, true),
      new THREE.MeshPhysicalMaterial({ color: COLORS.reclaimGlass, transparent: true, opacity: 0.35, roughness: 0.15, side: THREE.DoubleSide })
    );
    recShell.position.y = (REC_MAX_H + 0.2) / 2 + 0.2;
    reclaimGroup.add(recShell);

    const recWaterMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1.02, 1.02, 1, 24),
      new THREE.MeshStandardMaterial({ color: COLORS.reclaimTeal, emissive: 0x0d5247, emissiveIntensity: 0.22, transparent: true, opacity: 0.85, roughness: 0.25 })
    );
    recWaterMesh.position.y = 0.2 + REC_MAX_H * 0.35;
    recWaterMesh.scale.y = REC_MAX_H * 0.7;
    reclaimGroup.add(recWaterMesh);

    tagPickable(reclaimGroup, 'RECLAIM_TANK');
    scene.add(reclaimGroup);

    // Utility Cooling Towers (Reclaim consumer)
    const utilGroup = new THREE.Group();
    utilGroup.position.set(4.6, 0, 4.4);
    const utilBase = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.45, 2.0), trimMat);
    utilBase.position.y = 0.225;
    utilGroup.add(utilBase);
    for (const dx of [-0.85, 0.85]) {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 1.65, 20), wallMat);
      tower.position.set(dx, 1.25, 0);
      utilGroup.add(tower);
      const fanRing = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.06, 8, 20), steelMat);
      fanRing.rotation.x = Math.PI / 2;
      fanRing.position.set(dx, 2.08, 0);
      utilGroup.add(fanRing);
    }
    tagPickable(utilGroup, 'UTILITY');
    scene.add(utilGroup);

    // ── 5) 3D Pipe Network + Instanced Live Water Pulses (Feature 2) ──
    const upwPipeMat = new THREE.MeshStandardMaterial({ color: COLORS.upwBlue, emissive: COLORS.upwDeep, emissiveIntensity: 0.2, roughness: 0.25, metalness: 0.15 });
    const reclaimPipeMat = new THREE.MeshStandardMaterial({ color: COLORS.reclaimTeal, emissive: 0x0b4a3f, emissiveIntensity: 0.15, roughness: 0.3, metalness: 0.15 });

    const pipeDefs = [
      // Process-grade UPW lines (blue)
      { id: 'P_PRODUCT', grade: 'upw', pts: [[-6.4, 0.9, -1.6], [-4.9, 0.9, -1.6]], count: 6, r: 0.14 },
      { id: 'P_HEADER', grade: 'upw', pts: [[-3.7, 1.0, -1.6], [-2.2, 2.45, -1.6], [8.7, 2.45, -1.6]], count: 22, r: 0.13 },
      ...TOOL_IDS.map(id => {
        const [tx, , tz] = TOOL_POS[id];
        return { id: `P_${id}`, grade: 'upw', pts: [[tx, 2.45, tz], [tx, 1.85, tz]], count: 4, r: 0.08 };
      }),
      // Utility-grade Reclaim lines (strictly separated teal loop)
      { id: 'P_RINSE_REC', grade: 'reclaim', pts: [[3.8, 0.22, 0.6], [3.8, 0.22, 3.3], [-1.8, 0.22, 3.3], [-1.8, 0.5, 3.6]], count: 14, r: 0.1 },
      { id: 'P_RECLAIM_UTIL', grade: 'reclaim', pts: [[-0.6, 0.6, 4.4], [2.9, 0.6, 4.4]], count: 10, r: 0.11 },
    ];

    const pipeAnim = [];
    const upwPulseOffsets = [];
    const reclaimPulseOffsets = [];
    let upwTotal = 0;
    let recTotal = 0;

    for (const def of pipeDefs) {
      const mat = def.grade === 'upw' ? upwPipeMat : reclaimPipeMat;
      scene.add(createPipeMesh(THREE, def.pts, def.r, mat));
      const helper = buildPathHelper(THREE, def.pts);
      const startIndex = def.grade === 'upw' ? upwTotal : recTotal;
      if (def.grade === 'upw') upwTotal += def.count; else recTotal += def.count;
      const offsets = Array.from({ length: def.count }, (_, i) => i / def.count);
      pipeAnim.push({ ...def, helper, startIndex, offsets, flow: 0 });
    }

    const pulseGeo = new THREE.SphereGeometry(0.16, 10, 10);
    const upwInstancedMat = new THREE.MeshStandardMaterial({ color: COLORS.upwBright, emissive: COLORS.upwBlue, emissiveIntensity: 0.85, roughness: 0.15 });
    const upwInstanced = new THREE.InstancedMesh(pulseGeo, upwInstancedMat, upwTotal);
    const recInstancedMat = new THREE.MeshStandardMaterial({ color: COLORS.reclaimBright, emissive: COLORS.reclaimTeal, emissiveIntensity: 0.75, roughness: 0.2 });
    const recInstanced = new THREE.InstancedMesh(pulseGeo, recInstancedMat, recTotal);
    scene.add(upwInstanced, recInstanced);

    // ── 6) Feature 3: "Schedule-as-a-Sensor" 3D Visuals (Split M1 Signal Beam + Lot Shift Carrier) ──
    const sensorGroup = new THREE.Group();
    sensorGroup.visible = false;
    scene.add(sensorGroup);

    // Overhead shift rail + animated lot carrier
    const shiftRail = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.08, 0.12),
      new THREE.MeshStandardMaterial({ color: COLORS.alertOrange, emissive: COLORS.alertOrange, emissiveIntensity: 0.55 })
    );
    sensorGroup.add(shiftRail);

    const lotCarrier = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.36, 0.55),
      new THREE.MeshStandardMaterial({ color: 0xfff8ef, emissive: COLORS.beaconA, emissiveIntensity: 0.75, roughness: 0.2 })
    );
    sensorGroup.add(lotCarrier);

    // Two diverging prediction beams splitting out of M1 toward the two competing stations
    function makeSignalArc(color) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.82 });
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(-4.3, 1.6, -1.6),
        new THREE.Vector3(-2.5, 4.5, -1.6),
        new THREE.Vector3(-1.1, 2.3, -1.6)
      ), 28, 0.055, 8, false), mat);
      const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), new THREE.MeshBasicMaterial({ color }));
      return { mesh, pulse, mat, curve: null };
    }
    const beamA = makeSignalArc(COLORS.beaconA);
    const beamB = makeSignalArc(COLORS.beaconB);
    sensorGroup.add(beamA.mesh, beamA.pulse, beamB.mesh, beamB.pulse);

    let lastBeamKey = '';
    function updateSignalBeams(posA, posB) {
      const key = `${posA.x.toFixed(1)},${posB.x.toFixed(1)}`;
      if (key === lastBeamKey) return;
      lastBeamKey = key;
      const start = new THREE.Vector3(-4.3, 1.65, -1.6);
      const endA = new THREE.Vector3(posA.x, 2.3, posA.z);
      const endB = new THREE.Vector3(posB.x, 2.3, posB.z);
      const midA = new THREE.Vector3((start.x + endA.x) * 0.5, 4.4, -2.5);
      const midB = new THREE.Vector3((start.x + endB.x) * 0.5, 4.8, -0.5);

      beamA.curve = new THREE.QuadraticBezierCurve3(start, midA, endA);
      beamB.curve = new THREE.QuadraticBezierCurve3(start, midB, endB);

      beamA.mesh.geometry.dispose();
      beamA.mesh.geometry = new THREE.TubeGeometry(beamA.curve, 28, 0.055, 8, false);
      beamB.mesh.geometry.dispose();
      beamB.mesh.geometry = new THREE.TubeGeometry(beamB.curve, 28, 0.055, 8, false);
    }

    // Raycasting for equipment selection
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = null;

    const onPointerDown = e => { downPos = { x: e.clientX, y: e.clientY }; };
    const onPointerUp = e => {
      if (!downPos) return;
      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      downPos = null;
      if (moved < 7) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hit = raycaster.intersectObjects(pickables, false)[0];
        const nodeId = hit?.object?.userData?.nodeId;
        if (nodeId) {
          onSelect?.(nodeId);
          onSelectArea?.(areaForNode(nodeId));
        }
      }
    };
    const onDblClick = () => {
      camera.position.copy(DEFAULT_CAM);
      controls.target.copy(DEFAULT_TARGET);
      controls.update();
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('dblclick', onDblClick);
    cleanupListeners = () => {
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('dblclick', onDblClick);
    };

    function resize() {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    }
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();

    // Smooth animated state variables
    let upwFracCur = 0.8;
    let recFracCur = 0.6;
    const dummy = new THREE.Object3D();
    const tmpPos = new THREE.Vector3();
    let last = performance.now();
    let elapsed = 0;

    function animate(now) {
      if (disposed) return;
      raf = requestAnimationFrame(animate);
      if (paused || document.hidden || host.hidden || host.clientWidth === 0) { last = now; return; }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!reduced.matches) elapsed += dt;

      const snap = latestSnapshot;
      const net = Object.fromEntries((snap?.network?.pipes || []).map(p => [p.id, p]));
      const plant = snap?.plant || {};
      const supply = plant.supply || {};
      const drySpell = Boolean(supply.restricted);
      const toolsById = Object.fromEntries((plant.tools || []).map(t => [t.id, t]));
      const expState = extractExperimentVisualState(snap);

      // 1) Tank water levels (Feature 4: Visible Dry Spell drop)
      const upwTank = (plant.tanks || []).find(t => t.id === 'UPW_TANK');
      const recTank = (plant.tanks || []).find(t => t.id === 'RECLAIM_TANK');
      const upwTarget = upwTank && finite(upwTank.levelL) && finite(upwTank.capacityL) ? clamp(upwTank.levelL / upwTank.capacityL, 0.04, 1) : 0.78;
      const recTarget = recTank && finite(recTank.levelL) && finite(recTank.capacityL) ? clamp(recTank.levelL / recTank.capacityL, 0.04, 1) : 0.55;
      upwFracCur = lerp(upwFracCur, upwTarget, Math.min(1, dt * 4.5));
      recFracCur = lerp(recFracCur, recTarget, Math.min(1, dt * 4.5));

      const upwH = Math.max(0.12, UPW_MAX_H * upwFracCur);
      upwWaterMesh.scale.y = upwH;
      upwWaterMesh.position.y = 0.22 + upwH * 0.5;
      dryReserveRing.material.opacity = drySpell ? 0.55 + Math.sin(elapsed * 4) * 0.25 : 0;
      upwWaterMat.emissiveIntensity = drySpell ? 0.48 : 0.28;

      const recH = Math.max(0.1, REC_MAX_H * recFracCur);
      recWaterMesh.scale.y = recH;
      recWaterMesh.position.y = 0.2 + recH * 0.5;

      // 2) M1 shared meter status
      const header = net.P_HEADER || {};
      const unexplained = finite(header.measuredLpm) && finite(header.expectedLpm) ? header.measuredLpm - header.expectedLpm : 0;
      const meterAlert = Boolean(latestView.meterAlert || unexplained > 0.5);
      m1RingMat.color.setHex(meterAlert ? COLORS.alertOrange : COLORS.upwBright);
      m1RingMat.emissive.setHex(meterAlert ? COLORS.alertOrange : COLORS.upwBlue);
      m1RingMat.emissiveIntensity = meterAlert ? 0.7 + Math.sin(elapsed * 5) * 0.3 : 0.45;

      // 3) Priority UPW pipe glow under Dry Spell
      upwPipeMat.emissiveIntensity = drySpell ? 0.45 + Math.sin(elapsed * 2.5) * 0.1 : 0.2;

      // 4) Rinse stations (Running, Held/Dimmed during Dry Spell, Suspect/Identified, Schedule-as-Sensor Beacons)
      const marks = latestView.marks || {};
      for (const id of TOOL_IDS) {
        const entry = toolMeshes.get(id);
        const tool = toolsById[id];
        const running = tool?.state === 'run';
        const flushing = tool?.state === 'flushing';
        const maint = tool?.state === 'maint';
        const isPairA = expState.active && expState.pair[0] === id;
        const isPairB = expState.active && expState.pair[1] === id;

        // Feature 4: Held/idle stages dim smoothly during Dry Spell while active UPW stages remain bright
        const targetOpacity = drySpell && !running && !flushing ? 0.46 : 1;
        entry.bodyMat.opacity = lerp(entry.bodyMat.opacity, targetOpacity, Math.min(1, dt * 5));
        entry.bodyMat.color.setHex(drySpell && !running && !flushing ? COLORS.dimTool : COLORS.wall);

        entry.chamberMat.emissiveIntensity = running ? 0.55 : flushing ? 0.35 : 0.05;
        entry.chamberMat.opacity = running ? 0.9 : drySpell ? 0.3 : 0.55;

        // Feature 3: Distinct glowing status beacons for competing twin stations
        if (isPairA || isPairB) {
          const bColor = isPairA ? COLORS.beaconA : COLORS.beaconB;
          const pulse = 0.75 + Math.sin(elapsed * 6 + (isPairB ? Math.PI : 0)) * 0.25;
          entry.beaconMat.color.setHex(bColor);
          entry.beaconMat.emissive.setHex(bColor);
          entry.beaconMat.emissiveIntensity = pulse * 1.1;
          entry.haloMat.color.setHex(bColor);
          entry.haloMat.opacity = 0.55 + pulse * 0.3;
          entry.halo.scale.setScalar(1 + pulse * 0.08);
        } else if (marks[id] === 'identified') {
          entry.beaconMat.color.setHex(COLORS.alertOrange);
          entry.beaconMat.emissive.setHex(COLORS.alertOrange);
          entry.beaconMat.emissiveIntensity = 0.95;
          entry.haloMat.color.setHex(COLORS.alertOrange);
          entry.haloMat.opacity = 0.7;
          entry.halo.scale.setScalar(1.04);
        } else if (marks[id] === 'suspect') {
          entry.beaconMat.color.setHex(COLORS.alertOrange);
          entry.beaconMat.emissive.setHex(COLORS.alertOrange);
          entry.beaconMat.emissiveIntensity = 0.45 + Math.sin(elapsed * 4) * 0.2;
          entry.haloMat.color.setHex(COLORS.alertOrange);
          entry.haloMat.opacity = 0.35;
          entry.halo.scale.setScalar(1);
        } else {
          entry.beaconMat.color.setHex(running ? COLORS.upwBright : maint ? COLORS.dryWarn : COLORS.steelLight);
          entry.beaconMat.emissive.setHex(running ? COLORS.upwBlue : 0x000000);
          entry.beaconMat.emissiveIntensity = running ? 0.55 : 0;
          entry.haloMat.opacity = 0;
        }
      }

      // 5) Feature 3: Schedule-as-a-Sensor Split M1 Beam + Lot Shift Animation
      if (expState.active && expState.pair.length >= 2 && toolMeshes.has(expState.pair[0]) && toolMeshes.has(expState.pair[1])) {
        sensorGroup.visible = true;
        const entryA = toolMeshes.get(expState.pair[0]);
        const entryB = toolMeshes.get(expState.pair[1]);
        updateSignalBeams(entryA.basePos, entryB.basePos);

        // Position shift rail above the shifted station
        const shiftedEntry = toolMeshes.get(expState.tool) || entryA;
        shiftRail.position.set(shiftedEntry.basePos.x, 3.25, shiftedEntry.basePos.z);
        const shiftOsc = reduced.matches ? 0.65 : (Math.sin(elapsed * 2.2) * 0.5 + 0.5);
        lotCarrier.position.set(shiftedEntry.basePos.x + lerp(-0.85, 0.85, shiftOsc), 3.35, shiftedEntry.basePos.z);
        lotCarrier.rotation.y = elapsed * 0.8;

        // Animate travelling signal pulses along the two split M1 prediction arcs
        const sA = (elapsed * 0.45) % 1;
        const sB = (elapsed * 0.45 + (expState.running || expState.observed ? 0.35 : 0.05)) % 1;
        if (beamA.curve) beamA.curve.getPoint(sA, beamA.pulse.position);
        if (beamB.curve) beamB.curve.getPoint(sB, beamB.pulse.position);
      } else {
        sensorGroup.visible = false;
      }

      // 6) Feature 2: Instanced Live Water Pulses Driven by Snapshot Flows (L/min)
      const anyRun = (plant.tools || []).some(t => t.state === 'run');
      for (const p of pipeAnim) {
        if (p.id === 'P_PRODUCT') p.flow = net.P_PRODUCT?.measuredLpm ?? net.P_FEED?.measuredLpm ?? 0;
        else if (p.id === 'P_HEADER') p.flow = header.measuredLpm ?? 0;
        else if (p.id === 'P_RECLAIM_UTIL') p.flow = net.P_RECLAIM_UTIL?.expectedLpm ?? plant.allocation?.utilityFromReclaimLpm ?? 0;
        else if (p.id === 'P_RINSE_REC') p.flow = anyRun ? 8 : 0;
        else if (p.id.startsWith('P_T')) {
          const tId = p.id.slice(2);
          const tState = toolsById[tId]?.state;
          p.flow = tState === 'run' ? (net[p.id]?.expectedLpm ?? 6) : tState === 'flushing' ? 3 : 0;
        }

        const speed = p.flow > 0.05 ? (0.08 + Math.min(0.65, p.flow * 0.011)) : 0;
        const mesh = p.grade === 'upw' ? upwInstanced : recInstanced;
        const activeScale = p.flow > 0.05 ? (p.id === 'P_HEADER' ? 1.05 : 0.82) : 0;

        for (let i = 0; i < p.offsets.length; i += 1) {
          if (speed > 0 && !reduced.matches) {
            p.offsets[i] = (p.offsets[i] + speed * dt / Math.max(1, p.helper.total * 0.14)) % 1;
          }
          p.helper.sample(p.offsets[i], tmpPos);
          dummy.position.copy(tmpPos);
          dummy.scale.setScalar(activeScale);
          dummy.updateMatrix();
          mesh.setMatrixAt(p.startIndex + i, dummy.matrix);
        }
      }
      upwInstanced.instanceMatrix.needsUpdate = true;
      recInstanced.instanceMatrix.needsUpdate = true;

      controls.update();
      renderer.render(scene, camera);
    }

    ready = true;
    raf = requestAnimationFrame(animate);
  });

  return api;
}
