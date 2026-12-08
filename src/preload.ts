// Loads every font, icon, image and galaxy texture before the prototype starts. Without this the
// browser fetches each one only when its screen first draws, so on a first visit (nothing cached)
// the intro animations run while the galaxy is still black and icons and text pop in late.
import * as THREE from 'three';
import { useLoader } from '@react-three/fiber';
import design from './data/design.json';
import images from './data/images.json';
import { TEXTURES } from './galaxy/Galaxy';

const asset = (p: string) => `${import.meta.env.BASE_URL}${p}`;

function svgKeys(o: unknown, out = new Set<string>()) {
  if (Array.isArray(o)) o.forEach(v => svgKeys(v, out));
  else if (o && typeof o === 'object')
    for (const [k, v] of Object.entries(o)) k === 'svg' && typeof v === 'string' ? out.add(v) : svgKeys(v, out);
  return out;
}

const image = (src: string) => new Promise<void>(done => {
  const i = new Image(); i.onload = i.onerror = () => done(); i.src = src;
  i.decode?.().then(() => done(), () => done());
});

export function preloadAll(): Promise<void> {
  const fonts = [...document.fonts].map(f => f.load().catch(() => {}));
  const pics = [...[...svgKeys(design)].map(k => asset(`svg/${k}.svg`)), ...Object.values(images).map(asset)].map(image);
  // three.js keeps each loaded image in THREE.Cache, so the galaxy's TextureLoader reuses these
  // instead of downloading again; R3F's own cache is then filled so useLoader doesn't suspend
  THREE.Cache.enabled = true;
  const tex = Promise.all(TEXTURES().map(u => new THREE.ImageLoader().loadAsync(u).catch(() => {})))
    .then(() => useLoader.preload(THREE.TextureLoader, TEXTURES()));
  const all = Promise.all([...fonts, ...pics, tex]).then(() => {});
  // never keep people waiting forever on a slow or failed file
  return Promise.race([all, new Promise<void>(r => setTimeout(r, 20000))]);
}
