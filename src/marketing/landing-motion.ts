const finePointer = matchMedia('(any-hover: hover) and (any-pointer: fine)');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const root = document.documentElement;
const textControls = 'textarea, select, [contenteditable]:not([contenteditable="false"]), input:not([type="button"], [type="submit"], [type="checkbox"], [type="radio"])';
const bursts = new Set<HTMLSpanElement>();

function showFlower(event: PointerEvent) {
  const mouse = finePointer.matches && event.pointerType === 'mouse';
  root.classList.toggle('has-flower-cursor', mouse);
  return mouse;
}

function removeBurst(burst: HTMLSpanElement) {
  bursts.delete(burst);
  burst.remove();
}

document.addEventListener('pointerover', showFlower, { passive: true });
document.addEventListener('pointerdown', (event) => {
  if (!showFlower(event) || reduceMotion.matches || event.button !== 0 || !event.isPrimary ||
    !(event.target instanceof Element) || event.target.closest(textControls)) return;
  if (bursts.size >= 6) {
    const oldest = bursts.values().next();
    if (!oldest.done) removeBurst(oldest.value);
  }
  const burst = document.createElement('span');
  burst.className = 'flower-burst';
  burst.setAttribute('aria-hidden', 'true');
  burst.style.left = `${Math.round(event.clientX)}px`;
  burst.style.top = `${Math.round(event.clientY)}px`;
  burst.addEventListener('animationend', () => removeBurst(burst), { once: true });
  bursts.add(burst);
  document.body.append(burst);
}, { passive: true });

finePointer.addEventListener('change', () => root.classList.remove('has-flower-cursor'));
reduceMotion.addEventListener('change', () => {
  for (const burst of bursts) removeBurst(burst);
});

const scene = document.querySelector<HTMLElement>('[data-pixel-scene]');
if (scene) {
  scene.addEventListener('pointerenter', (event) => {
    if (showFlower(event) && !reduceMotion.matches) scene.classList.add('has-mouse');
  }, { passive: true });
  scene.addEventListener('pointerleave', () => scene.classList.remove('has-mouse'), { passive: true });
}
