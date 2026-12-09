import boxCss from './box.css';
import loadingCss from './loading.css';
import panelCss from './panel.css';
import motionCss from './motion.css';

const STYLE_ID = 'x-native-translator-style';
const FULL_CSS = [boxCss, loadingCss, panelCss, motionCss].join('\n');

export function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = FULL_CSS;
    (document.head || document.documentElement).appendChild(style);
}
