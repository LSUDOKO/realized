import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";

gsap.registerPlugin(ScrollTrigger);

type Icon = (pen: CanvasRenderingContext2D) => void;

const drawCandles: Icon = (pen) => {
  const candles = [
    [96, 250, 350],
    [176, 200, 310],
    [256, 230, 290],
    [336, 150, 260],
    [416, 110, 200],
  ];
  for (const [x, top, bottom] of candles) {
    pen.fillRect(x - 4, top - 40, 8, bottom - top + 80);
    pen.beginPath();
    pen.roundRect(x - 24, top, 48, bottom - top, 10);
    pen.fill();
  }
};

const drawSlab: Icon = (pen) => {
  pen.lineWidth = 16;
  pen.beginPath();
  pen.roundRect(84, 144, 344, 224, 34);
  pen.stroke();
  pen.fillRect(84, 200, 344, 38);
  pen.beginPath();
  pen.roundRect(124, 290, 90, 30, 10);
  pen.fill();
};

const drawReceipt: Icon = (pen) => {
  pen.lineWidth = 16;
  pen.lineJoin = "round";
  pen.beginPath();
  pen.moveTo(150, 410);
  pen.lineTo(150, 100);
  pen.lineTo(362, 100);
  pen.lineTo(362, 410);
  for (let i = 1; i <= 6; i += 1) {
    pen.lineTo(362 - i * 35.4, i % 2 ? 378 : 410);
  }
  pen.closePath();
  pen.stroke();
  pen.fillRect(194, 166, 124, 14);
  pen.fillRect(194, 216, 84, 14);
  pen.fillRect(194, 290, 124, 22);
};

const TILE = 2.2;
const CORNER = 0.52;

/** A tile's lit face with its icon. Painted, so the icon is always readable. */
function faceTexture(draw: Icon): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1024;
  const pen = canvas.getContext("2d");
  if (pen) {
    pen.scale(2, 2);
    const inside = pen.createRadialGradient(256, 256, 20, 256, 256, 350);
    inside.addColorStop(0, "#2c1fc4");
    inside.addColorStop(0.6, "#21149c");
    inside.addColorStop(1, "#4d3cff");
    pen.fillStyle = inside;
    pen.beginPath();
    pen.roundRect(0, 0, 512, 512, (CORNER / TILE) * 512);
    pen.fill();
    pen.fillStyle = "#dfe4ff";
    pen.strokeStyle = "#dfe4ff";
    pen.shadowColor = "#8fa6ff";
    pen.shadowBlur = 30;
    pen.translate(56, 56);
    pen.scale(0.78, 0.78);
    draw(pen);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A thick rounded square, lying flat, `extra` larger on every side. */
function slab(extra: number): THREE.BufferGeometry {
  const half = TILE / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-half + CORNER, -half);
  shape.lineTo(half - CORNER, -half);
  shape.absarc(half - CORNER, -half + CORNER, CORNER, -Math.PI / 2, 0);
  shape.absarc(half - CORNER, half - CORNER, CORNER, 0, Math.PI / 2);
  shape.absarc(-half + CORNER, half - CORNER, CORNER, Math.PI / 2, Math.PI);
  shape.absarc(-half + CORNER, -half + CORNER, CORNER, Math.PI, Math.PI * 1.5);
  const solid = new THREE.ExtrudeGeometry(shape, {
    depth: 0.12,
    bevelThickness: 0.1 + extra,
    bevelSize: 0.1 + extra,
    bevelSegments: 8,
    curveSegments: 20,
  });
  solid.translate(0, 0, -0.06);
  solid.rotateX(-Math.PI / 2);
  return toCreasedNormals(solid, 0.7);
}

/** Light on a flat plane: bright in the middle, gone at the edge. */
function light(fragment: string, uniforms = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { power: { value: 1 }, ...uniforms },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 at;
      void main() {
        at = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 at;
      uniform float power;
      ${fragment}`,
  });
}

const BEAM = `
  void main() {
    float x = abs(at.x - 0.5) * 2.0;
    float core = exp(-x * x * 3200.0);
    float halo = exp(-x * x * 60.0) * 0.3 + exp(-x * 5.0) * 0.1;
    float ends = smoothstep(0.0, 0.16, at.y) * smoothstep(1.0, 0.85, at.y);
    vec3 color = mix(vec3(0.24, 0.3, 1.0), vec3(1.0), core);
    gl_FragColor = vec4(color, (core + halo) * ends * power);
  }`;

const GLOW = `
  void main() {
    float d = length(at - 0.5) * 2.0;
    float a = exp(-d * d * 7.0) * smoothstep(1.0, 0.6, d);
    gl_FragColor = vec4(mix(vec3(0.3, 0.35, 1.0), vec3(1.0), a * a), a * power);
  }`;

const FLOOR = `
  void main() {
    vec2 cell = at * 46.0;
    vec2 edge = abs(fract(cell - 0.5) - 0.5) / fwidth(cell);
    float line = 1.0 - min(min(edge.x, edge.y), 1.0);
    float d = length(at - 0.5) * 2.0;
    float pool = exp(-d * d * 60.0) * 0.55;
    float fade = pow(max(0.0, 1.0 - d), 1.6);
    gl_FragColor = vec4(0.45, 0.43, 1.0, (line * 0.5 * fade + pool) * power);
  }`;

/**
 * Starts the scene in `box`. Returns how to stop it, or null without WebGL.
 * Calls `onSlow` when the computer can't keep up, so the still can take over.
 */
export function startHero(
  box: HTMLElement,
  onSlow: () => void,
): (() => void) | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.domElement.style.display = "block";
  box.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
  const room = new RoomEnvironment();
  const maker = new THREE.PMREMGenerator(renderer);
  const surroundings = maker.fromScene(room, 0.03);
  scene.environment = surroundings.texture;
  maker.dispose();

  const top = new THREE.PointLight(0x9db8ff, 26, 18);
  top.position.set(0, 5.4, 0.6);
  const side = new THREE.DirectionalLight(0x3f5cff, 1.6);
  side.position.set(-4, 2, 5);
  scene.add(top, side);

  const world = new THREE.Group();
  scene.add(world);

  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x160fd0,
    emissive: 0x0d08a0,
    emissiveIntensity: 0.55,
    metalness: 0.2,
    roughness: 0.2,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: 0.5,
    transparent: true,
    opacity: 0.86,
  });
  // The bright rim that makes the edge read as thick glass.
  const rim = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying float edge;
      void main() {
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        edge = 1.0 - abs(dot(n, normalize(-seen.xyz)));
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      varying float edge;
      void main() {
        float a = pow(edge, 3.2);
        gl_FragColor = vec4(mix(vec3(0.36, 0.3, 1.0), vec3(0.86, 0.92, 1.0), a), a * 0.95);
      }`,
  });
  const block = slab(0);
  const shell = slab(0.01);
  const face = new THREE.PlaneGeometry(TILE, TILE);
  const spot = new THREE.PlaneGeometry(1.7, 1.7);
  const glow = light(GLOW);
  glow.uniforms.power.value = 0.9;

  const leans = [
    [0.1, 0.12, -0.08],
    [-0.08, -0.16, 0.07],
    [0.07, 0.2, 0.1],
  ];
  const tiles = [drawCandles, drawSlab, drawReceipt].map((draw, index) => {
    const tile = new THREE.Group();
    const icon = new THREE.Mesh(
      face,
      new THREE.MeshBasicMaterial({
        map: faceTexture(draw),
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    icon.rotation.x = -Math.PI / 2;
    icon.position.y = 0.165;
    const shine = new THREE.Mesh(spot, glow);
    shine.rotation.x = -Math.PI / 2;
    // Where the beam lands, at the far corner, so it leaves the icon clear.
    shine.position.set(-0.5, 0.18, -0.5);
    shine.renderOrder = 1;
    tile.add(
      new THREE.Mesh(block, glass),
      new THREE.Mesh(shell, rim),
      icon,
      shine,
    );
    tile.position.y = 1.75 - index * 1.55;
    tile.rotation.set(leans[index][0], leans[index][1], leans[index][2]);
    world.add(tile);
    return tile;
  });

  const beam = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 12), light(BEAM));
  beam.position.set(0, 3.4, -0.7);
  scene.add(beam);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), light(FLOOR));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -2.75;
  scene.add(floor);

  // Small coins that circle the stack.
  const coinShape = new THREE.CylinderGeometry(0.26, 0.26, 0.09, 40);
  const coinShell = new THREE.CylinderGeometry(0.27, 0.27, 0.1, 40);
  const coins = Array.from({ length: 7 }, (_, index) => {
    const coin = new THREE.Group();
    coin.add(new THREE.Mesh(coinShape, glass), new THREE.Mesh(coinShell, rim));
    coin.scale.setScalar(0.55 + ((index * 37) % 10) / 14);
    coin.rotation.set(index * 1.3, index * 0.7, index * 0.4);
    scene.add(coin);
    return coin;
  });

  const dust = new THREE.BufferGeometry();
  const spots = new Float32Array(260 * 3);
  for (let i = 0; i < spots.length; i += 3) {
    spots[i] = (Math.random() - 0.5) * 15;
    spots[i + 1] = Math.random() * 9 - 3;
    spots[i + 2] = (Math.random() - 0.5) * 9 - 1;
  }
  dust.setAttribute("position", new THREE.BufferAttribute(spots, 3));
  const stars = new THREE.Points(
    dust,
    new THREE.PointsMaterial({
      color: 0xb9c6ff,
      size: 0.026,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  scene.add(stars);

  function size() {
    const { clientWidth: width, clientHeight: height } = box;
    if (width === 0 || height === 0) return;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    // Far enough back that the stack fits a narrow phone as well.
    const far = camera.aspect < 0.85 ? 15.5 : 13;
    camera.position.set(0, 4.3, far);
    camera.lookAt(0, 0.15, 0);
    camera.updateProjectionMatrix();
  }
  const resizer = new ResizeObserver(size);
  resizer.observe(box);
  size();

  const pointer = { x: 0, y: 0 };
  const lean = { x: 0, y: 0 };
  const scroll = { away: 0 };
  function point(event: PointerEvent) {
    if (event.pointerType !== "mouse") return;
    pointer.x = event.clientX / innerWidth - 0.5;
    pointer.y = event.clientY / innerHeight - 0.5;
  }
  addEventListener("pointermove", point, { passive: true });

  // The first frame compiles the shaders. After it, time is real time, so a
  // slow computer skips frames and never crawls through the entrance.
  renderer.render(scene, camera);
  gsap.ticker.lagSmoothing(0);

  const context = gsap.context(() => {
    const enter = gsap.timeline({ defaults: { ease: "power3.out" } });
    enter.from((beam.material as THREE.ShaderMaterial).uniforms.power, {
      value: 0,
      duration: 1.4,
    });
    tiles.forEach((tile, index) => {
      enter
        .from(tile.position, { y: 7 + index, duration: 1.5 }, index * 0.16)
        .from(tile.rotation, { x: 1.5, z: -1, duration: 1.7 }, index * 0.16);
      gsap.to(tile.position, {
        y: `+=${0.13 + index * 0.02}`,
        duration: 2.6 + index * 0.5,
        ease: "sine.inOut",
        yoyo: true,
        repeat: -1,
        delay: 1.9 + index * 0.2,
      });
    });
    gsap.to(scroll, {
      away: 1,
      ease: "none",
      scrollTrigger: {
        trigger: box,
        start: "top top",
        end: "bottom top",
        scrub: 0.6,
      },
    });
  });

  const clock = new THREE.Timer();
  let frames = 0;
  let began = 0;
  function draw() {
    if (frames === 0) began = performance.now();
    frames += 1;
    if (frames === 45 && performance.now() - began > 45 * 110) {
      onSlow();
      return;
    }
    clock.update();
    const now = clock.getElapsed();
    lean.x += (pointer.x - lean.x) * 0.05;
    lean.y += (pointer.y - lean.y) * 0.05;
    world.rotation.y = -0.78 + lean.x * 0.9 + scroll.away * 1.4;
    world.rotation.x = lean.y * 0.28;
    world.position.y = scroll.away * 1.2;
    camera.position.x = lean.x * 1.1;
    camera.lookAt(0, 0.15, 0);
    coins.forEach((coin, index) => {
      const angle = now * 0.16 + (index / coins.length) * Math.PI * 2;
      const reach = 2.75 + (index % 3) * 0.42;
      coin.position.set(
        Math.cos(angle) * reach,
        Math.sin(now * 0.5 + index * 1.9) * 0.5 + (index % 4) * 0.9 - 1.3,
        Math.sin(angle) * reach,
      );
      coin.rotation.x += 0.006;
      coin.rotation.y += 0.009;
    });
    stars.rotation.y = now * 0.012;
    renderer.render(scene, camera);
  }

  // Draws only while someone can see it.
  let seen = false;
  const run = () => {
    // Time spent out of sight must not count as slow.
    frames = 0;
    renderer.setAnimationLoop(seen && !document.hidden ? draw : null);
  };
  const watcher = new IntersectionObserver(([entry]) => {
    seen = entry.isIntersecting;
    run();
  });
  watcher.observe(box);
  document.addEventListener("visibilitychange", run);

  return () => {
    renderer.setAnimationLoop(null);
    watcher.disconnect();
    resizer.disconnect();
    document.removeEventListener("visibilitychange", run);
    removeEventListener("pointermove", point);
    context.revert();
    scene.traverse((thing) => {
      if (!(thing instanceof THREE.Mesh || thing instanceof THREE.Points)) {
        return;
      }
      thing.geometry.dispose();
      if (thing.material instanceof THREE.MeshBasicMaterial) {
        thing.material.map?.dispose();
      }
      thing.material.dispose();
    });
    surroundings.dispose();
    room.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };
}
