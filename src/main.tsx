import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './fonts.css';
import './app.css';
import { App } from './App';
import { preloadAll } from './preload';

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
