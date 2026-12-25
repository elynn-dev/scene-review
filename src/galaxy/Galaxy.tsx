// The galaxy behind the home screens (planet, dome of dots, orbit, star photo, noise), drawn live by the
// shader from the earlier Galaxy Home prototype, now in React Three Fiber.
// Its zoom is not animated here: it follows the Figma frames' "zoomInOut" group (642 → 1123 wide), whose
// size the Smart animate transitions move, so the sky zooms on exactly the prototype's curve and timing.
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import FS from './shader';
import { stageScale } from '../proto/smart';

const DW = 393;
const W0 = 642, W1 = 1123;                      // Figma zoomInOut width, zoomed out / in
export const ZOOM_K = W1 / W0;
const ZOOM_TX = -370 + 130 * ZOOM_K, ZOOM_TY = -457.27 + 68.22 * ZOOM_K;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const TEXTURES = () => ['tex-grain.png', 'tex-dome.png', 'tex-dome-fine.png', 'tex-noise.png', 'tex-stars.jpg'].map(f => `${import.meta.env.BASE_URL}tex/${f}`);

/** Draws the galaxy right now, so its canvas can be copied (a WebGL canvas reads back empty between frames). */
let repaint: (() => void) | null = null;
export const repaintGalaxy = () => repaint?.();

export type GalaxyState = { flare: number; today: number };

function Sky({ zoom, state }: { zoom: () => number; state: React.MutableRefObject<GalaxyState> }) {
  const tex = useLoader(THREE.TextureLoader, TEXTURES());
  useMemo(() => tex.forEach((t, i) => {
    t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = i === 3 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.needsUpdate = true;
  }), [tex]);
  const mat = useMemo(() => new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: 'in vec3 position;\nvoid main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: FS.trim().replace(/^#version 300 es\s*/, ''),
    uniforms: {
      uRes: { value: new THREE.Vector2(1, 1) }, uPx: { value: 1 }, uView: { value: new THREE.Vector3(0, 0, 1) },
      uTime: { value: 0 }, uFlare: { value: 0 }, uToday: { value: 0 }, uRot: { value: 0 }, uLight: { value: new THREE.Vector3(0, 0.7, 0.7) },
      tGrain: { value: tex[0] }, tDome: { value: tex[1] }, tFine: { value: tex[2] }, tNoise: { value: tex[3] }, tStars: { value: tex[4] },
    },
    depthTest: false, depthWrite: false,
  }), [tex]);
  const gl = useThree(s => s.gl), scene = useThree(s => s.scene), camera = useThree(s => s.camera);
  useEffect(() => { repaint = () => gl.render(scene, camera); return () => { repaint = null; }; }, [gl, scene, camera]);
  const buf = useRef(new THREE.Vector2());
  const t0 = useRef(performance.now());
  useFrame(() => {
    const U = mat.uniforms;
    gl.getDrawingBufferSize(buf.current);
    U.uRes.value.copy(buf.current);
    U.uPx.value = buf.current.x / DW;
    const e = zoom();
    U.uView.value.set(lerp(0, ZOOM_TX, e), lerp(0, ZOOM_TY, e), lerp(1, ZOOM_K, e));
    const t = reduce ? 0 : (performance.now() - t0.current) / 1000;
    U.uTime.value = t; U.uRot.value = t * 0.05;
    const la = t * 0.13;
    const L = new THREE.Vector3(Math.sin(la) * 0.8, 0.55 + 0.2 * Math.cos(la * 0.7), 0.55).normalize();
    U.uLight.value.copy(L);
    U.uFlare.value = state.current.flare; U.uToday.value = state.current.today;
  });
  return (
    <mesh frustumCulled={false} material={mat}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}

/**
 * zoomEl: returns the frame's "zoomInOut" layer (its width gives the zoom), or null (zoomed out).
 * shown: false on the screens that aren't the galaxy home: it stays loaded, but isn't drawn.
 */
export function Galaxy({ zoomEl, state, shown = true }: { zoomEl: () => HTMLElement | null; shown?: boolean; state?: React.MutableRefObject<GalaxyState> }) {
  const own = useRef<GalaxyState>({ flare: 0, today: 0 });
  const zoom = () => {
    const el = zoomEl();
    const w = el ? parseFloat(el.style.width) || el.offsetWidth : W0;
    return (w - W0) / (W1 - W0);
  };
  return (
    <div className="galaxy" style={{ position: 'absolute', left: 0, top: 0, width: 393, height: 852, pointerEvents: 'none', visibility: shown ? undefined : 'hidden' }}>
      {/* offsetSize: the stage is CSS-scaled, the canvas is measured in design px; dpr makes up the scale */}
      <Canvas gl={{ antialias: false, alpha: false }} resize={{ offsetSize: true }} dpr={Math.min(2, (window.devicePixelRatio || 1) * Math.max(1, stageScale))} frameloop={shown ? 'always' : 'never'} style={{ width: '100%', height: '100%' }}>
        <Sky zoom={zoom} state={state || own} />
      </Canvas>
    </div>
  );
}
