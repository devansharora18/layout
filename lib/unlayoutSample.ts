/**
 * Draws the sample screenshot used by the "Try the sample" button. Kept as
 * canvas drawing rather than a committed binary so it stays in sync with the
 * design and costs no network request.
 */

const WIDTH = 1440;
const HEIGHT = 900;

const PAGE = "#f1efe8";
const CARD = "#ffffff";
const INK = "#1d2126";
const HERO = "#1d2126";
const BAR = "#8a8f98";
const FAINT = "#d9d6ce";
const SIGNAL = "#ff4d00";

function removeBackground(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = PAGE;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

function drawHeader(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = CARD;
  ctx.fillRect(32, 32, 1376, 72);

  ctx.fillStyle = INK;
  ctx.fillRect(56, 52, 32, 32);

  ctx.fillStyle = BAR;
  ctx.fillRect(104, 60, 104, 8);
  ctx.fillRect(104, 76, 68, 6);

  ctx.fillStyle = FAINT;
  for (let i = 0; i < 3; i += 1) {
    ctx.fillRect(560 + i * 112, 62, 72, 12);
  }

  ctx.fillStyle = SIGNAL;
  ctx.fillRect(1240, 52, 144, 32);
}

function drawSidebar(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = CARD;
  ctx.fillRect(32, 124, 256, 744);

  ctx.fillStyle = FAINT;
  ctx.fillRect(56, 152, 96, 10);

  for (let i = 0; i < 6; i += 1) {
    const y = 196 + i * 56;
    if (i === 2) {
      ctx.fillStyle = SIGNAL;
      ctx.fillRect(48, y - 8, 4, 32);
    }
    ctx.fillStyle = i === 2 ? INK : BAR;
    ctx.fillRect(72, y, 28, 16);
    ctx.fillStyle = i === 2 ? INK : FAINT;
    ctx.fillRect(112, y + 4, 108 - (i % 3) * 18, 8);
  }

  ctx.fillStyle = FAINT;
  ctx.fillRect(56, 808, 208, 1);
  ctx.fillRect(56, 832, 120, 8);
}

function drawHero(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = HERO;
  ctx.fillRect(312, 124, 1096, 248);

  ctx.fillStyle = "#4a5058";
  ctx.fillRect(352, 164, 92, 12);
  ctx.fillStyle = "#e8e6e0";
  ctx.fillRect(352, 196, 420, 28);
  ctx.fillStyle = "#9aa0a8";
  ctx.fillRect(352, 240, 360, 12);
  ctx.fillRect(352, 262, 296, 12);

  ctx.fillStyle = SIGNAL;
  ctx.fillRect(352, 304, 132, 32);
  ctx.fillStyle = "#4a5058";
  ctx.fillRect(496, 304, 132, 32);

  // Decorative "chart" bars on the right side of the hero.
  const heights = [64, 108, 84, 140, 112, 168, 132];
  for (let i = 0; i < heights.length; i += 1) {
    const h = heights[i];
    ctx.fillStyle = i === 5 ? SIGNAL : "#363b42";
    ctx.fillRect(920 + i * 44, 336 - h, 24, h);
  }
}

function drawCard(ctx: CanvasRenderingContext2D, x: number, variant: 0 | 1 | 2): void {
  ctx.fillStyle = CARD;
  ctx.fillRect(x, 396, 344, 472);

  ctx.fillStyle = FAINT;
  ctx.fillRect(x + 28, 424, 92, 10);

  ctx.fillStyle = INK;
  ctx.fillRect(x + 28, 448, 140, 28);

  if (variant === 0) {
    // Line chart.
    const points = [0, 24, -12, 36, 18, 52, 44];
    ctx.strokeStyle = SIGNAL;
    ctx.lineWidth = 4;
    ctx.beginPath();
    points.forEach((value, index) => {
      const px = x + 28 + index * 48;
      const py = 660 - value;
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    ctx.fillStyle = FAINT;
    for (let i = 0; i < 5; i += 1) {
      ctx.fillRect(x + 28, 700 + i * 24, 288 - i * 20, 1);
    }
  } else if (variant === 1) {
    // Bar chart.
    const bars = [96, 152, 120, 184, 144, 208];
    for (let i = 0; i < bars.length; i += 1) {
      ctx.fillStyle = i === 5 ? SIGNAL : INK;
      ctx.fillRect(x + 36 + i * 46, 720 - bars[i], 28, bars[i]);
    }
    ctx.fillStyle = FAINT;
    ctx.fillRect(x + 28, 720, 288, 1);
  } else {
    // List rows.
    for (let i = 0; i < 5; i += 1) {
      const y = 532 + i * 52;
      ctx.fillStyle = i === 1 ? SIGNAL : FAINT;
      ctx.fillRect(x + 28, y, 32, 32);
      ctx.fillStyle = i === 1 ? INK : BAR;
      ctx.fillRect(x + 76, y + 4, 176 - (i % 2) * 32, 10);
      ctx.fillStyle = FAINT;
      ctx.fillRect(x + 76, y + 20, 112, 8);
    }
  }
}

export async function createSampleScreenshot(): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser couldn't draw the sample image.");

  removeBackground(ctx);
  drawHeader(ctx);
  drawSidebar(ctx);
  drawHero(ctx);
  drawCard(ctx, 312, 0);
  drawCard(ctx, 688, 1);
  drawCard(ctx, 1064, 2);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("The sample image couldn't be encoded."));
    }, "image/png");
  });
}
