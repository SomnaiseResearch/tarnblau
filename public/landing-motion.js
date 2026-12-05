const scene = document.querySelector('[data-pixel-scene]');
const companion = scene?.querySelector('.hero-companion');

if (scene && companion) {
  const canFollow = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  const interactive = 'a, button, input, select, textarea, summary, [tabindex], [role="button"]';
  let frame = 0;
  let pointerX;
  let pointerY;

  function hide() {
    cancelAnimationFrame(frame);
    frame = 0;
    companion.hidden = true;
    scene.classList.remove('has-mouse');
  }

  function place() {
    frame = 0;
    const bounds = scene.getBoundingClientRect();
    const x = pointerX - bounds.left;
    const y = pointerY - bounds.top;
    if (companion.hidden) {
      companion.hidden = false;
      scene.classList.add('has-mouse');
    }
    const width = companion.offsetWidth;
    const height = companion.offsetHeight;
    const gap = 16;
    const left = x + gap + width <= bounds.width ? x + gap : Math.max(0, x - gap - width);
    const top = y + gap + height <= bounds.height ? y + gap : Math.max(0, y - gap - height);
    companion.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  scene.addEventListener('pointermove', (event) => {
    if (!canFollow.matches || event.pointerType !== 'mouse' || event.target.closest(interactive)) {
      hide();
      return;
    }
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (!frame) frame = requestAnimationFrame(place);
  }, { passive: true });

  scene.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse') hide();
  }, { passive: true });
  scene.addEventListener('pointerleave', hide);
  scene.addEventListener('pointercancel', hide);
  window.addEventListener('blur', hide);
  window.addEventListener('scroll', hide, { passive: true });
  canFollow.addEventListener('change', hide);
}
