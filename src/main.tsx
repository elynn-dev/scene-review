import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './fonts.css';
import './app.css';
import { App } from './App';
import { preloadAll } from './preload';

// turns a white-on-black picture into white on clear (the branching icons, see figma/Node.tsx)
document.body.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="black-to-clear" color-interpolation-filters="sRGB"><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  .2126 .7152 .0722 0 0"/></filter></svg>');

const root = document.getElementById('root')!;
// a quiet loading line while fonts, icons and textures arrive (instant once they're cached)
const loading = document.createElement('div');
loading.className = 'boot';
loading.textContent = 'Loading prototype…';
document.body.append(loading);
preloadAll().then(() => {
  loading.remove();
  createRoot(root).render(<StrictMode><App /></StrictMode>);
});
