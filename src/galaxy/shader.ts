// Fragment shader of the galaxy home, from the vanilla prototype (js/galaxy-shader.js).
export default `
#version 300 es
precision highp float;
out vec4 outColor;
uniform vec2 uRes;            // canvas pixels
uniform float uPx;            // canvas pixels per design px
uniform vec3 uView;           // world transform: tx, ty, scale (design px)
uniform float uTime, uFlare, uToday, uRot;
const float uGlow = 0.12;
const float uBurn = 0.75;
const float uDot = 0.85;
const float uGrad = 1.25;
const float uInward = 1.12;   // how far the glow above the rim is slid toward the centre
uniform vec3 uLight;
uniform sampler2D tGrain, tDome, tFine, tNoise, tStars;

// ---------- Figma blend modes (sRGB, per channel) ----------
vec3 bLinearBurn(vec3 b, vec3 s){ return max(b + s - 1.0, 0.0); }
vec3 bExclusion(vec3 b, vec3 s){ return b + s - 2.0 * b * s; }
vec3 bColorDodge(vec3 b, vec3 s){ return mix(min(b / max(1.0 - s, 1e-4), 1.0), vec3(0.0), step(b, vec3(0.0))); }
vec3 bColorBurn(vec3 b, vec3 s){ return mix(1.0 - min((1.0 - b) / max(s, 1e-4), 1.0), vec3(1.0), step(1.0, b)); }
vec3 bHardLight(vec3 b, vec3 s){ return mix(2.0*b*s, 1.0 - 2.0*(1.0-b)*(1.0-s), step(0.5, s)); }
vec3 bScreen(vec3 b, vec3 s){ return 1.0 - (1.0 - b) * (1.0 - s); }

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hash3(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float erfc_(float x){ float t = 1.0/(1.0+0.5*abs(x)); float r = t*exp(-x*x-1.26551223+t*(1.00002368+t*(0.37409196+t*(0.09678418+t*(-0.18628806+t*(0.27886807+t*(-1.13520398+t*(1.48851587+t*(-0.82215223+t*0.17087277))))))))); return x>=0.0 ? r : 2.0-r; }
// Gaussian-blurred filled ellipse (Figma layer blur, sigma ~ radius/2)
float blurEllipse(vec2 p, vec2 c, vec2 semi, float blur){
  vec2 q = (p - c) / semi; float n = length(q);
  float d = (n - 1.0) * (semi.x + semi.y) * 0.5;
  return 0.5 * erfc_(d / (max(blur, 0.5) * 0.5 * 1.41421));
}
// Figma image paint in a node rect with an imageTransform (CROP / FILL)
vec4 imgPaint(sampler2D t, vec2 p, vec4 rect, vec3 r0, vec3 r1, float bias){
  vec2 u = (p - rect.xy) / rect.zw;
  vec2 uv = vec2(dot(r0, vec3(u, 1.0)), dot(r1, vec3(u, 1.0)));
  if (any(lessThan(u, vec2(0.0))) || any(greaterThan(u, vec2(1.0))) || any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec4(0.0);
  return texture(t, uv, bias);
}
// Ellipse 1164 rebuilt as a tilted circular orbit around the planet centre, with a touch of perspective:
// the near (lower) half is slightly larger and thicker than the far half. Figma's 592x284 sets the
// on-screen size; its dark stroke gradient still fades the ends.
vec3 ringPass(vec3 c, vec2 p, float aa, bool front){
  vec2 C = vec2(199.0, 729.0);
  float phi = -0.035;                                        // slight roll: right side a little higher
  vec2 q = mat2(cos(phi), -sin(phi), sin(phi), cos(phi)) * (p - C);
  float a = 296.0, b = 142.0, k = 0.07;
  float th = atan(q.y / b, q.x / a), s = 1.0;
  for (int i = 0; i < 3; i++) { s = 1.0 + k * sin(th); th = atan(q.y / (b * s), q.x / (a * s)); }
  s = 1.0 + k * sin(th);
  vec2 P = vec2(a * cos(th), b * sin(th)) * s;
  bool isFront = sin(th) > 0.0;
  if (isFront != front) return c;
  float near = clamp(sin(th), 0.0, 1.0);
  float w = mix(0.4, 0.65, near);
  float d = length(q - P);
  float cov = (1.0 - smoothstep(w * 0.5, w * 0.5 + aa * 1.5, d)) * min(1.0, w / (1.2 * aa) + 0.2);
  // a fine band of dust around the line, wider on the near side, so it reads as matter, not a stroke
  float band = mix(1.6, 3.2, near);
  float dust = step(hash(floor(p / 0.6) + 9.1), 0.38 * exp(-pow(d / band, 2.0)));
  cov = max(cov, dust * 0.55);
  if (cov <= 0.0) return c;
  vec2 u = (p - vec2(-80.0, 577.0)) / vec2(592.0, 284.0);
  float t = dot(vec3(1.37739, 0.64088, -0.53743), vec3(u, 1.0));
  vec4 gc = t < 0.4998 ? mix(vec4(0,0,0,1), vec4(vec3(0.0367), 0.3), clamp(t / 0.4998, 0.0, 1.0))
                       : mix(vec4(vec3(0.0367), 0.3), vec4(0,0,0,1), clamp((t - 0.4998) / 0.4211, 0.0, 1.0));
  vec3 sc = mix(vec3(0.9531), gc.rgb, gc.a * 0.77);
  return mix(c, sc, cov * (front ? 0.75 : 1.0));
}
float sdRoundRect(vec2 p, vec4 rect, float r){
  vec2 c = rect.xy + rect.zw * 0.5; vec2 h = rect.zw * 0.5; r = min(r, min(h.x, h.y));
  vec2 q = abs(p - c) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main(){
  vec2 s = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uPx;   // screen, design px
  vec2 p = (s - uView.xy) / uView.z;                               // home-frame coordinates
  float aa = 0.75 / (uPx * uView.z);                              // ~1 device px in design units
  vec3 c = vec3(13.0, 14.0, 15.0) / 255.0;                        // frame fill #0d0e0f

  // ===== Frame 391: dome of dots (group, LINEAR_DODGE 41%, clipped to a 499x437 capsule) =====
  {
    float clip = 1.0 - smoothstep(-aa, aa, sdRoundRect(p, vec4(-53.0, 612.0, 499.0, 437.0), 500.0));
    if (clip > 0.0) {
      // "Ellipse 1 copy 3": fine grain disk, 6%
      vec4 A = imgPaint(tFine, p, vec4(-241.0, 369.27, 833.0, 831.0), vec3(1,0,0), vec3(0,1,0), 0.0);
      // "Ellipse 2 11": stippled disk (contrast +1) with a COLOR_BURN gradient, HARD_LIGHT; drifts slowly around its centre
      vec2 bc = vec2(196.0, 803.27); float a = uRot * 0.35; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
      vec2 pb = bc + R * (p - bc);
      vec4 rectB = vec4(-54.0, 553.27, 500.0, 500.0);
      vec4 B = imgPaint(tDome, pb, rectB, vec3(1.06742, 0.0, -0.03924), vec3(0.0, 1.06742, -0.04212), 0.0);
      vec3 bimg = clamp((B.rgb - 0.5) * 1.6 + 0.5, 0.0, 1.0);
      vec2 ub = (p - rectB.xy) / rectB.zw;
      float tb = clamp(dot(vec3(0.69928, -2.48412, 0.37549), vec3(ub, 1.0)), 0.0, 1.0);
      vec3 gB = vec3(mix(0.246, 0.4, tb));
      vec3 bcol = bColorBurn(bimg, gB);                     // the gradient burns into the stippled image only
      float aA = A.a * 0.06;
      vec3 grp = mix(A.rgb, bHardLight(A.rgb, bcol), B.a);
      float ga = B.a + aA * (1.0 - B.a);
      c = mix(c, min(c + grp, 1.0), ga * 0.41 * clip);
    }
  }

  // ===== Ellipse 1164 as a real orbit: back half behind the planet =====
  c = ringPass(c, p, aa, false);

  // ===== Frame 393: the planet. Gradient fill + GRAIN (LINEAR_BURN 42%) + GRAIN (EXCLUSION 42% x 51%) =====
  {
    vec2 C = vec2(199.0, 729.0); float Rr = 157.0;
    vec2 d0 = (p - C) / Rr; float dist = length(d0);
    float edge = (dist - 1.0) * Rr;                               // px from the limb, + outside
    // lower part of the limb melts into the dark (soft, up to ~10px); upper part stays crisp
    float lower = smoothstep(0.05, 0.9, d0.y);
    float soft = mix(aa * 1.5, 10.0, lower);
    float clip = 1.0 - smoothstep(-soft, aa * 1.5, edge);
    if (clip > 0.0) {
      vec2 d = dist > 0.995 ? d0 * (0.995 / dist) : d0;           // particles take the limb's shading
      float r2 = dot(d, d);
      vec2 ps = C + d * Rr;
      vec2 u = (ps - vec2(42.0, 572.0)) / 314.0;
      float t = dot(vec3(0.21992, 0.50028, 0.17720), vec3(u, 1.0));
      float gfill = t < 0.4474 ? mix(0.769, 0.3377, clamp(t / 0.4474, 0.0, 1.0))
                               : mix(0.3377, 0.6738, clamp((t - 0.4474) / 0.2026, 0.0, 1.0));
      vec3 pc = vec3(gfill, gfill, gfill) * vec3(1.0, 0.9958, 0.9958);

      // sphere coordinates; the grain's dots ride on the rotating sphere, its shading stays put
      float z = sqrt(max(1.0 - r2, 0.0));
      vec3 n = vec3(d.x, -d.y, z);
      float lon = atan(n.x, n.z) + uRot, lat = asin(clamp(n.y, -1.0, 1.0));
      vec4 rectG = vec4(5.687, 535.687, 386.626, 386.626);
      vec3 r0 = vec3(0.63024, 0.0, 0.16424), r1 = vec3(0.0, 0.63024, 0.09611);
      // GRAIN keeps its dots in alpha: blur it to get the density/shade, then re-dither that density
      // in sphere space so the dots turn with the planet while the shading stays where Figma has it.
      vec4 Gsh = imgPaint(tGrain, ps, rectG, r0, r1, 3.5);
      // GRAIN's speckle lives in colour near the top and in alpha near the bottom: dither both.
      // even 3D grid on the sphere surface (no streaks near the poles), turning with uRot
      float cr = cos(uRot), sr = sin(uRot);
      vec3 q = vec3(n.x * cr + n.z * sr, n.y, -n.x * sr + n.z * cr);
      q = mat3(0.8165, -0.4082, -0.4082, 0.0, 0.7071, -0.7071, 0.5774, 0.5774, 0.5774) * q;   // tilt grid off-axis
      vec3 cell3 = floor(q * (Rr / uDot) + vec3(0.37, 0.11, 0.73));
      float h1 = hash3(cell3), h2 = hash3(cell3 + 17.31);
      float ga = step(h1, Gsh.a);
      vec3 G = vec3(step(h2, Gsh.r));

      // light drifting around the sphere (the reference gif's moving crescent)
      float lam = clamp(dot(n, uLight), -1.0, 1.0);
      pc *= 0.86 + 0.32 * smoothstep(-0.6, 1.0, lam);

      // matched against the Figma export: the burn lands at near full strength on opaque grain pixels
      pc = mix(pc, bLinearBurn(pc, G), ga * uBurn);
      pc = mix(pc, bExclusion(pc, G), ga * 0.51 * uBurn);
      // Figma's render falls to near-black below the middle of the sphere; matched by eye
      pc *= mix(1.0, 0.16, smoothstep(-0.25, 0.5, d.y));
      c = mix(c, pc, clip);
    }
  }

  // ===== orbit, front half: crosses in front of the planet =====
  c = ringPass(c, p, aa, true);

  // ===== Saving a word-12 flare: rim glows over the top of the planet =====
  if (uFlare > 0.001) {
    // soft #f8eaff haze + a pink-white light on the planet's upper limb, blurred, spreading ~50px above the
    // top and tapering in to hug the rim down the sides (the outline the user drew)
    vec2 C = vec2(199.0, 729.0); float Rr = 157.0;
    vec2 dv = p - C; float dist = length(dv);
    float d = dist - Rr;                                            // + outside the rim
    float sn = -dv.y / max(dist, 1.0);                              // 1 at the top, 0 at the horizon
    float up = smoothstep(0.15, 0.95, sn);
    // mountain-shaped light: above the rim its reach changes along the rim — ~64px at the centre (a soft
    // peak toward the button), ~14px at the shoulders. On the planet's top it keeps the previous soft lift.
    vec2 oq = (p - vec2(199.0, 578.0)) / vec2(95.0, 48.0);
    // the glow above the rim is slid inward (its shape is measured on x stretched by uInward), but it is only
    // drawn outside the real rim; the rim line, crest and pink band below stay on the planet's true edge
    vec2 pq = vec2(199.0 + (p.x - 199.0) * uInward, p.y);
    vec2 dq = pq - C; float lq = length(dq);
    float dQ = lq - Rr, snQ = -dq.y / max(lq, 1.0);
    float H = 10.0 + 54.0 * exp(-pow((pq.x - 199.0) / 50.0, 2.0));
    float mtn = exp(-pow(max(dQ, 0.0) / H, 1.5)) * smoothstep(0.5, 0.78, snQ);
    float oval = d > 0.0 ? mtn : exp(-dot(oq, oq) * 1.3);
    float nearBtn = mix(0.65, 1.0, smoothstep(505.0, 575.0, p.y));
    c = mix(c, bScreen(c, vec3(0.973, 0.918, 1.0)), oval * nearBtn * 0.38 * uFlare);
    float haze = exp(-max(d, 0.0) / 60.0) * smoothstep(-30.0, 2.0, d) * smoothstep(0.6, 0.97, sn);
    c = mix(c, bScreen(c, vec3(0.973, 0.918, 1.0)), haze * 0.24 * uFlare);
    float rim = exp(-pow((d + 1.0) / 7.0, 2.0)) * pow(up, 1.4);
    c = mix(c, bScreen(c, vec3(1.0, 0.95, 0.98)), min(1.0, rim * 0.75) * uFlare);
    float crest = exp(-pow((d - 6.0) / 22.0, 2.0)) * pow(up, 5.0);
    c = mix(c, bScreen(c, vec3(1.0, 0.97, 0.99)), crest * 0.45 * uFlare);
    float pinkRim = exp(-pow((d - 9.0) / 13.0, 2.0)) * pow(up, 2.0);
    c = mix(c, bScreen(c, vec3(0.88, 0.55, 0.85)), pinkRim * 0.3 * uFlare);
  }

  // ===== star photo, COLOR_DODGE (temperature +0.17); bright stars twinkle =====
  {
    vec4 S = imgPaint(tStars, p, vec4(-20.0, 236.0, 416.0, 614.0), vec3(1.0, 0.0, 0.0), vec3(0.0, 0.73798, 0.26142), 0.0);
    if (S.a > 0.0) {
      vec3 sc = S.rgb * vec3(1.03, 1.0, 0.96);
      float lum = max(sc.r, max(sc.g, sc.b));
      vec2 cell = floor(p / 3.0);
      float ph = hash(cell) * 6.2831, fr = 0.6 + hash(cell + 7.1) * 1.4;
      float tw = 0.5 + 0.5 * sin(uTime * fr + ph);
      sc *= 1.0 + smoothstep(0.18, 0.5, lum) * (tw * tw * 0.9 - 0.25);
      c = bColorDodge(c, clamp(sc, 0.0, 0.995));
    }
  }

  // ===== "07": tinted glows, then Noise COLOR_BURN over everything below =====
  {
    // (Figma's render keeps these tints barely visible; matched by eye against the export)
    c = mix(c, vec3(0.576, 0.424, 0.380), blurEllipse(p, vec2(-97.65, 610.0), vec2(196.35, 202.0), 152.0) * 0.67 * 0.61 * uGlow);
    c = mix(c, vec3(0.576, 0.361, 0.494), blurEllipse(p, vec2(336.35, 350.0), vec2(196.35, 202.0), 152.0) * 0.49 * 0.61 * uGlow);
    c = mix(c, vec3(0.682, 0.878, 1.0),   blurEllipse(p, vec2(60.0, 459.5), vec2(121.0, 124.5), 182.0) * 0.61 * uGlow);
    vec4 N = texture(tNoise, (p - vec2(-671.0, -68.2)) / 300.0);
    c = mix(c, bColorBurn(c, N.rgb), N.a);
  }

  // ===== Gradient: LINEAR_BURN, darkens the bottom =====
  {
    vec2 u = (p - vec2(-79.0, 629.0)) / vec2(525.0, 263.0);
    if (all(greaterThanEqual(u, vec2(0.0))) && all(lessThanEqual(u, vec2(1.0)))) {
      float t = clamp(1.12649 * u.y / 0.85, 0.0, 1.0);
      vec3 gc = mix(vec3(0.7816), vec3(0.0353, 0.0392, 0.0471), t);
      float ga = min(1.0, mix(0.09, 0.8, t) * uGrad);
      c = mix(c, bLinearBurn(c, gc), ga);
    }
  }

  // ===== 735 warm glows behind the TODAY card =====
  if (uToday > 0.001) {
    // Ellipses 1167/1168/1169 as placed in frame 735 (zoomed group), converted to home coordinates
    c = mix(c, vec3(0.796, 0.773, 0.875), blurEllipse(p, vec2(232.5, 489.3), vec2(40.6, 19.5), 14.0) * 0.41 * 0.5 * uToday);
    c = mix(c, vec3(1.0, 0.627, 0.482),   blurEllipse(p, vec2(152.7, 358.6), vec2(38.6, 36.9), 18.0) * 0.18 * 1.6 * uToday);
    c = mix(c, vec3(1.0, 0.647, 0.471),   blurEllipse(p, vec2(228.7, 423.2), vec2(60.3, 56.3), 24.0) * 0.16 * 0.41 * 3.0 * uToday);
  }

  outColor = vec4(c, 1.0);
}
`;
