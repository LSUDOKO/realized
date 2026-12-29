import { Art } from "./art";
import { Tilt } from "./tilt";

const threads = Array.from({ length: 32 }, (_, line) => {
  const t = line / 31;
  return `M-20 ${255 + t * 180} C310 ${540 - t * 350}, 460 ${10 + t * 540}, 740 ${225 + t * 50} S1020 ${10 + t * 260}, 1220 ${165 + t * 70}`;
});

export function HeroScene() {
  return (
    <div aria-hidden="true" className="hero-scene">
      <svg
        viewBox="0 0 1200 600"
        fill="none"
        className="hero-threads"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="silk">
            <stop stopColor="var(--accent)" stopOpacity="0" />
            <stop offset=".35" stopColor="var(--accent)" />
            <stop offset=".68" stopColor="#ffdfa6" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g stroke="url(#silk)" strokeWidth=".8" opacity=".38">
          {threads.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
      </svg>
      <Tilt className="hero-product" max={5}>
        <Art name="stack" eager className="floating w-full" />
      </Tilt>
    </div>
  );
}
