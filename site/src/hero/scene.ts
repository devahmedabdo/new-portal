import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

import { CardKind, drawCard, drawLabel } from './cards';

/**
 * The hero: a sample tube in glass, a helix of light rising around it (the
 * sample becoming data), and the product's moments orbiting it as cards —
 * linked to the tube by beams a pulse runs along. Procedural only: no model,
 * no HDR to download; the room light comes from three's RoomEnvironment.
 *
 * Kind to phones: a weak device gets a lighter glass (no transmission pass),
 * half the particles and a lower pixel ratio; the loop stops while the hero is
 * off screen; a reduced-motion user gets one still frame.
 */
export async function mountHero(host: HTMLElement, { reduceMotion }: { reduceMotion: boolean }) {
  const small = matchMedia('(max-width: 860px)').matches;
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const weak = small || (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4 || nav.connection?.saveData === true;

  const renderer = new THREE.WebGLRenderer({ antialias: !weak, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, weak ? 1.3 : 1.8));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  camera.position.set(0, 0.25, 11);

  scene.add(new THREE.AmbientLight(0xffffff, 0.35));
  const key = new THREE.DirectionalLight(0xffffff, 1.7);
  key.position.set(4, 6, 6);
  scene.add(key);
  const rim = new THREE.PointLight(0x3b9bff, 40, 20);
  rim.position.set(-3, 1.5, -3);
  scene.add(rim);

  /** Placed by layout (left of the copy on a wide screen, above it on a phone), tilted by the pointer. */
  const rig = new THREE.Group();
  scene.add(rig);

  // ── The sample tube ──────────────────────────────────────────────────────
  const R = 0.46;
  const BOTTOM = -1.75;
  const TOP = 1.55;
  const profile = (r: number, top: number) => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 14; i++) {
      const a = -Math.PI / 2 + (i / 14) * (Math.PI / 2);
      pts.push(new THREE.Vector2(r * Math.cos(a) + 0.0001, BOTTOM + r + r * Math.sin(a)));
    }
    pts.push(new THREE.Vector2(r, top));
    return pts;
  };

  const sample = new THREE.Group();
  sample.rotation.z = -0.16;
  rig.add(sample);

  const glass = weak
    ? new THREE.MeshPhysicalMaterial({ color: 0xd6e8ff, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.2, clearcoat: 1, envMapIntensity: 1.6, depthWrite: false })
    : new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0, transmission: 1, thickness: 0.35, ior: 1.45, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.5 });
  const tube = new THREE.Mesh(new THREE.LatheGeometry(profile(R, TOP), 72), glass);
  tube.renderOrder = 2;
  sample.add(tube);

  const FILL = 0.2;
  const blood = new THREE.MeshPhysicalMaterial({ color: 0x8e0a22, roughness: 0.2, metalness: 0, clearcoat: 0.8, emissive: 0x3a0010, emissiveIntensity: 0.5 });
  const liquid = new THREE.Mesh(new THREE.LatheGeometry(profile(R - 0.045, FILL), 64), blood);
  sample.add(liquid);
  const surface = new THREE.Mesh(new THREE.CircleGeometry(R - 0.045, 64), blood);
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = FILL;
  sample.add(surface);
  const glow = new THREE.PointLight(0xff2a4d, 5, 4);
  glow.position.set(0, -0.6, 0.7);
  sample.add(glow);

  // The reception's barcode label, wrapped on the front.
  const labelTex = new THREE.CanvasTexture(drawLabel());
  labelTex.colorSpace = THREE.SRGBColorSpace;
  labelTex.anisotropy = 4;
  const labelArc = Math.PI * 0.95;
  const label = new THREE.Mesh(
    new THREE.CylinderGeometry(R + 0.006, R + 0.006, 1.45, 64, 1, true, -labelArc / 2, labelArc),
    new THREE.MeshStandardMaterial({ map: labelTex, roughness: 0.55, metalness: 0 }),
  );
  label.position.y = -0.05;
  sample.add(label);

  // The cap: lavender, as an EDTA tube's is.
  const capMat = new THREE.MeshPhysicalMaterial({ color: 0x8b5cf6, roughness: 0.38, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.2 });
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.08, R + 0.08, 0.62, 64), capMat);
  cap.position.y = TOP + 0.18;
  sample.add(cap);
  const capTop = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.02, R + 0.08, 0.14, 64), capMat);
  capTop.position.y = TOP + 0.56;
  sample.add(capTop);
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R + 0.08, 0.012, 8, 72), new THREE.MeshStandardMaterial({ color: 0x6d28d9, roughness: 0.5 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = TOP + 0.0 + i * 0.16;
    sample.add(ring);
  }

  // ── The helix: the sample becoming data ──────────────────────────────────
  const N = weak ? 520 : 1150;
  const seeds = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    seeds[i * 4] = Math.random(); // where along the rise
    seeds[i * 4 + 1] = i % 2; // which strand
    seeds[i * 4 + 2] = (Math.random() - 0.5) * 0.28; // scatter
    seeds[i * 4 + 3] = 0.6 + Math.random() * 1.4; // size
  }
  const helixGeo = new THREE.BufferGeometry();
  helixGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  helixGeo.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  const helixMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixel: { value: renderer.getPixelRatio() },
      uA: { value: new THREE.Color(0x2f8bff) },
      uB: { value: new THREE.Color(0x22d3ee) },
    },
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform float uTime;
      uniform float uPixel;
      varying float vFade;
      varying float vMix;
      void main() {
        float t = fract(seed.x + uTime * 0.03);
        float ang = t * 12.566 + seed.y * 3.14159 + uTime * 0.32;
        float rad = 1.2 + 0.12 * sin(t * 18.0 + uTime * 0.8);
        vec3 p = vec3(cos(ang) * rad, -2.5 + t * 5.4, sin(ang) * rad * 0.85);
        p += vec3(seed.z, seed.z * 0.6, -seed.z);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = seed.w * uPixel * (26.0 / -mv.z);
        vFade = smoothstep(0.0, 0.14, t) * (1.0 - smoothstep(0.82, 1.0, t));
        vMix = t;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uA;
      uniform vec3 uB;
      varying float vFade;
      varying float vMix;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(mix(uA, uB, vMix), a * a * vFade * 0.95);
      }`,
  });
  const helix = new THREE.Points(helixGeo, helixMat);
  helix.frustumCulled = false;
  rig.add(helix);

  // ── Dust: depth, slowly turning ──────────────────────────────────────────
  const dotTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(160,200,255,0.6)');
    grad.addColorStop(1, 'rgba(160,200,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const DUST = weak ? 160 : 380;
  const dustPos = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 22;
    dustPos[i * 3 + 1] = (Math.random() - 0.5) * 12;
    dustPos[i * 3 + 2] = -Math.random() * 12 + 2;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({ size: 0.07, map: dotTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.7, color: 0x9cc8ff }),
  );
  scene.add(dust);

  // ── The cards, orbiting, each with a beam back to the sample ─────────────
  const kinds: CardKind[] = ['trend', 'whatsapp', 'device', 'verified'];
  const heights = [1.25, -0.35, 0.55, -1.3];
  const canvases = await Promise.all(kinds.map((k) => drawCard(k)));
  const beamMat = new THREE.LineBasicMaterial({ color: 0x3b9bff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
  const pulseMat = new THREE.SpriteMaterial({ map: dotTex, color: 0x7dd3fc, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const SEG = 28;
  const cards = canvases.map((canvas, i) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.45, (2.45 * canvas.height) / canvas.width), mat);
    rig.add(mesh);
    const beamGeo = new THREE.BufferGeometry();
    beamGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 3), 3));
    const beam = new THREE.Line(beamGeo, beamMat.clone());
    beam.frustumCulled = false;
    rig.add(beam);
    const pulse = new THREE.Sprite(pulseMat.clone());
    pulse.scale.setScalar(0.22);
    rig.add(pulse);
    return { mesh, mat, beam, pulse, phase: (i / kinds.length) * Math.PI * 2 + 0.5, y: heights[i] };
  });

  // ── Layout, pointer, scroll ──────────────────────────────────────────────
  let orbit = 2.9;
  const layout = () => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const viewH = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const viewW = viewH * camera.aspect;
    // The whole scene — the orbit and a card at each end — is about 2·orbit + 2.4 wide.
    if (camera.aspect > 1.05) {
      // The copy is on the right (RTL): the scene takes the left ~45%, whole.
      orbit = 2.5;
      const scale = Math.min(0.98, (viewW * 0.5) / (orbit * 2 + 2.4), (viewH * 0.86) / 4.6);
      rig.scale.setScalar(scale);
      rig.position.set(-viewW * 0.25, 0.05, 0);
    } else {
      // A phone: the top of the screen, above the copy, the scene fitted to the width.
      orbit = 2.3;
      const scale = Math.min((viewW * 0.94) / (orbit * 2 + 2.4), (viewH * 0.4) / 4.6);
      rig.scale.setScalar(scale);
      rig.position.set(0, viewH * 0.27, 0);
    }
  };
  new ResizeObserver(layout).observe(host);
  layout();

  const pointer = { x: 0, y: 0 };
  addEventListener('pointermove', (e) => {
    pointer.x = e.clientX / innerWidth - 0.5;
    pointer.y = e.clientY / innerHeight - 0.5;
  }, { passive: true });

  const timer = new THREE.Timer();
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3());
  const point = new THREE.Vector3();

  const frame = () => {
    timer.update();
    const t = reduceMotion ? 2.2 : timer.getElapsed();
    const scroll = Math.min(1, scrollY / innerHeight);

    helixMat.uniforms.uTime.value = t;
    sample.position.y = Math.sin(t * 0.8) * 0.08 - scroll * 0.6;
    sample.rotation.y = t * 0.25;
    helix.position.y = -scroll * 0.6;
    dust.rotation.y = t * 0.015;

    rig.rotation.y += (pointer.x * 0.5 - rig.rotation.y) * 0.05;
    rig.rotation.x += (pointer.y * 0.18 - rig.rotation.x) * 0.05;
    camera.position.z = 11 + scroll * 2.5;

    for (const card of cards) {
      const a = card.phase + t * 0.14;
      const x = Math.cos(a) * orbit;
      const z = Math.sin(a) * orbit * 0.55;
      card.mesh.position.set(x, card.y + Math.sin(t * 0.9 + card.phase) * 0.09 - scroll * 0.6, z);
      card.mesh.quaternion.copy(camera.quaternion);
      // Behind the tube: dimmer; in front: whole, and drawn last.
      const front = THREE.MathUtils.smoothstep(z, -orbit * 0.55, orbit * 0.55);
      card.mat.opacity = 0.28 + 0.72 * front;
      card.mesh.renderOrder = front > 0.5 ? 5 : 1;
      card.mesh.scale.setScalar(0.86 + front * 0.18);

      // The beam: from the tube at the card's height, bending outward, to the card.
      curve.v0.set(Math.cos(a) * 0.5, card.y * 0.7 + sample.position.y, Math.sin(a) * 0.5);
      curve.v1.set(Math.cos(a) * orbit * 0.6, card.y + 0.6 + sample.position.y, Math.sin(a) * orbit * 0.4);
      curve.v2.copy(card.mesh.position);
      const pos = card.beam.geometry.attributes.position as THREE.BufferAttribute;
      for (let s = 0; s <= SEG; s++) {
        curve.getPoint(s / SEG, point);
        pos.setXYZ(s, point.x, point.y, point.z);
      }
      pos.needsUpdate = true;
      (card.beam.material as THREE.LineBasicMaterial).opacity = 0.1 + 0.3 * front;
      curve.getPoint((t * 0.45 + card.phase) % 1, point);
      card.pulse.position.copy(point);
      (card.pulse.material as THREE.SpriteMaterial).opacity = 0.35 + 0.65 * front;
    }

    renderer.render(scene, camera);
  };

  const ready = () => host.classList.add('ready');
  if (reduceMotion) {
    frame();
    ready();
    addEventListener('resize', () => frame());
    return;
  }

  // Only while the hero is on screen.
  let running = false;
  const run = (on: boolean) => {
    if (on === running) return;
    running = on;
    renderer.setAnimationLoop(on ? frame : null);
  };
  new IntersectionObserver(([entry]) => run(entry.isIntersecting), { threshold: 0 }).observe(host);
  frame();
  requestAnimationFrame(ready);
}
