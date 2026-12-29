import {
  AbsoluteFill,
  Composition,
  Easing,
  Img,
  interpolate,
  registerRoot,
  staticFile,
  useCurrentFrame,
} from "remotion";

// One gain on its way out of the market: chart, sale, virtual card, receipt.
const STOPS = ["candles", "coins", "slab", "receipt"];
const GAP = 380;
const FIRST = 230;
const MIDDLE = 262;
const ARRIVES = [8, 42, 76, 110];

const eased = {
  extrapolateLeft: "clamp",
  extrapolateRight: "clamp",
  easing: Easing.bezier(0.6, 0, 0.2, 1),
} as const;

function Stop({ name, index }: { name: string; index: number }) {
  const frame = useCurrentFrame();
  const lit = interpolate(
    frame,
    [ARRIVES[index] - 4, ARRIVES[index] + 16],
    [0, 1],
    { ...eased, easing: Easing.out(Easing.cubic) },
  );
  const flash = interpolate(
    frame,
    [ARRIVES[index] - 2, ARRIVES[index] + 4, ARRIVES[index] + 26],
    [0, 1, 0],
    eased,
  );
  return (
    <>
      <div
        style={{
          position: "absolute",
          left: FIRST + index * GAP - 230,
          top: MIDDLE - 230,
          width: 460,
          height: 460,
          background: "radial-gradient(closest-side, #4a36ff, transparent)",
          opacity: lit * 0.28 + flash * 0.5,
        }}
      />
      <Img
        src={staticFile(`${name}.webp`)}
        style={{
          position: "absolute",
          left: FIRST + index * GAP - 165,
          top: MIDDLE - 165,
          width: 330,
          height: 330,
          objectFit: "contain",
          mixBlendMode: "screen",
          maskImage: "radial-gradient(closest-side, #000 72%, transparent)",
          opacity: 0.22 + lit * 0.78,
          filter: `saturate(${0.35 + lit * 0.65}) brightness(${1 + flash * 0.7})`,
          transform: `perspective(900px) translateY(${(1 - lit) * 26}px) rotateY(${(1 - lit) * -38}deg) scale(${0.86 + lit * 0.14})`,
        }}
      />
    </>
  );
}

function Flow() {
  const frame = useCurrentFrame();
  const head = interpolate(
    frame,
    [0, ...ARRIVES, 134],
    [-60, ...ARRIVES.map((_, index) => FIRST + index * GAP), 1660],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  return (
    <AbsoluteFill style={{ backgroundColor: "#03030d" }}>
      <div
        style={{
          position: "absolute",
          top: MIDDLE,
          width: "100%",
          height: 1,
          background: "#8f8cff38",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: MIDDLE - 1,
          left: 0,
          width: Math.max(head, 0),
          height: 3,
          background: "linear-gradient(90deg, #4a36ff66, #9cc2ff)",
          boxShadow: "0 0 24px 3px #4a36ff",
        }}
      />
      {STOPS.map((name, index) => (
        <Stop key={name} name={name} index={index} />
      ))}
      <div
        style={{
          position: "absolute",
          left: head - 90,
          top: MIDDLE - 90,
          width: 180,
          height: 180,
          background:
            "radial-gradient(closest-side, #fff, #9cc2ff 12%, #4a36ff88 32%, transparent)",
          mixBlendMode: "screen",
        }}
      />
    </AbsoluteFill>
  );
}

registerRoot(() => (
  <Composition
    id="Flow"
    component={Flow}
    durationInFrames={150}
    fps={30}
    width={1600}
    height={520}
  />
));
