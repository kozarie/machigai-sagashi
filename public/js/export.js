// Client-side PNG and PDF sheets. The photo pixels never leave the device.

const JP = '"Hiragino Maru Gothic ProN", "Hiragino Sans", "Yu Gothic", "Noto Sans CJK JP", "Noto Sans JP", "WenQuanYi Micro Hei", "Droid Sans Fallback", sans-serif';

export function photoPageLayout(photoW, photoH) {
  return photoH >= photoW ? "stack" : "side";
}

function drawCover(ctx, canvas, x, y, maxW, maxH) {
  const scale = Math.min(maxW / canvas.width, maxH / canvas.height);
  const w = canvas.width * scale;
  const h = canvas.height * scale;
  ctx.drawImage(canvas, x + (maxW - w) / 2, y + (maxH - h) / 2, w, h);
  return { x: x + (maxW - w) / 2, y: y + (maxH - h) / 2, w, h, scale };
}

function strokeCircle(ctx, cx, cy, r) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(6, r * 0.18);
  ctx.strokeStyle = "#0F3D2E";
  ctx.stroke();
  ctx.lineWidth = Math.max(3, r * 0.1);
  ctx.strokeStyle = "#F4C430";
  ctx.stroke();
}

function paintCircles(ctx, placed, diffs) {
  for (const diff of diffs) {
    const cx = placed.x + diff.x * placed.scale;
    const cy = placed.y + diff.y * placed.scale;
    const r = Math.max(12, diff.mark.r * placed.scale);
    strokeCircle(ctx, cx, cy, r);
  }
}

export function renderSheet(original, altered, diffs, options = {}) {
  const answers = !!options.answers;
  const gap = 28;
  const header = 120;
  const width = Math.max(original.width, 720);
  const scale = width / original.width;
  const photoH = original.height * scale;
  const height = header + photoH + gap + photoH + 36;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#FFF6E9";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#0F3D2E";
  ctx.font = `700 54px ${JP}`;
  ctx.textAlign = "center";
  ctx.fillText("間違い探し", width / 2, 58);
  ctx.font = `700 32px ${JP}`;
  ctx.fillText(`間違いは${diffs.length}つ`, width / 2, 100);
  const a = drawCover(ctx, original, 0, header, width, photoH);
  const b = drawCover(ctx, altered, 0, header + photoH + gap, width, photoH);
  if (answers) {
    paintCircles(ctx, a, diffs);
    paintCircles(ctx, b, diffs);
  }
  return canvas;
}

function pageLayout(photoW, photoH) {
  return photoPageLayout(photoW, photoH);
}

export function renderPrintPage(original, altered, diffs, options = {}) {
  const answers = !!options.answers;
  const pageW = 1240;
  const pageH = 1754;
  const canvas = document.createElement("canvas");
  canvas.width = pageW;
  canvas.height = pageH;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#FFF6E9";
  ctx.fillRect(0, 0, pageW, pageH);
  ctx.fillStyle = "#0F3D2E";
  ctx.textAlign = "center";
  ctx.font = `700 64px ${JP}`;
  ctx.fillText("間違い探し", pageW / 2, 86);
  ctx.font = `700 36px ${JP}`;
  ctx.fillText(`間違いは${diffs.length}つ`, pageW / 2, 136);
  ctx.font = `700 28px ${JP}`;
  ctx.fillText(answers ? "こたえ" : "もんだい", pageW / 2, 176);
  const layout = pageLayout(original.width, original.height);
  const top = 210;
  const margin = 48;
  if (layout === "stack") {
    const band = (pageH - top - margin - 24) / 2;
    const a = drawCover(ctx, original, margin, top, pageW - margin * 2, band);
    const b = drawCover(ctx, altered, margin, top + band + 24, pageW - margin * 2, band);
    if (answers) {
      paintCircles(ctx, a, diffs);
      paintCircles(ctx, b, diffs);
    }
  } else {
    const bandW = (pageW - margin * 2 - 24) / 2;
    const bandH = pageH - top - margin;
    const a = drawCover(ctx, original, margin, top, bandW, bandH);
    const b = drawCover(ctx, altered, margin + bandW + 24, top, bandW, bandH);
    if (answers) {
      paintCircles(ctx, a, diffs);
      paintCircles(ctx, b, diffs);
    }
  }
  return canvas;
}

function jpegBytes(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) {
        reject(new Error("jpeg"));
        return;
      }
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, "image/jpeg", 0.86);
  });
}

function ascii(text) {
  return new TextEncoder().encode(text);
}

export async function buildPdf(problemPage, answerPage) {
  const images = [await jpegBytes(problemPage), await jpegBytes(answerPage)];
  const parts = [];
  const offsets = [0];
  const push = (bytes) => {
    parts.push(bytes);
    offsets.push(offsets[offsets.length - 1] + bytes.length);
  };
  const add = (text) => push(ascii(text));
  add("%PDF-1.4\n");
  const objects = [];
  const pageW = 595.28;
  const pageH = 841.89;
  // objects: 1 catalog, 2 pages, 3 page1, 4 page2, 5 img1, 6 img2, 7 content1, 8 content2
  const content = `q\n${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm\n/Im Do\nQ\n`;
  const contentBytes = ascii(content);
  function obj(body) {
    objects.push(body);
  }
  obj("<< /Type /Catalog /Pages 2 0 R >>");
  obj("<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>");
  obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im 5 0 R >> >> /Contents 7 0 R >>`);
  obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im 6 0 R >> >> /Contents 8 0 R >>`);
  const imageHeader = (bytes, canvas) =>
    `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`;
  const startXref = { value: 0 };
  // We'll write objects in order after the header, tracking offsets.
  const headerLen = offsets[offsets.length - 1];
  const xref = [0];
  let cursor = headerLen;
  const chunks = [parts[0]];
  function writeObj(n, head, extra) {
    xref[n] = cursor;
    const prefix = ascii(`${n} 0 obj\n${head}`);
    chunks.push(prefix);
    cursor += prefix.length;
    if (extra) {
      chunks.push(extra);
      cursor += extra.length;
      const suffix = ascii("\nendstream\nendobj\n");
      chunks.push(suffix);
      cursor += suffix.length;
    } else {
      const suffix = ascii("\nendobj\n");
      chunks.push(suffix);
      cursor += suffix.length;
    }
  }
  writeObj(1, objects[0]);
  writeObj(2, objects[1]);
  writeObj(3, objects[2]);
  writeObj(4, objects[3]);
  writeObj(5, imageHeader(images[0], problemPage), images[0]);
  writeObj(6, imageHeader(images[1], answerPage), images[1]);
  writeObj(7, `<< /Length ${contentBytes.length} >>\nstream\n`, contentBytes);
  writeObj(8, `<< /Length ${contentBytes.length} >>\nstream\n`, contentBytes);
  startXref.value = cursor;
  let xrefTable = `xref\n0 9\n0000000000 65535 f \n`;
  for (let n = 1; n <= 8; n += 1) {
    xrefTable += `${String(xref[n]).padStart(10, "0")} 00000 n \n`;
  }
  xrefTable += `trailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n${startXref.value}\n%%EOF`;
  chunks.push(ascii(xrefTable));
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return new Blob([out], { type: "application/pdf" });
}

export function canvasToPng(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error("png"));
      else resolve(blob);
    }, "image/png");
  });
}

export async function shareOrPreview(blob, filename, preview) {
  const type = blob.type || "application/octet-stream";
  const file = new File([blob], filename, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "間違い探し" });
      return "shared";
    } catch (error) {
      if (error && error.name === "AbortError") return "cancel";
    }
  }
  preview(blob, filename);
  return "preview";
}
