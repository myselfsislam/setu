import './styles/global.css';
import './styles/app.css';
import './styles/phone.css';
import './styles/wide.css';
import App from './App.svelte';
import { mount } from 'svelte';
import { installPreloadGuard } from '$lib/lazy';

// SEC-D9 frame guard: a meta CSP cannot set frame-ancestors, so refuse to mount when framed (clickjacking on
// Restore / Confirm import). Text only, no markup. The try covers engines that throw on cross-origin `top`.
const target = document.getElementById('app')!;
const framed = (() => { try { return window.top !== window.self; } catch { return true; } })();
if (framed) target.textContent = 'Setu must be opened in its own tab. Open it directly at ' + location.origin + location.pathname;
installPreloadGuard();
const app = framed ? null : mount(App, { target });

// Opens without a connection after the first visit (sw.js)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => {}));
}

export default app;
