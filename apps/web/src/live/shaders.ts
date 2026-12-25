/**
 * Every beam is five texels in one small float texture, read by two shaders: one lights the surfaces, the other the haze in the air. Both cut
 * the same gobo out of the same cone, so what hangs in the air fits what lands on the floor, and any number of beams costs no extra textures.
 */
export const TEXELS = 5
const BEAMS = /* glsl */ `
  uniform sampler2D beams; uniform sampler2D gobos;
  struct Beam { vec3 apex; float tangent; vec3 dir; float from; vec3 light; float soft; float gobo; float angle; float air; float reach; vec3 up; };
  Beam beamAt(int i) {
    vec4 a = texelFetch(beams, ivec2(0, i), 0), b = texelFetch(beams, ivec2(1, i), 0), c = texelFetch(beams, ivec2(2, i), 0), d = texelFetch(beams, ivec2(3, i), 0), e = texelFetch(beams, ivec2(4, i), 0);
    return Beam(a.xyz, a.w, b.xyz, b.w, c.rgb, c.a, d.x, d.y, d.z, d.w, e.xyz);
  }
  // How much light there is at a point, given relative to the tip of the cone: the edge, the gobo, and thinner with distance.
  float inBeam(Beam b, vec3 p, float lod) {
    float h = dot(p, b.dir);
    if (h < b.from) return 0.0;
    vec3 off = p - b.dir * h; float wide = h * b.tangent, r = length(off) / wide;
    if (r >= 1.0) return 0.0;
    float edge = mix(smoothstep(1.0, 0.86, r) * (0.8 + 0.2 * (1.0 - r * r)), pow(1.0 - r * r, 1.6), b.soft);
    if (b.gobo > 0.5) {
      vec3 side = cross(b.dir, b.up); vec2 uv = vec2(dot(off, side), dot(off, b.up)) / wide; float s = sin(b.angle), c = cos(b.angle);
      uv = clamp(mat2(c, s, -s, c) * uv * 0.5 + 0.5, 0.01, 0.99);
      float cell = floor(b.gobo + 0.5); uv = (vec2(mod(cell, 4.0), floor(cell / 4.0)) + uv) / 4.0;
      edge *= textureLod(gobos, uv, lod).r * 1.5;
    }
    return edge / (0.6 + h * h * 0.16);
  }`

export const SURFACE_VERTEX = /* glsl */ `
  out vec3 world; out vec3 facing; out vec3 tint; out vec3 local;
  void main() {
    vec4 p = vec4(position, 1.0); vec3 n = normal; tint = vec3(1.0); local = position;
    #ifdef USE_INSTANCING
      p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
    #endif
    #ifdef USE_INSTANCING_COLOR
      tint = instanceColor;
    #endif
    p = modelMatrix * p; world = p.xyz; facing = mat3(modelMatrix) * n; gl_Position = projectionMatrix * viewMatrix * p;
  }`
export const SURFACE_FRAGMENT = /* glsl */ `
  precision highp float; precision highp int; precision highp sampler2D;
  in vec3 world; in vec3 facing; in vec3 tint; in vec3 local; out vec4 colour;
  uniform vec3 base; uniform float ambient; uniform vec3 glow; uniform float grid; uniform float shine; uniform float chosen; uniform int count; uniform vec3 room;
  ${BEAMS}
  void main() {
    vec3 n = normalize(facing), look = normalize(cameraPosition - world); if (dot(n, look) < 0.0) n = -n;
    vec3 own = base * tint;
    if (grid > 0.0) { // boards of a metre, so the eye can judge distances
      vec2 g = abs(fract(world.xz + vec2(0.5, 0.0)) - 0.5), w = fwidth(world.xz) * 1.2; float line = max(smoothstep(0.5 - 0.006 - w.x, 0.5, g.x), smoothstep(0.5 - 0.006 - w.y, 0.5, g.y));
      own *= 1.0 - 0.35 * line * grid; own *= 0.93 + 0.07 * sin(floor(world.x + 0.5) * 12.9 + floor(world.z) * 78.2);
    }
    vec3 lit = own * (ambient * (0.55 + 0.45 * n.y) + 0.004) + own * glow * (0.6 + 0.4 * n.y), mirror = reflect(-look, n);
    for (int i = 0; i < count; i++) {
      Beam b = beamAt(i); vec3 p = world - b.apex; float amount = inBeam(b, p, 0.0);
      if (amount <= 0.0) continue;
      vec3 way = normalize(p); float straight = max(dot(n, -way), 0.0);
      lit += b.light * amount * (own * (0.12 + 0.88 * straight) + shine * pow(max(dot(mirror, -way), 0.0), 24.0));
    }
    if (chosen > 0.0) lit += vec3(1.0, 0.55, 0.12) * chosen * (0.12 + 0.5 * pow(1.0 - max(dot(n, look), 0.0), 2.0));
    colour = vec4(lit, 1.0);
  }`

/** The LEDs or lens on the front of a light. */
export const FRONT_VERTEX = /* glsl */ `out vec2 at; out vec3 world; out vec3 facing; void main() { at = uv; vec4 p = modelMatrix * vec4(position, 1.0); world = p.xyz; facing = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * p; }`
export const FRONT_FRAGMENT = /* glsl */ `
  precision highp float; in vec2 at; in vec3 world; in vec3 facing; out vec4 colour;
  uniform vec3 strips[32]; uniform vec2 cells; uniform float whiteRows; uniform float white; uniform float dots; uniform float power;
  void main() {
    vec2 c = at * cells, f = fract(c) - 0.5; float x = clamp(floor(c.x), 0.0, cells.x - 1.0), row = floor(c.y);
    bool single = cells.x * cells.y < 1.5, inner = !single && abs(row + 0.5 - cells.y * 0.5) < whiteRows * 0.5;
    float mask = single ? smoothstep(0.5, 0.46, length(at - 0.5)) * (0.55 + 0.9 * smoothstep(0.42, 0.0, length(at - 0.5))) : dots > 0.5 ? smoothstep(0.46, 0.36, length(f)) : smoothstep(0.47, 0.4, max(abs(f.x), abs(f.y)));
    vec3 light = inner ? vec3(1.0, 0.98, 0.94) * white : strips[int(x)];
    float straight = pow(max(dot(normalize(facing), normalize(cameraPosition - world)), 0.0), 0.7);
    colour = vec4(vec3(0.012) + mask * (vec3(0.02) + light * power * (0.25 + 0.75 * straight)), 1.0);
  }`

/** A cone around each beam, only to choose the pixels; the light in it is worked out per pixel. */
export const AIR_VERTEX = /* glsl */ `
  precision highp sampler2D; in float index; flat out int which; uniform float longest;
  ${BEAMS}
  void main() {
    which = int(index + 0.5); Beam b = beamAt(which);
    float far = min(b.reach, longest), h = mix(b.from, far, position.y), r = h * b.tangent * 1.09 + 0.01; vec3 side = cross(b.dir, b.up);
    gl_Position = projectionMatrix * viewMatrix * vec4(b.apex + b.dir * h + (side * position.x + b.up * position.z) * r, 1.0);
  }`
export const AIR_FRAGMENT = /* glsl */ `
  precision highp float; precision highp int; precision highp sampler2D;
  flat in int which; out vec4 colour;
  uniform sampler2D depth; uniform vec2 size; uniform mat4 back; uniform float haze; uniform float time; uniform int steps; uniform float longest;
  ${BEAMS}
  float drift(vec3 p) { return 0.72 + 0.28 * sin(p.x * 1.7 + time * 0.21 + sin(p.z * 1.3)) * sin(p.y * 2.3 - time * 0.17) + 0.16 * sin(p.z * 3.1 + p.x * 2.2 - time * 0.4); }
  void main() {
    vec2 uv = gl_FragCoord.xy / size; float d = texture(depth, uv).r;
    vec4 end = back * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0); end /= end.w;
    vec3 ray = end.xyz - cameraPosition; float far = length(ray); ray /= far;
    Beam b = beamAt(which); vec3 w = cameraPosition - b.apex;
    // Where the line of sight enters and leaves the cone.
    float rd = dot(ray, b.dir), wd = dot(w, b.dir), k = 1.0 / (1.0 + b.tangent * b.tangent), A = rd * rd - k, B = rd * wd - k * dot(ray, w), C = wd * wd - k * dot(w, w), disc = B * B - A * C;
    if (disc <= 0.0) discard;
    float s = sqrt(disc), t0 = (-B - s) / A, t1 = (-B + s) / A, near = min(t0, t1), away = max(t0, t1);
    float reach = min(b.reach, longest), in0 = 0.0, in1 = far;
    if (A < 0.0) { in0 = max(in0, near); in1 = min(in1, away); } else if (rd > 0.0) in0 = max(in0, away); else in1 = min(in1, near);
    if (abs(rd) > 1e-4) { float a = (b.from - wd) / rd, z = (reach - wd) / rd; in0 = max(in0, min(a, z)); in1 = min(in1, max(a, z)); } else if (wd < b.from || wd > reach) discard;
    if (in1 <= in0) discard;
    float part = (in1 - in0) / float(steps), jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), sum = 0.0;
    for (int i = 0; i < steps; i++) { vec3 p = w + ray * (in0 + (float(i) + jitter) * part); sum += inBeam(b, p, 1.0) * drift(p + b.apex) * smoothstep(reach, reach * 0.55, dot(p, b.dir)); }
    float forward = 0.75 + 0.9 * pow(max(dot(ray, -b.dir), 0.0), 6.0); // haze shines more when the light comes towards you
    colour = vec4(b.light * sum * part * haze * b.air * forward, 1.0);
  }`

/** Smoke that a machine blows out. */
export const PUFF_VERTEX = /* glsl */ `in vec4 puff; in vec4 tone; out vec4 shade; uniform float tall; void main() { vec4 p = viewMatrix * vec4(puff.xyz, 1.0); shade = tone; gl_Position = projectionMatrix * p; gl_PointSize = puff.w * tall * projectionMatrix[1][1] / max(0.2, -p.z); }`
export const PUFF_FRAGMENT = /* glsl */ `
  precision highp float; in vec4 shade; out vec4 colour; uniform sampler2D depth; uniform vec2 size;
  void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p); if (r > 1.0 || texture(depth, gl_FragCoord.xy / size).r < gl_FragCoord.z) discard; colour = vec4(shade.rgb * shade.a * pow(1.0 - r, 1.5), 1.0); }`

export const SCREEN_VERTEX = /* glsl */ `out vec2 at; void main() { at = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`
export const BLOOM_FRAGMENT = /* glsl */ `
  precision highp float; in vec2 at; out vec4 colour; uniform sampler2D from; uniform sampler2D air; uniform vec2 way; uniform float first;
  vec3 take(vec2 p) { vec3 c = texture(from, p).rgb; if (first > 0.5) { c += texture(air, p).rgb; c = min(c, vec3(12.0)); float m = max(c.r, max(c.g, c.b)); c *= smoothstep(0.55, 1.6, m); } return c; }
  void main() { vec3 c = take(at) * 0.227; c += (take(at + way * 1.385) + take(at - way * 1.385)) * 0.316; c += (take(at + way * 3.231) + take(at - way * 3.231)) * 0.0703; colour = vec4(c, 1.0); }`
export const FINAL_FRAGMENT = /* glsl */ `
  precision highp float; in vec2 at; out vec4 colour; uniform sampler2D scene; uniform sampler2D air; uniform sampler2D bloomA; uniform sampler2D bloomB; uniform vec2 dot1; uniform float exposure;
  vec3 film(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  void main() {
    vec3 haze = (texture(air, at + dot1 * vec2(0.5, 0.5)).rgb + texture(air, at + dot1 * vec2(-0.5, 0.5)).rgb + texture(air, at + dot1 * vec2(0.5, -0.5)).rgb + texture(air, at + dot1 * vec2(-0.5, -0.5)).rgb) * 0.25;
    vec3 c = (texture(scene, at).rgb + haze + texture(bloomA, at).rgb * 0.35 + texture(bloomB, at).rgb * 0.4) * exposure;
    float most = max(c.r, max(c.g, c.b)); c += max(0.0, most - 1.1) * 0.13; // what is too bright for a colour turns white, as in the eye
    c = film(c); c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    colour = vec4(c + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0, 1.0);
  }`
