import type {CropConfig, ScreenRatio} from '../types/wallpaper';

export function getRatioNumber(ratio: ScreenRatio): number {
  switch (ratio) {
    case '9:19.5':
      return 9 / 19.5;
    case '9:20':
      return 9 / 20;
    case '9:16':
    default:
      return 9 / 16;
  }
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen.'));
    img.src = src;
  });
}

export function imageToSmallBase64(img: HTMLImageElement, maxSide = 768): {base64: string; mimeType: string} {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas no disponible');
  }
  ctx.drawImage(img, 0, 0, w, h);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return {
    base64: dataUrl.split(',')[1] || '',
    mimeType: 'image/jpeg',
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function analyzeLocalSaliency(img: HTMLImageElement): {
  focusX: number;
  focusY: number;
  zoom: number;
  topColor: string;
  bottomColor: string;
  note: string;
} {
  const w = 96;
  const h = Math.max(32, Math.round((img.naturalHeight / img.naturalWidth) * w));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      focusX: 0.5,
      focusY: 0.45,
      zoom: 1,
      topColor: '#1e293b',
      bottomColor: '#0f172a',
      note: 'Encuadre centrado automático.',
    };
  }
  ctx.drawImage(img, 0, 0, w, h);
  const {data} = ctx.getImageData(0, 0, w, h);

  let topR = 0, topG = 0, topB = 0, topCount = 0;
  let botR = 0, botG = 0, botB = 0, botCount = 0;
  let weightSum = 0;
  let weightedX = 0;
  let weightedY = 0;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = (y * w + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      if (y < Math.max(3, Math.floor(h * 0.08))) {
        topR += r;
        topG += g;
        topB += b;
        topCount++;
      }
      if (y > h - Math.max(4, Math.floor(h * 0.08))) {
        botR += r;
        botG += g;
        botB += b;
        botCount++;
      }

      const idxR = (y * w + (x + 1)) * 4;
      const idxD = ((y + 1) * w + x) * 4;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const lumR = 0.299 * data[idxR] + 0.587 * data[idxR + 1] + 0.114 * data[idxR + 2];
      const lumD = 0.299 * data[idxD] + 0.587 * data[idxD + 1] + 0.114 * data[idxD + 2];
      const energy = Math.abs(lum - lumR) + Math.abs(lum - lumD);

      if (energy > 12) {
        weightedX += (x / w) * energy;
        weightedY += (y / h) * energy;
        weightSum += energy;
      }
    }
  }

  const focusX = weightSum > 0 ? Math.min(0.85, Math.max(0.15, weightedX / weightSum)) : 0.5;
  const focusY = weightSum > 0 ? Math.min(0.85, Math.max(0.15, weightedY / weightSum)) : 0.45;

  return {
    focusX,
    focusY,
    zoom: 1,
    topColor: topCount > 0 ? rgbToHex(topR / topCount, topG / topCount, topB / topCount) : '#1e293b',
    bottomColor: botCount > 0 ? rgbToHex(botR / botCount, botG / botCount, botB / botCount) : '#0f172a',
    note: 'Sujeto principal detectado automáticamente.',
  };
}

export async function enhanceWallpaperQuality(
  img: HTMLImageElement,
  options: {scale: 2 | 3; sharpness: number; clarity: number; denoise: number},
): Promise<{blob: Blob; dataUrl: string; width: number; height: number}> {
  const maxDim = 2880;
  const rawTargetW = Math.round(img.naturalWidth * options.scale);
  const rawTargetH = Math.round(img.naturalHeight * options.scale);
  const clampScale = Math.min(1, maxDim / Math.max(rawTargetW, rawTargetH));
  const targetW = Math.max(img.naturalWidth, Math.round(rawTargetW * clampScale));
  const targetH = Math.max(img.naturalHeight, Math.round(rawTargetH * clampScale));

  // Multi-pass progressive scaling for crisp edges
  let currCanvas = document.createElement('canvas');
  currCanvas.width = img.naturalWidth;
  currCanvas.height = img.naturalHeight;
  const initCtx = currCanvas.getContext('2d');
  if (!initCtx) throw new Error('Canvas no disponible');
  initCtx.drawImage(img, 0, 0);

  while (currCanvas.width < targetW || currCanvas.height < targetH) {
    const nextW = Math.min(targetW, Math.round(currCanvas.width * 1.5));
    const nextH = Math.min(targetH, Math.round(currCanvas.height * 1.5));
    const nextCanvas = document.createElement('canvas');
    nextCanvas.width = nextW;
    nextCanvas.height = nextH;
    const nextCtx = nextCanvas.getContext('2d');
    if (!nextCtx) break;
    nextCtx.imageSmoothingEnabled = true;
    nextCtx.imageSmoothingQuality = 'high';
    nextCtx.drawImage(currCanvas, 0, 0, nextW, nextH);
    currCanvas = nextCanvas;
    if (nextW === targetW && nextH === targetH) break;
  }

  const ctx = currCanvas.getContext('2d');
  if (!ctx) throw new Error('Canvas no disponible');

  const imgData = ctx.getImageData(0, 0, targetW, targetH);
  const src = new Uint8ClampedArray(imgData.data);
  const dst = imgData.data;

  // Create softly blurred copy for unsharp mask & local clarity
  const blurCanvas = document.createElement('canvas');
  blurCanvas.width = targetW;
  blurCanvas.height = targetH;
  const blurCtx = blurCanvas.getContext('2d');
  let blurred = src;
  if (blurCtx) {
    blurCtx.filter = 'blur(1.2px)';
    blurCtx.drawImage(currCanvas, 0, 0);
    blurred = blurCtx.getImageData(0, 0, targetW, targetH).data;
  }

  const sharpAmount = options.sharpness * 1.35;
  const clarityAmount = options.clarity * 0.22;
  const denoiseMix = options.denoise * 0.28;

  for (let i = 0; i < src.length; i += 4) {
    let r = src[i];
    let g = src[i + 1];
    let b = src[i + 2];

    const br = blurred[i];
    const bg = blurred[i + 1];
    const bb = blurred[i + 2];

    const diffR = r - br;
    const diffG = g - bg;
    const diffB = b - bb;

    // Gentle denoise on flat regions (small diff) + unsharp mask on real edges
    const edgeMag = Math.abs(diffR) + Math.abs(diffG) + Math.abs(diffB);
    if (edgeMag < 18 && denoiseMix > 0) {
      r = r * (1 - denoiseMix) + br * denoiseMix;
      g = g * (1 - denoiseMix) + bg * denoiseMix;
      b = b * (1 - denoiseMix) + bb * denoiseMix;
    } else if (edgeMag >= 10 && sharpAmount > 0) {
      r += diffR * sharpAmount;
      g += diffG * sharpAmount;
      b += diffB * sharpAmount;
    }

    // Subtle S-curve clarity & natural vibrance
    if (clarityAmount > 0) {
      const avg = (r + g + b) / 3;
      const lumNorm = avg / 255;
      const curve = (lumNorm - 0.5) * clarityAmount * 48;
      r += curve + (r - avg) * (clarityAmount * 0.35);
      g += curve + (g - avg) * (clarityAmount * 0.35);
      b += curve + (b - avg) * (clarityAmount * 0.35);
    }

    dst[i] = Math.max(0, Math.min(255, Math.round(r)));
    dst[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
    dst[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
  }

  ctx.putImageData(imgData, 0, 0);

  const blob = await new Promise<Blob>((resolve, reject) => {
    currCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('No se pudo exportar la imagen'))),
      'image/jpeg',
      0.95,
    );
  });

  return {
    blob,
    dataUrl: currCanvas.toDataURL('image/jpeg', 0.94),
    width: targetW,
    height: targetH,
  };
}

export async function extendWallpaperToRatio(
  img: HTMLImageElement,
  options: {
    ratio: ScreenRatio;
    mode: 'natural' | 'ambient' | 'gradient';
    topColor?: string;
    bottomColor?: string;
  },
): Promise<{blob: Blob; dataUrl: string; width: number; height: number}> {
  const ratioNum = getRatioNumber(options.ratio);
  const outW = 1080;
  const outH = Math.round(outW / ratioNum);

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas no disponible');

  const imgRatio = img.naturalWidth / img.naturalHeight;
  let drawW = outW;
  let drawH = Math.round(outW / imgRatio);
  if (drawH > outH) {
    drawH = outH;
    drawW = Math.round(outH * imgRatio);
  }
  const offsetX = Math.round((outW - drawW) / 2);
  const offsetY = Math.round((outH - drawH) / 2);

  if (options.mode === 'ambient') {
    ctx.save();
    ctx.filter = 'blur(48px) saturate(1.18) brightness(0.84)';
    const coverScale = Math.max(outW / img.naturalWidth, outH / img.naturalHeight) * 1.15;
    const bw = img.naturalWidth * coverScale;
    const bh = img.naturalHeight * coverScale;
    ctx.drawImage(img, (outW - bw) / 2, (outH - bh) / 2, bw, bh);
    ctx.restore();

    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(0, 0, outW, outH);
  } else if (options.mode === 'gradient') {
    const localColors = analyzeLocalSaliency(img);
    const topCol = options.topColor || localColors.topColor;
    const botCol = options.bottomColor || localColors.bottomColor;
    const grad = ctx.createLinearGradient(0, 0, 0, outH);
    grad.addColorStop(0, topCol);
    grad.addColorStop(0.5, topCol);
    grad.addColorStop(1, botCol);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, outW, outH);
  } else {
    // Natural edge-band synthesis (outpainting-style directional mirror + smooth atmospheric fade)
    const localColors = analyzeLocalSaliency(img);
    const topCol = options.topColor || localColors.topColor;
    const botCol = options.bottomColor || localColors.bottomColor;

    // 1. Base gradient
    const baseGrad = ctx.createLinearGradient(0, 0, 0, outH);
    baseGrad.addColorStop(0, topCol);
    baseGrad.addColorStop(0.5, topCol);
    baseGrad.addColorStop(1, botCol);
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, outW, outH);

    // 2. Extend top & bottom vertically by mirroring boundary strips with progressive softening
    if (offsetY > 0) {
      const stripSrcH = Math.max(24, Math.floor(img.naturalHeight * 0.24));
      // Top mirrored extension
      ctx.save();
      ctx.filter = 'blur(18px)';
      ctx.translate(0, offsetY);
      ctx.scale(1, -1);
      ctx.drawImage(img, 0, 0, img.naturalWidth, stripSrcH, offsetX - 40, 0, drawW + 80, offsetY + 60);
      ctx.restore();

      const topFade = ctx.createLinearGradient(0, 0, 0, offsetY);
      topFade.addColorStop(0, topCol);
      topFade.addColorStop(0.75, 'rgba(0,0,0,0)');
      ctx.fillStyle = topFade;
      ctx.fillRect(0, 0, outW, offsetY + 20);

      // Bottom mirrored extension
      ctx.save();
      ctx.filter = 'blur(18px)';
      ctx.translate(0, offsetY + drawH);
      ctx.scale(1, -1);
      ctx.drawImage(
        img,
        0,
        img.naturalHeight - stripSrcH,
        img.naturalWidth,
        stripSrcH,
        offsetX - 40,
        -(outH - (offsetY + drawH)) - 60,
        drawW + 80,
        outH - (offsetY + drawH) + 60,
      );
      ctx.restore();

      const botFade = ctx.createLinearGradient(0, offsetY + drawH - 20, 0, outH);
      botFade.addColorStop(0.25, 'rgba(0,0,0,0)');
      botFade.addColorStop(1, botCol);
      ctx.fillStyle = botFade;
      ctx.fillRect(0, offsetY + drawH - 20, outW, outH - offsetY - drawH + 20);
    }

    // 3. Extend left & right horizontally if narrow
    if (offsetX > 0) {
      const stripSrcW = Math.max(24, Math.floor(img.naturalWidth * 0.22));
      ctx.save();
      ctx.filter = 'blur(20px)';
      ctx.translate(offsetX, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(img, 0, 0, stripSrcW, img.naturalHeight, 0, offsetY - 20, offsetX + 40, drawH + 40);
      ctx.restore();

      ctx.save();
      ctx.filter = 'blur(20px)';
      ctx.translate(offsetX + drawW, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(
        img,
        img.naturalWidth - stripSrcW,
        0,
        stripSrcW,
        img.naturalHeight,
        -(outW - (offsetX + drawW)) - 40,
        offsetY - 20,
        outW - (offsetX + drawW) + 40,
        drawH + 40,
      );
      ctx.restore();
    }
  }

  // Draw crisp foreground photo with soft feathered border mask on extended edges
  const fgCanvas = document.createElement('canvas');
  fgCanvas.width = outW;
  fgCanvas.height = outH;
  const fgCtx = fgCanvas.getContext('2d');
  if (fgCtx) {
    fgCtx.imageSmoothingEnabled = true;
    fgCtx.imageSmoothingQuality = 'high';
    fgCtx.drawImage(img, offsetX, offsetY, drawW, drawH);

    // Feather top & bottom seam if extended vertically
    if (offsetY > 0 && options.mode !== 'ambient') {
      const feather = Math.min(72, Math.max(24, Math.round(drawH * 0.08)));
      fgCtx.globalCompositeOperation = 'destination-in';
      const maskY = fgCtx.createLinearGradient(0, offsetY, 0, offsetY + drawH);
      maskY.addColorStop(0, 'rgba(0,0,0,0)');
      maskY.addColorStop(feather / drawH, 'rgba(0,0,0,1)');
      maskY.addColorStop(1 - feather / drawH, 'rgba(0,0,0,1)');
      maskY.addColorStop(1, 'rgba(0,0,0,0)');
      fgCtx.fillStyle = maskY;
      fgCtx.fillRect(offsetX, offsetY, drawW, drawH);
    }

    ctx.drawImage(fgCanvas, 0, 0);
  } else {
    ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('No se pudo exportar la imagen extendida'))),
      'image/jpeg',
      0.94,
    );
  });

  return {
    blob,
    dataUrl: canvas.toDataURL('image/jpeg', 0.94),
    width: outW,
    height: outH,
  };
}

export async function renderCroppedWallpaper(
  img: HTMLImageElement,
  crop: CropConfig,
  outW = 1080,
): Promise<{blob: Blob; dataUrl: string; width: number; height: number}> {
  const ratioNum = getRatioNumber(crop.ratio);
  const outH = Math.round(outW / ratioNum);
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas no disponible');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const imgW = img.naturalWidth;
  const imgH = img.naturalHeight;
  const baseScale = Math.max(outW / imgW, outH / imgH);
  const scale = baseScale * crop.zoom;

  const drawW = imgW * scale;
  const drawH = imgH * scale;
  const maxPanX = Math.max(0, drawW - outW);
  const maxPanY = Math.max(0, drawH - outH);

  const dx = -maxPanX * crop.focusX;
  const dy = -maxPanY * crop.focusY;

  ctx.drawImage(img, dx, dy, drawW, drawH);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('No se pudo generar el recorte'))),
      'image/jpeg',
      0.94,
    );
  });

  return {
    blob,
    dataUrl: canvas.toDataURL('image/jpeg', 0.94),
    width: outW,
    height: outH,
  };
}
