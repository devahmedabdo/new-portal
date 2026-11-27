/**
 * The floating cards around the hero's sample tube — each one a moment of the
 * product, drawn on a canvas in the app's own font and icons (public/icons.svg),
 * so the 3D scene says what the page says: the result arrived, it was verified,
 * it compares with the patient's last results, it reached them on WhatsApp.
 */

export type CardKind = 'trend' | 'whatsapp' | 'device' | 'verified';

const W = 1100;
const H = 470;
const PAD = 46;
const FONT = '"Noto Kufi Arabic", system-ui, sans-serif';
const INK = '#0b1530';
const MUTED = '#6b7a99';

interface Icon {
  paths: string[];
  filled: boolean;
  box: number;
}
let icons: Promise<Map<string, Icon>> | null = null;

/** The sprite's drawings as canvas paths (they are 24-unit strokes, or fills for a few). */
function loadIcons(): Promise<Map<string, Icon>> {
  icons ??= fetch('/icons.svg')
    .then((r) => r.text())
    .then((text) => {
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
      const map = new Map<string, Icon>();
      for (const symbol of doc.querySelectorAll('symbol')) {
        const box = Number(symbol.getAttribute('viewBox')?.split(/\s+/)[2] ?? 24) || 24;
        const paths = [...symbol.querySelectorAll('path')].map((p) => p.getAttribute('d') ?? '').filter(Boolean);
        const filled = symbol.getAttribute('fill') !== 'none' && !symbol.getAttribute('stroke');
        map.set(symbol.id, { paths, filled, box });
      }
      return map;
    })
    .catch(() => new Map());
  return icons;
}

function drawIcon(ctx: CanvasRenderingContext2D, icon: Icon | undefined, x: number, y: number, size: number, color: string) {
  if (!icon) return;
  const k = size / icon.box;
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(k, k);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const d of icon.paths) {
    const path = new Path2D(d);
    if (icon.filled) ctx.fill(path);
    else ctx.stroke(path);
  }
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function pill(ctx: CanvasRenderingContext2D, text: string, xEnd: number, y: number, bg: string, fg: string, dot = false) {
  ctx.font = `700 34px ${FONT}`;
  ctx.direction = 'rtl';
  const w = ctx.measureText(text).width + (dot ? 74 : 48);
  roundRect(ctx, xEnd - w, y - 32, w, 64, 32);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'right';
  ctx.fillText(text, xEnd - (dot ? 50 : 24), y + 12);
  if (dot) {
    ctx.beginPath();
    ctx.arc(xEnd - 28, y, 9, 0, Math.PI * 2);
    ctx.fill();
  }
  return w;
}

function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  { size = 40, weight = 700, color = INK, align = 'right' as CanvasTextAlign, dir = 'rtl' as CanvasDirection } = {},
) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.direction = dir;
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}

/** A card's canvas, ready for a texture. */
export async function drawCard(kind: CardKind): Promise<HTMLCanvasElement> {
  const [map] = await Promise.all([loadIcons(), document.fonts?.ready]);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // The card: white glass, a blue glow under it.
  ctx.save();
  ctx.shadowColor = 'rgba(0, 122, 255, 0.55)';
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 12;
  roundRect(ctx, PAD, PAD, W - PAD * 2, H - PAD * 2, 46);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.97)';
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(0, 122, 255, 0.18)';
  ctx.lineWidth = 3;
  roundRect(ctx, PAD, PAD, W - PAD * 2, H - PAD * 2, 46);
  ctx.stroke();

  const right = W - PAD - 54;
  const left = PAD + 54;

  if (kind === 'trend') {
    text(ctx, 'HbA1c', right, 150, { size: 58, weight: 800, dir: 'ltr' });
    text(ctx, 'السكر التراكمي', right, 210, { size: 32, weight: 500, color: MUTED });
    text(ctx, '6.9', right - 64, 340, { size: 116, weight: 800, dir: 'ltr' });
    text(ctx, '%', right, 340, { size: 48, weight: 600, color: MUTED, dir: 'ltr' });
    pill(ctx, 'مرتفع', right - 250, 302, '#fde8e8', '#d92d20');
    // The last results, coming down: 8.4 → 7.8 → 7.2 → today 6.9.
    const values = [8.4, 7.8, 7.2, 6.9];
    const x0 = left + 10;
    const x1 = left + 420;
    const yOf = (v: number) => 150 + ((8.6 - v) / 1.9) * 200;
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.18)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(x0, 150 + i * 66);
      ctx.lineTo(x1, 150 + i * 66);
      ctx.stroke();
    }
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 8;
    ctx.beginPath();
    values.forEach((v, i) => {
      const x = x0 + (i / (values.length - 1)) * (x1 - x0);
      if (i) ctx.lineTo(x, yOf(v));
      else ctx.moveTo(x, yOf(v));
    });
    ctx.stroke();
    values.forEach((v, i) => {
      const x = x0 + (i / (values.length - 1)) * (x1 - x0);
      ctx.beginPath();
      ctx.arc(x, yOf(v), i === values.length - 1 ? 15 : 11, 0, Math.PI * 2);
      ctx.fillStyle = i === values.length - 1 ? '#e5484d' : '#10b981';
      ctx.fill();
    });
    text(ctx, 'آخر 3 نتائج', x1, 400, { size: 30, weight: 600, color: MUTED });
  }

  if (kind === 'whatsapp') {
    ctx.beginPath();
    ctx.arc(right - 70, H / 2, 74, 0, Math.PI * 2);
    ctx.fillStyle = '#25d366';
    ctx.fill();
    drawIcon(ctx, map.get('whatsapp'), right - 70, H / 2, 92, '#fff');
    text(ctx, 'أُرسلت النتيجة', right - 180, 205, { size: 56, weight: 800 });
    text(ctx, 'إلى المريض على واتساب', right - 180, 268, { size: 34, weight: 500, color: MUTED });
    text(ctx, '✓✓', right - 180, 350, { size: 44, weight: 800, color: '#34b7f1', dir: 'ltr' });
    text(ctx, 'وصلت', right - 260, 348, { size: 32, weight: 600, color: '#34b7f1' });
  }

  if (kind === 'device') {
    roundRect(ctx, right - 148, H / 2 - 74, 148, 148, 38);
    ctx.fillStyle = '#e6f2ff';
    ctx.fill();
    drawIcon(ctx, map.get('cpu'), right - 74, H / 2, 82, '#007aff');
    text(ctx, 'جهاز الهرمونات', right - 186, 200, { size: 54, weight: 800 });
    text(ctx, 'HL7 · TCP 9100', right - 186, 262, { size: 34, weight: 600, color: MUTED, dir: 'ltr' });
    pill(ctx, 'متصل', right - 186, 334, '#dcfce7', '#15803d', true);
  }

  if (kind === 'verified') {
    ctx.beginPath();
    ctx.arc(right - 70, H / 2, 74, 0, Math.PI * 2);
    ctx.fillStyle = '#007aff';
    ctx.fill();
    drawIcon(ctx, map.get('check-mark'), right - 70, H / 2, 84, '#fff');
    text(ctx, 'صورة دم كاملة', right - 180, 200, { size: 54, weight: 800 });
    text(ctx, 'CBC · وصلت من الجهاز', right - 180, 262, { size: 34, weight: 500, color: MUTED });
    pill(ctx, 'معتمدة', right - 180, 334, '#e6f2ff', '#006fe8');
  }

  return canvas;
}

/** The barcode label on the tube: what a laboratory prints at reception. */
export function drawLabel(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 1024, 512);
  ctx.fillStyle = '#0b1530';
  // A code-128-looking run of bars (decorative, not a real code).
  let x = 250;
  let seed = 7;
  const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  while (x < 780) {
    const w = 4 + Math.floor(rand() * 4) * 4;
    ctx.fillRect(x, 120, w, 210);
    x += w + 4 + Math.floor(rand() * 3) * 4;
  }
  ctx.font = `700 54px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.direction = 'ltr';
  ctx.fillText('V-61400605', 512, 400);
  ctx.font = `600 40px ${FONT}`;
  ctx.fillStyle = '#6b7a99';
  ctx.fillText('CBC · EDTA', 512, 460);
  ctx.fillStyle = '#7c3aed';
  ctx.fillRect(0, 0, 1024, 40);
  return canvas;
}
