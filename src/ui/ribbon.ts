/**
 * The brand light: sheets of blue silk on black, in one fragment shader. `t` is
 * the only clock, so a film can step through the same code. The canvas is black
 * where there is no light: put it on a black page.
 */
const VERTEX =
  "attribute vec2 a;varying vec2 v;void main(){v=a*.5+.5;gl_Position=vec4(a,0.,1.);}";

const FRAGMENT = `precision highp float;
uniform vec2 r;
uniform float t, seed, lift;
varying vec2 v;
float grain(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
vec3 ramp(float x) {
  vec3 black = vec3(.008, .010, .022), navy = vec3(.03, .06, .42);
  vec3 cobalt = vec3(.10, .26, 1.), azure = vec3(.28, .66, 1.);
  vec3 ice = vec3(.74, .88, 1.);
  return x < .3 ? mix(black, navy, x / .3)
    : x < .56 ? mix(navy, cobalt, (x - .3) / .26)
    : x < .8 ? mix(cobalt, azure, (x - .56) / .24)
    : mix(azure, ice, (x - .8) / .2);
}
void main() {
  vec2 p = (v * r - .5 * r) / r.y;
  p.y -= lift;
  float s = t * .12 + seed;
  vec3 color = vec3(0.);
  float cover = 0.;
  for (int i = 0; i < 4; i++) {
    float f = float(i);
    // Each sheet is a curve with a soft side and a sharp, folded side.
    float bend = .34 * sin(p.x * 1.15 + s * 1.3 + f * .55)
      + .13 * sin(p.x * 2.6 - s * .9 + f * 1.7);
    float middle = p.x * .52 - .22 + bend + f * .055;
    float wide = .20 + .10 * sin(p.x * 1.7 + s + f * 2.1);
    float d = (p.y - middle) / wide;
    float on = smoothstep(-1., -.2, d) * (1. - smoothstep(.93, 1., d));
    float fold = .5 + .5 * sin(d * 5.2 + p.x * (2.2 + f * .5) + s * 2. + f * 1.4);
    float light = on * (.16 + .50 * pow(max(d * .5 + .5, 0.), 2.2)
      + .34 * pow(fold, 3.));
    float rim = exp(-pow((d - .95) / .045, 2.)) * (.35 + .65 * fold);
    float x = clamp(light + rim * .55, 0., 1.);
    vec3 c = ramp(x);
    // A touch of violet at the far end, never in the highlights.
    c = mix(c, c * vec3(1.7, .7, 1.05), .6 * smoothstep(.3, -1.1, p.x) * (1. - smoothstep(.5, .72, x)));
    float a = on * .9 * smoothstep(.02, .3, light);
    color = mix(color, c, a) + c * rim * .35;
    cover = max(cover, max(a, rim));
  }
  float noise = (grain(gl_FragCoord.xy + fract(t) * 91.) - .5) * .035;
  color = clamp(color + noise * cover, 0., 1.);
  // Premultiplied: the page shows where there is no silk. No channel may pass
  // the alpha, or the hue shifts.
  gl_FragColor = vec4(color, max(clamp(cover, 0., 1.), max(color.r, max(color.g, color.b))));
}`;

export type Ribbon = {
  draw: (seconds: number) => void;
  dispose: () => void;
};

/** Null without WebGL. `seed` picks the fold, `lift` moves it up. */
export function openRibbon(
  canvas: HTMLCanvasElement,
  { seed = 0, lift = 0 }: { seed?: number; lift?: number } = {},
): Ribbon | null {
  const gl = canvas.getContext("webgl", {
    antialias: false,
    preserveDrawingBuffer: true,
  });
  const program = gl?.createProgram();
  if (!gl || !program) return null;
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "a");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  // biome-ignore lint/correctness/useHookAtTopLevel: a WebGL call, not a hook
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const size = at("r");
  const time = at("t");
  gl.uniform1f(at("seed"), seed);
  gl.uniform1f(at("lift"), lift);
  return {
    draw(seconds) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(size, canvas.width, canvas.height);
      gl.uniform1f(time, seconds);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose: () => gl.getExtension("WEBGL_lose_context")?.loseContext(),
  };
}
