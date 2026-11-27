import './styles.css';
import { SITE } from './config';

const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel);
const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = matchMedia('(pointer: fine)').matches;

// ── The bar turns solid once the hero is behind it ────────────────────────────
const nav = $('[data-nav]');
const onScroll = () => nav?.classList.toggle('solid', scrollY > 24);
addEventListener('scroll', onScroll, { passive: true });
onScroll();

// ── Reveal on scroll ──────────────────────────────────────────────────────────
const reveal = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('in');
      reveal.unobserve(entry.target);
    }
  },
  { rootMargin: '0px 0px -10% 0px', threshold: 0.12 },
);
$$('.reveal').forEach((el) => reveal.observe(el));

// ── The journey: the step in the middle of the screen lights, its screen shows ─
const steps = $$<HTMLElement>('[data-step]');
const stepImgs = $$<HTMLImageElement>('[data-step-img]');
const showStep = (n: string) => {
  steps.forEach((s) => s.classList.toggle('on', s.dataset['step'] === n));
  stepImgs.forEach((img) => img.classList.toggle('on', img.dataset['stepImg'] === n));
};
const stepWatch = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) if (entry.isIntersecting) showStep((entry.target as HTMLElement).dataset['step']!);
  },
  { rootMargin: '-45% 0px -45% 0px' },
);
steps.forEach((s) => stepWatch.observe(s));
showStep('1');

// ── The dashboard, light or dark ──────────────────────────────────────────────
$$<HTMLButtonElement>('[data-theme-pick]').forEach((button) =>
  button.addEventListener('click', () => {
    const pick = button.dataset['themePick'];
    $$('[data-theme-pick]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    $$<HTMLImageElement>('[data-theme-img]').forEach((img) => img.classList.toggle('on', img.dataset['themeImg'] === pick));
  }),
);

// ── Tilt and a light that follows the pointer (a mouse only) ──────────────────
if (finePointer && !reduceMotion) {
  for (const el of $$<HTMLElement>('.tilt')) {
    const strength = el.classList.contains('frame') ? 5 : 7;
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      el.style.setProperty('--ry', `${(x - 0.5) * strength}deg`);
      el.style.setProperty('--rx', `${(0.5 - y) * strength}deg`);
      el.style.setProperty('--mx', `${x * 100}%`);
      el.style.setProperty('--my', `${y * 100}%`);
    });
    el.addEventListener('pointerleave', () => {
      el.style.setProperty('--rx', '0deg');
      el.style.setProperty('--ry', '0deg');
    });
  }
}

// ── WhatsApp, when we have a number ───────────────────────────────────────────
const waLink = (text: string) => `https://wa.me/${SITE.whatsapp}?text=${encodeURIComponent(text)}`;
if (SITE.whatsapp) {
  for (const a of $$<HTMLAnchorElement>('[data-whatsapp]')) {
    a.href = waLink('أهلًا، أريد أن أعرف أكثر عن سبيس لاب لمعملي.');
    a.hidden = false;
  }
}

// ── The demo request ──────────────────────────────────────────────────────────
const form = $<HTMLFormElement>('[data-demo-form]');
const status = $('[data-form-status]');
form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!form || !status) return;
  const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
  status.className = 'form-status';

  let firstBad: HTMLInputElement | null = null;
  for (const input of $$<HTMLInputElement>('input[required]', form)) {
    const bad = !input.value.trim() || (input.name === 'phone' && input.value.replace(/\D/g, '').length < 8);
    input.setAttribute('aria-invalid', String(bad));
    if (bad && !firstBad) firstBad = input;
  }
  if (firstBad) {
    status.textContent = 'أكمل الاسم واسم المعمل ورقمًا صحيحًا للتواصل.';
    status.classList.add('err');
    firstBad.focus();
    return;
  }
  if (data['website']) return; // the field no person sees

  const button = $<HTMLButtonElement>('button[type=submit]', form)!;
  button.disabled = true;
  status.textContent = 'جارٍ الإرسال…';
  try {
    const response = await fetch(SITE.leadsEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: data['name']?.trim(),
        lab: data['lab']?.trim(),
        phone: data['phone']?.trim(),
        city: data['city']?.trim() || undefined,
        edition: data['edition'],
        note: data['note']?.trim() || undefined,
        source: location.href,
      }),
    });
    if (!response.ok) throw new Error(String(response.status));
    form.reset();
    status.textContent = 'وصلنا طلبك، وسنتواصل معك قريبًا. شكرًا لك!';
    status.classList.add('ok');
  } catch {
    status.textContent = SITE.whatsapp
      ? 'تعذّر الإرسال الآن. راسلنا على واتساب وسنرد عليك فورًا.'
      : 'تعذّر الإرسال الآن. حاول مرة أخرى بعد قليل.';
    status.classList.add('err');
    if (SITE.whatsapp) {
      window.open(waLink(`أهلًا، أنا ${data['name']} من ${data['lab']}. أريد ديمو لسبيس لاب. رقمي: ${data['phone']}`), '_blank', 'noopener');
    }
  } finally {
    button.disabled = false;
  }
});

$$('[data-year]').forEach((el) => (el.textContent = String(new Date().getFullYear())));

// ── The hero's 3D scene: after the page is up, and only where WebGL is ────────
const host = $<HTMLElement>('[data-hero-scene]');
const canWebGL = (() => {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
})();
if (!canWebGL) document.documentElement.classList.add('no-webgl');
if (host && canWebGL) {
  const start = () =>
    import('./hero/scene')
      .then(({ mountHero }) => mountHero(host, { reduceMotion }))
      .catch((error) => {
        console.warn('hero scene unavailable', error);
        document.documentElement.classList.add('no-webgl');
      });
  if ('requestIdleCallback' in window) requestIdleCallback(start, { timeout: 1500 });
  else setTimeout(start, 300);
}
