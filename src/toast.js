import { h, icon } from './dom.js';
import { motionOn } from './theme.js';

/* ---------- Toast ---------- */
let toastHost = null;
let toastTimer = 0;

export function showToast(text, kind = 'ok') {
    if (!document.body) return;
    if (!toastHost || !toastHost.isConnected) {
        toastHost = h('div', { class: 'xt-toast-host', role: 'status', 'aria-live': 'polite' });
        document.body.appendChild(toastHost);
    }
    clearTimeout(toastTimer);
    toastHost.replaceChildren();
    const ico = kind === 'warn' ? 'alert' : (kind === 'off' ? 'pause' : 'zap');
    const toast = h('div', { class: 'xt-toast', 'data-kind': kind }, icon(ico, 16), text);
    toastHost.appendChild(toast);
    toastTimer = setTimeout(() => {
        toast.classList.add('xt-out');
        setTimeout(() => toast.remove(), motionOn() ? 280 : 0);
    }, kind === 'warn' ? 3200 : 2200);
}
