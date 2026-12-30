import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { openRibbon } from "./ribbon";

/**
 * The brand scene, drawn live: a paper gain that crumples while a virtual card
 * takes its place, and the four objects of a trade on a turning ring.
 * `frame` depends only on its arguments, so a film can step through it.
 */
export type Act = "hero" | "story";

const COBALT = 0x1626ff;
const TAU = Math.PI * 2;

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const span = (value: number, from: number, to: number) =>
  clamp((value - from) / (to - from));
const inOut = (x: number) => x * x * (3 - 2 * x);
const out = (x: number) => 1 - (1 - x) ** 4;
/** Passes its mark by a little, then settles. */
const back = (x: number) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

function picture(
  width: number,
  height: number,
  draw: (pen: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d");
  if (pen) draw(pen);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A white studio with dark flags and strip lights: what chrome needs to see. */
function studio(renderer: THREE.WebGLRenderer): THREE.Texture {
  const room = new THREE.Scene();
  const add = (
    color: number,
    power: number,
    size: [number, number, number],
    at: [number, number, number],
  ) => {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(...size),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(power),
        side: THREE.DoubleSide,
      }),
    );
    box.position.set(...at);
    room.add(box);
  };
  add(0xc9d2f2, 0.75, [40, 40, 40], [0, 0, 0]);
  add(0x05070f, 1, [38, 5, 1], [0, -5, -18]);
  add(0x05070f, 1, [1, 7, 34], [-18, -2, 0]);
  add(0x0a0d1c, 1, [34, 1, 34], [0, -18, 0]);
  add(0x05070f, 1, [1, 30, 5], [18, 0, 5]);
  add(0xffffff, 5, [16, 1, 9], [0, 17, 4]);
  add(0xffffff, 4, [1, 14, 4], [-17, 5, 9]);
  add(0xffffff, 3.2, [5, 16, 1], [11, 4, 17]);
  add(0xffa27a, 1.6, [1, 6, 5], [17, -6, -7]);
  const maker = new THREE.PMREMGenerator(renderer);
  const map = maker.fromScene(room, 0.018).texture;
  maker.dispose();
  return map;
}

/** The brand mark as a solid: an R whose stem is torn like a receipt. */
function markShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-8, 9);
  s.lineTo(2, 9);
  s.bezierCurveTo(6, 9, 8.4, 6.4, 8.4, 3);
  s.bezierCurveTo(8.4, -0.2, 6.8, -2.2, 4.4, -3.2);
  s.lineTo(9, -10);
  s.lineTo(2.6, -10);
  s.lineTo(-1.4, -3.8);
  s.lineTo(-2, -3.8);
  s.lineTo(-2, -10);
  s.lineTo(-3.5, -8.2);
  s.lineTo(-5, -10);
  s.lineTo(-6.5, -8.2);
  s.lineTo(-8, -10);
  s.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-2, 4.2);
  hole.lineTo(-2, 1);
  hole.lineTo(1.2, 1);
  hole.bezierCurveTo(3.6, 1, 3.6, 4.2, 1.2, 4.2);
  hole.closePath();
  s.holes.push(hole);
  return s;
}

function roundedRect(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = w / 2;
  const y = h / 2;
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r);
  s.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y);
  s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r);
  s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

function makeProps(font: string) {
  const chrome = new THREE.MeshPhysicalMaterial({
    color: 0xe9ecf5,
    metalness: 1,
    roughness: 0.06,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: COBALT,
    metalness: 0.25,
    roughness: 0.12,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
  });
  const markSolid = new THREE.ExtrudeGeometry(markShape(), {
    depth: 1.6,
    bevelEnabled: true,
    bevelSize: 0.35,
    bevelThickness: 0.5,
    bevelSegments: 4,
    curveSegments: 20,
  });

  function mark(size: number) {
    const mesh = new THREE.Mesh(markSolid, chrome);
    mesh.scale.setScalar(size / 20);
    return mesh;
  }

  const edge = Array.from({ length: 13 }, (_, i) => {
    const a = -Math.PI / 2 + (i / 12) * Math.PI;
    return new THREE.Vector2(0.86 + Math.cos(a) * 0.1, Math.sin(a) * 0.13);
  });
  const rim = new THREE.LatheGeometry(
    [new THREE.Vector2(0, -0.13), ...edge, new THREE.Vector2(0.78, 0.09)],
    72,
  );
  const face = new THREE.CylinderGeometry(0.8, 0.8, 0.02, 64);
  function coin() {
    const group = new THREE.Group();
    const inlay = new THREE.Mesh(face, glass);
    inlay.position.y = 0.085;
    const sign = mark(0.8);
    sign.rotation.x = -Math.PI / 2;
    sign.position.y = 0.09;
    group.add(new THREE.Mesh(rim, chrome), inlay, sign);
    return group;
  }

  function coins() {
    const group = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const one = coin();
      one.position.set(Math.sin(i * 2.1) * 0.05, i * 0.27 - 0.85, 0);
      one.rotation.y = i * 0.7 + 0.3;
      group.add(one);
    }
    const lean = coin();
    lean.rotation.set(1.18, 0, -0.35);
    lean.position.set(0.95, -0.2, 0.75);
    group.add(lean);
    return group;
  }

  function card() {
    const group = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.ExtrudeGeometry(roundedRect(3.3, 2.06, 0.2), {
        depth: 0.06,
        bevelEnabled: true,
        bevelSize: 0.045,
        bevelThickness: 0.045,
        bevelSegments: 6,
        curveSegments: 18,
      }),
      chrome,
    );
    body.position.z = -0.03;
    const sheet = new THREE.ShapeGeometry(roundedRect(3.24, 2, 0.18), 18);
    const uv = sheet.attributes.uv;
    if (uv) {
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) / 3.24 + 0.5, uv.getY(i) / 2 + 0.5);
      }
    }
    const front = new THREE.Mesh(
      sheet,
      new THREE.MeshPhysicalMaterial({
        map: picture(1296, 800, (pen) => {
          pen.fillStyle = "#07080d";
          pen.fillRect(0, 0, 1296, 800);
          // The brand light runs through the black face, clear of the words.
          const silk = document.createElement("canvas");
          silk.width = 1296;
          silk.height = 800;
          const ribbon = openRibbon(silk, { seed: 4.9, lift: -0.12 });
          ribbon?.draw(0);
          pen.drawImage(silk, 0, 0);
          ribbon?.dispose();
          const shade = pen.createLinearGradient(0, 0, 1296, 0);
          shade.addColorStop(0.1, "#07080dd9");
          shade.addColorStop(0.62, "#07080d00");
          pen.fillStyle = shade;
          pen.fillRect(0, 0, 1296, 800);
          pen.fillStyle = "#ffffff";
          pen.font = `600 74px ${font}`;
          pen.fillText("Realized", 196, 146);
          pen.font = `500 40px ${font}`;
          pen.globalAlpha = 0.86;
          pen.fillText("Virtual card", 90, 712);
          pen.font = `500 54px "JetBrains Mono", monospace`;
          pen.fillText("••••  ••••  ••••  0000", 90, 636);
        }),
        metalness: 0,
        roughness: 0.6,
        specularIntensity: 0,
        clearcoat: 0.3,
        clearcoatRoughness: 0.03,
      }),
    );
    front.position.z = 0.078;
    const reverse = new THREE.Mesh(sheet, glass);
    reverse.rotation.y = Math.PI;
    reverse.position.z = -0.078;
    const chip = new THREE.Mesh(
      new RoundedBoxGeometry(0.46, 0.36, 0.05, 4, 0.025),
      chrome,
    );
    chip.position.set(-1.16, 0.12, 0.09);
    const sign = mark(0.24);
    sign.position.set(-1.26, 0.69, 0.08);
    group.add(body, front, reverse, chip, sign);
    return group;
  }

  function candles() {
    const group = new THREE.Group();
    const bars: [number, number][] = [
      [-0.62, 0.7],
      [-0.3, 0.95],
      [-0.42, 0.62],
      [0.18, 1.15],
      [0.62, 1.3],
    ];
    bars.forEach(([middle, height], i) => {
      const x = (i - 2) * 0.58;
      const material = i === 2 ? chrome : glass;
      const bar = new THREE.Mesh(
        new RoundedBoxGeometry(0.36, height, 0.36, 5, 0.08),
        material,
      );
      bar.position.set(x, middle, 0);
      const wick = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.03, height + 0.5, 6, 12),
        chrome,
      );
      wick.position.set(x, middle + 0.06, 0);
      group.add(bar, wick);
    });
    const path = new THREE.CatmullRomCurve3(
      [
        [-1.7, -1.1, -0.45],
        [-0.8, -0.35, -0.5],
        [0.05, -0.55, -0.45],
        [0.8, 0.75, -0.45],
        [1.75, 1.6, -0.3],
      ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    );
    group.add(
      new THREE.Mesh(new THREE.TubeGeometry(path, 90, 0.075, 18), chrome),
    );
    return group;
  }

  /** Paper stays white where the studio is dark. */
  function printed(
    map: THREE.Texture,
    more: THREE.MeshStandardMaterialParameters,
  ) {
    return new THREE.MeshStandardMaterial({
      map,
      emissiveMap: map,
      emissive: 0xffffff,
      emissiveIntensity: 0.3,
      side: THREE.DoubleSide,
      envMapIntensity: 1.5,
      ...more,
    });
  }

  function receipt() {
    const plane = new THREE.PlaneGeometry(1.7, 2.9, 10, 48);
    const at = plane.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < at.count; i++) {
      const y = at.getY(i);
      at.setZ(
        i,
        Math.sin(y * 1.9 + 0.5) * 0.16 + (y < -0.8 ? (y + 0.8) ** 2 * 0.3 : 0),
      );
    }
    plane.computeVertexNormals();
    const paper = picture(680, 1160, (pen) => {
      const line = (label: string, value: string, y: number, big = false) => {
        pen.font = `${big ? 700 : 500} ${big ? 50 : 38}px ${font}`;
        pen.textAlign = "left";
        pen.fillText(label, 56, y);
        pen.font = `${big ? 700 : 500} ${big ? 50 : 38}px "JetBrains Mono", monospace`;
        pen.textAlign = "right";
        pen.fillText(value, 624, y);
      };
      pen.beginPath();
      pen.moveTo(0, 0);
      pen.lineTo(680, 0);
      for (let i = 0; i <= 20; i++) {
        pen.lineTo(680 - i * 34, i % 2 ? 1160 : 1126);
      }
      pen.closePath();
      pen.fillStyle = "#ffffff";
      pen.fill();
      pen.fillStyle = "#0b0e1c";
      pen.font = `700 78px ${font}`;
      pen.fillText("Dinner", 56, 150);
      pen.font = `500 32px ${font}`;
      pen.globalAlpha = 0.7;
      pen.fillText("Sample receipt", 56, 204);
      pen.globalAlpha = 1;
      const dash = (y: number) => {
        for (let x = 56; x < 620; x += 26) pen.fillRect(x, y, 14, 4);
      };
      dash(262);
      line("Spent", "$30.00", 350);
      line("Bought for", "$100.00", 424);
      line("Sold for", "$200.00", 498);
      line("Profit share", "50%", 572);
      dash(640);
      pen.fillStyle = "#2436ff";
      line("Counts", "+$15.00", 746, true);
      pen.fillStyle = "#0b0e1c";
      for (let i = 0, x = 56; x < 620; i++) {
        const w = [4, 9, 5, 14, 6, 4, 11][i % 7] ?? 6;
        pen.fillRect(x, 850, w, 130);
        x += w + ([6, 5, 9, 6][i % 4] ?? 6);
      }
    });
    return new THREE.Mesh(
      plane,
      printed(paper, { alphaTest: 0.5, roughness: 0.75 }),
    );
  }

  /** The gain that only exists on a screen: a printed chart on thin paper. */
  function gain() {
    const plane = new THREE.PlaneGeometry(3.7, 2.7, 46, 34).toNonIndexed();
    const at = plane.attributes.position as THREE.BufferAttribute;
    const flat = Float32Array.from(at.array);
    const folds = Array.from({ length: 11 }, (_, i) => {
      const angle = i * 2.399;
      return {
        x: Math.cos(angle),
        y: Math.sin(angle),
        rate: 0.45 + (i % 5) * 0.28,
        shift: (i * 0.377) % 1,
        depth: 0.5 / (1 + i * 0.32),
      };
    });
    const mesh = new THREE.Mesh(
      plane,
      printed(
        picture(1480, 1080, (pen) => {
          pen.fillStyle = "#ffffff";
          pen.fillRect(0, 0, 1480, 1080);
          pen.fillStyle = "#d5dcf4";
          for (let x = 60; x < 1480; x += 80) pen.fillRect(x, 0, 2, 1080);
          for (let y = 60; y < 1080; y += 80) pen.fillRect(0, y, 1480, 2);
          pen.fillStyle = "#0b0e1c";
          pen.font = `600 58px ${font}`;
          pen.fillText("Unrealized gain", 90, 150);
          pen.font = `700 190px ${font}`;
          pen.fillText("+$1,240", 78, 340);
          pen.strokeStyle = "#2436ff";
          pen.lineWidth = 16;
          pen.lineJoin = "round";
          pen.lineCap = "round";
          pen.beginPath();
          const ys = [
            900, 860, 890, 780, 810, 700, 740, 590, 620, 470, 430, 300,
          ];
          ys.forEach((y, i) => {
            pen.lineTo(100 + i * 116, y);
          });
          pen.stroke();
        }),
        { roughness: 0.85, flatShading: true },
      ),
    );
    let last = -1;
    function crumple(k: number) {
      if (Math.abs(k - last) < 0.0005) return;
      last = k;
      const ball = inOut(span(k, 0.25, 1));
      for (let i = 0; i < at.count; i++) {
        const x = flat[i * 3] ?? 0;
        const y = flat[i * 3 + 1] ?? 0;
        let z = 0;
        for (const fold of folds) {
          const s = (x * fold.x + y * fold.y) * fold.rate + fold.shift;
          z += (Math.abs(s - Math.floor(s) - 0.5) * 2 - 0.5) * fold.depth;
        }
        const u = (x / 3.7) * TAU * 0.98;
        const v = (y / 2.7) * Math.PI * 0.94;
        const r = 0.72 + z * 0.3;
        at.setXYZ(
          i,
          mix(x * (1 - 0.25 * k), Math.sin(u) * Math.cos(v) * r, ball),
          mix(y * (1 - 0.25 * k), Math.sin(v) * r, ball),
          mix(z * Math.min(1, k * 2.2), Math.cos(u) * Math.cos(v) * r, ball),
        );
      }
      at.needsUpdate = true;
      plane.computeVertexNormals();
    }
    crumple(0);
    return { mesh, crumple };
  }

  return { coin, coins, card, candles, receipt, gain };
}

export type Scene = {
  resize: (width: number, height: number, ratio: number) => void;
  frame: (
    seconds: number,
    progress: number,
    pointer?: { x: number; y: number },
  ) => void;
  dispose: () => void;
};

export function openScene(
  canvas: HTMLCanvasElement,
  act: Act,
  font = "Outfit, sans-serif",
): Scene {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  scene.environment = studio(renderer);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(-3, 5, 6);
  scene.add(key);
  const props = makeProps(font);
  const world = new THREE.Group();
  scene.add(world);
  let play: (t: number, p: number, x: number, y: number) => void;

  if (act === "hero") {
    const { mesh: paper, crumple } = props.gain();
    const card = props.card();
    const orbit = Array.from({ length: 6 }, (_, i) => {
      const one = props.coin();
      one.scale.setScalar(0.3 + (i % 3) * 0.09);
      world.add(one);
      return one;
    });
    world.add(paper, card);
    camera.position.set(0, 0, 9.6);
    play = (t, p, x, y) => {
      const k = inOut(span(t, 0.9, 2.1));
      crumple(k);
      const gone = out(span(t, 1.7, 3));
      paper.scale.setScalar(mix(0.98, 0.6, k));
      paper.position.set(
        0.3 - 2 * gone,
        -1.55 * gone + p,
        mix(0.4, -0.2, gone),
      );
      paper.rotation.set(
        -0.18 + k * 2.4 + t * 0.12 * gone,
        0.42 - k * 1.2,
        0.08 + k * 1.1 + p,
      );
      const seen = span(t, 1.75, 3.1);
      const land = seen > 0 ? back(seen) : 0;
      card.visible = seen > 0;
      card.scale.setScalar(Math.max(0.001, land) * 0.98);
      card.rotation.set(
        -0.3 + Math.sin(t * 0.7) * 0.05 + y * 0.16,
        -0.42 +
          (1 - land) * -4.6 +
          Math.sin(t * 0.55) * 0.09 +
          x * 0.3 +
          p * 3.4,
        0.16 + Math.sin(t * 0.45) * 0.02,
      );
      card.position.set(0.42, 0.16 + Math.sin(t * 0.9) * 0.06 + p * 1.1, 0.5);
      orbit.forEach((one, i) => {
        const here = out(span(t, 2.2 + i * 0.09, 3.6 + i * 0.09));
        const a = (i / orbit.length) * TAU + t * 0.16 + p * 2 + 0.5;
        one.visible = here > 0;
        one.position.set(
          Math.cos(a) * 2.35 * here,
          Math.sin(a) * 1.75 * here + p * (i % 2 ? 2 : -1),
          Math.sin(a * 1.0 + 0.8) * 0.9,
        );
        one.rotation.set(1.1 + Math.sin(t * 0.6 + i), t * 0.5 + i, 0.4);
      });
      world.rotation.set(y * 0.05, x * 0.08, 0);
    };
  } else {
    scene.fog = new THREE.Fog(0x0b2280, 8.5, 17);
    const ring = new THREE.Group();
    const things = [
      props.coins(),
      props.candles(),
      props.card(),
      props.receipt(),
    ];
    const seats = things.map((thing, i) => {
      const seat = new THREE.Group();
      const a = (i / things.length) * TAU;
      seat.position.set(Math.sin(a) * 3.1, 0, Math.cos(a) * 3.1);
      seat.rotation.y = a;
      seat.add(thing);
      ring.add(seat);
      return seat;
    });
    world.add(ring);
    camera.position.set(0, 0.95, 11.2);
    camera.lookAt(0, 0, 1.6);
    play = (t, p, x, y) => {
      const turn = p;
      ring.rotation.y = (-turn / things.length) * TAU;
      seats.forEach((seat, i) => {
        const near = Math.max(0, 1 - Math.abs(turn - i));
        const thing = things[i];
        if (!thing) return;
        seat.scale.setScalar(mix(0.62, 1.12, inOut(near)));
        thing.position.y = Math.sin(t * 0.9 + i) * 0.07;
        thing.rotation.set(
          (i === 0 ? 0.34 : 0.04) + y * 0.12 * near,
          (i === 2 ? -0.5 : i === 1 ? -0.35 : i === 3 ? 0.35 : 0.2) +
            Math.sin(t * 0.5 + i) * 0.1 +
            x * 0.3 * near,
          i === 2 ? 0.12 : i === 3 ? -0.05 : 0,
        );
      });
    };
  }

  return {
    resize(width, height, ratio) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      // A narrow frame steps back until the whole scene fits its width.
      camera.fov =
        camera.aspect < 1.15 ? 30 * (1.15 / camera.aspect) ** 0.9 : 30;
      camera.updateProjectionMatrix();
    },
    frame(seconds, progress, pointer = { x: 0, y: 0 }) {
      play(seconds, progress, pointer.x, pointer.y);
      renderer.render(scene, camera);
    },
    dispose() {
      scene.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        node.geometry.dispose();
        for (const material of [node.material].flat()) {
          material.map?.dispose();
          material.dispose();
        }
      });
      scene.environment?.dispose();
      renderer.dispose();
    },
  };
}
