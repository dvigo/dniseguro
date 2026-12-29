(() => {
  'use strict';

  const MAX_EXPORT_DIM = 2200;
  const MAX_PREVIEW_DIM = 1400;
  const DNI_ASPECT_RATIO = 85.6 / 53.98; // Standard ISO/IEC 7810 ID-1 card

  const state = {
    activeSide: 'front',
    sides: {
      front: createEmptySide(),
      back: createEmptySide(),
    },
    tool: 'draw', // 'draw' | 'delete'
    maskStyle: 'solid', // 'solid' | 'pixelate' | 'blur'
    comparingOriginal: false,
    cropMode: {
      active: false,
      ratio: 'dni', // 'dni' | 'free'
      draft: null, // { x, y, w, h } normalized 0..1 on full rotated image
      dragging: null, // null | { handle, startPxX, startPxY, startBoxPx }
    },
    watermark: {
      enabled: true,
      prefix: 'COPIA SOLO PARA:',
      purpose: 'VERIFICACIÓN DE IDENTIDAD',
      includeDate: true,
      layout: 'tile', // 'tile' | 'single' | 'cross'
      opacity: 0.34,
      fontSize: 26,
      angle: -28,
      density: 2, // 1, 2, 3
      color: '#111827',
    },
    visual: {
      grayscale: true,
      footerStrip: true,
      contrast: 105,
    },
    interaction: {
      drawing: false,
      startX: 0,
      startY: 0,
      currentX: 0,
      currentY: 0,
      hoverMaskIndex: -1,
    },
    lastDocHeight: 0,
    lastDocWidth: 0,
  };

  function createEmptySide() {
    return {
      source: null, // HTMLImageElement | HTMLCanvasElement
      rotation: 0, // 0, 90, 180, 270
      crop: null, // null | { x, y, w, h } normalized 0..1 relative to rotated full image
      masks: [], // Array<{ x, y, w, h, style }> normalized 0..1 relative to cropped doc
      cachedBase: null,
      cacheKey: '',
    };
  }

  // DOM References
  const dom = {
    dropzone: document.getElementById('dropzone'),
    emptyState: document.getElementById('empty-state'),
    emptyTitle: document.getElementById('empty-title'),
    canvasWrapper: document.getElementById('canvas-wrapper'),
    canvas: document.getElementById('editor-canvas'),
    canvasHint: document.getElementById('canvas-hint'),
    stageActions: document.getElementById('stage-actions'),
    redactionBar: document.getElementById('redaction-bar'),
    cropBar: document.getElementById('crop-bar'),
    fileInput: document.getElementById('file-input'),
    cameraInput: document.getElementById('camera-input'),

    btnSelectFile: document.getElementById('btn-select-file'),
    btnCamera: document.getElementById('btn-camera'),
    btnDemo: document.getElementById('btn-demo'),
    btnReplaceImage: document.getElementById('btn-replace-image'),
    btnRotateLeft: document.getElementById('btn-rotate-left'),
    btnRotateRight: document.getElementById('btn-rotate-right'),
    btnCrop: document.getElementById('btn-crop'),
    btnCropReset: document.getElementById('btn-crop-reset'),
    btnCropCancel: document.getElementById('btn-crop-cancel'),
    btnCropApply: document.getElementById('btn-crop-apply'),
    btnCompare: document.getElementById('btn-compare'),
    btnUndoMask: document.getElementById('btn-undo-mask'),
    btnClearMasks: document.getElementById('btn-clear-masks'),
    btnWipe: document.getElementById('btn-wipe'),
    btnGuide: document.getElementById('btn-guide'),
    btnCloseGuide: document.getElementById('btn-close-guide'),
    btnOkGuide: document.getElementById('btn-ok-guide'),
    guideModal: document.getElementById('guide-modal'),

    badgeFront: document.getElementById('badge-front'),
    badgeBack: document.getElementById('badge-back'),
    maskCounter: document.getElementById('mask-counter'),

    wmEnabled: document.getElementById('opt-watermark-enabled'),
    wmControls: document.getElementById('watermark-controls'),
    wmPurpose: document.getElementById('watermark-purpose'),
    wmPrefix: document.getElementById('watermark-prefix'),
    wmIncludeDate: document.getElementById('opt-include-date'),
    wmPreviewText: document.getElementById('watermark-preview-text'),
    wmOpacity: document.getElementById('opt-opacity'),
    wmFontSize: document.getElementById('opt-fontsize'),
    wmAngle: document.getElementById('opt-angle'),
    wmDensity: document.getElementById('opt-density'),
    densityField: document.getElementById('density-field'),

    valOpacity: document.getElementById('val-opacity'),
    valFontSize: document.getElementById('val-fontsize'),
    valAngle: document.getElementById('val-angle'),
    valDensity: document.getElementById('val-density'),
    valContrast: document.getElementById('val-contrast'),

    optGrayscale: document.getElementById('opt-grayscale'),
    optFooterStrip: document.getElementById('opt-footer-strip'),
    optContrast: document.getElementById('opt-contrast'),

    exportStatus: document.getElementById('export-status'),
    btnExportPdf: document.getElementById('btn-export-pdf'),
    btnExportJpg: document.getElementById('btn-export-jpg'),
    btnExportPng: document.getElementById('btn-export-png'),
    combineOption: document.getElementById('combine-option'),
    optCombineBoth: document.getElementById('opt-combine-both'),
    exportStarCta: document.getElementById('export-star-cta'),
    btnShare: document.getElementById('btn-share'),

    toast: document.getElementById('toast'),
  };

  let toastTimer = null;
  function showToast(message) {
    dom.toast.textContent = message;
    dom.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.hidden = true;
    }, 2800);
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function getTodayFormatted() {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yyyy = now.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }

  function buildWatermarkText() {
    const prefix = state.watermark.prefix.trim();
    const purpose = state.watermark.purpose.trim();
    const parts = [];
    if (prefix && purpose) {
      parts.push(`${prefix} ${purpose}`);
    } else if (purpose) {
      parts.push(purpose);
    } else if (prefix) {
      parts.push(prefix);
    } else {
      parts.push('COPIA PROTEGIDA');
    }
    if (state.watermark.includeDate) {
      parts.push(getTodayFormatted());
    }
    return parts.join(' · ').toUpperCase();
  }

  function getActiveSideState() {
    return state.sides[state.activeSide];
  }

  function hasAnyImage() {
    return Boolean(state.sides.front.source || state.sides.back.source);
  }

  function hasBothImages() {
    return Boolean(state.sides.front.source && state.sides.back.source);
  }

  // Update UI elements to match state
  function syncUI() {
    const current = getActiveSideState();
    const loaded = Boolean(current.source);
    const anyLoaded = hasAnyImage();
    const bothLoaded = hasBothImages();
    const cropping = state.cropMode.active && loaded;

    // Watermark preview text
    dom.wmPreviewText.textContent = buildWatermarkText();
    dom.wmControls.classList.toggle('disabled-panel', !state.watermark.enabled);
    dom.densityField.style.opacity = state.watermark.layout === 'tile' ? '1' : '0.4';
    dom.wmDensity.disabled = state.watermark.layout !== 'tile';

    // Sliders labels
    dom.valOpacity.textContent = `${Math.round(state.watermark.opacity * 100)}%`;
    dom.valFontSize.textContent = `${state.watermark.fontSize}`;
    dom.valAngle.textContent = `${state.watermark.angle}°`;
    dom.valDensity.textContent = ['Baja', 'Media', 'Alta'][state.watermark.density - 1] || 'Media';
    dom.valContrast.textContent = `${state.visual.contrast}%`;

    // Side tabs
    document.querySelectorAll('.side-tab').forEach((tab) => {
      const isActive = tab.dataset.side === state.activeSide;
      tab.classList.toggle('active', isActive);
      tab.setAttribute('aria-selected', String(isActive));
    });

    dom.badgeFront.textContent = state.sides.front.source ? 'Listo' : 'Vacío';
    dom.badgeFront.classList.toggle('loaded', Boolean(state.sides.front.source));
    dom.badgeBack.textContent = state.sides.back.source ? 'Listo' : 'Opcional';
    dom.badgeBack.classList.toggle('loaded', Boolean(state.sides.back.source));

    // Empty state vs active canvas
    dom.dropzone.classList.toggle('has-image', loaded);
    dom.emptyState.hidden = loaded;
    dom.canvasWrapper.hidden = !loaded;
    dom.stageActions.hidden = !loaded;
    dom.redactionBar.hidden = !loaded || cropping;
    dom.cropBar.hidden = !cropping;

    dom.btnCrop.classList.toggle('btn-crop-active', cropping || Boolean(current.crop));
    dom.btnCropReset.hidden = !current.crop;
    dom.btnCompare.disabled = cropping;

    dom.emptyTitle.textContent =
      state.activeSide === 'front'
        ? 'Sube el anverso (frontal) de tu DNI'
        : 'Sube el reverso (trasero) de tu DNI';

    // Redaction counters & buttons
    const maskCount = current.masks.length;
    dom.maskCounter.textContent =
      maskCount === 1 ? '1 zona oculta' : `${maskCount} zonas ocultas`;
    dom.btnUndoMask.disabled = maskCount === 0;
    dom.btnClearMasks.disabled = maskCount === 0;

    dom.canvas.classList.toggle('mode-delete', !cropping && state.tool === 'delete');
    dom.canvas.classList.toggle('mode-crop', cropping);
    if (!cropping) {
      dom.canvas.style.cursor = '';
    }

    if (cropping) {
      dom.canvasHint.textContent =
        'Arrastra las esquinas o el interior del marco para encuadrar el DNI · Pulsa Enter para aplicar';
    } else if (state.tool === 'draw') {
      dom.canvasHint.textContent =
        'Arrastra sobre el documento para tapar datos sensibles (firma, nº soporte, foto...)';
    } else {
      dom.canvasHint.textContent =
        'Haz clic sobre cualquier caja de censura para eliminarla';
    }

    // Global wipe & export
    dom.btnWipe.disabled = !anyLoaded;
    dom.btnExportPdf.disabled = !anyLoaded || cropping;
    dom.btnExportJpg.disabled = !anyLoaded || cropping;
    dom.btnExportPng.disabled = !anyLoaded || cropping;
    dom.combineOption.hidden = !bothLoaded;

    if (!anyLoaded) {
      dom.exportStatus.textContent =
        'Sube al menos una cara del DNI para habilitar la descarga.';
      dom.exportStatus.classList.remove('ready');
    } else if (cropping) {
      dom.exportStatus.textContent =
        'Aplica o cancela el recorte para continuar con la descarga.';
      dom.exportStatus.classList.remove('ready');
    } else if (bothLoaded) {
      dom.exportStatus.textContent =
        'Anverso y reverso listos · Exportación limpia sin metadatos EXIF.';
      dom.exportStatus.classList.add('ready');
    } else {
      const which = state.sides.front.source ? 'Anverso listo' : 'Reverso listo';
      dom.exportStatus.textContent =
        `${which} · Puedes añadir la otra cara o descargar ahora sin metadatos EXIF.`;
      dom.exportStatus.classList.add('ready');
    }
  }

  // Compute natural rotated dimensions
  function getNaturalRotatedDims(source, rotation) {
    const srcW = source.naturalWidth || source.width;
    const srcH = source.naturalHeight || source.height;
    const rotated = rotation === 90 || rotation === 270;
    return {
      srcW,
      srcH,
      rotW: rotated ? srcH : srcW,
      rotH: rotated ? srcW : srcH,
    };
  }

  // Build or reuse the processed base canvas (rotated + cropped + grayscale + contrast)
  function getProcessedBaseCanvas(sideState, maxDim, rawOriginal, ignoreCrop = false) {
    const { srcW, srcH, rotW, rotH } = getNaturalRotatedDims(
      sideState.source,
      sideState.rotation
    );
    const crop = !ignoreCrop && sideState.crop ? sideState.crop : { x: 0, y: 0, w: 1, h: 1 };

    const natCropW = Math.max(1, rotW * crop.w);
    const natCropH = Math.max(1, rotH * crop.h);
    const largest = Math.max(natCropW, natCropH);
    const scale = largest > maxDim ? maxDim / largest : 1;
    const outW = Math.max(1, Math.round(natCropW * scale));
    const outH = Math.max(1, Math.round(natCropH * scale));

    const cropKey = `${crop.x.toFixed(4)},${crop.y.toFixed(4)},${crop.w.toFixed(4)},${crop.h.toFixed(4)}`;
    const key = `${outW}x${outH}|r${sideState.rotation}|cp${cropKey}|g${rawOriginal ? 0 : state.visual.grayscale ? 1 : 0}|c${rawOriginal ? 100 : state.visual.contrast}`;

    if (!ignoreCrop && sideState.cachedBase && sideState.cacheKey === key) {
      return sideState.cachedBase;
    }

    const off = document.createElement('canvas');
    off.width = outW;
    off.height = outH;
    const ctx = off.getContext('2d', { willReadFrequently: true });

    ctx.save();
    ctx.translate(
      -crop.x * rotW * scale + (rotW * scale) / 2,
      -crop.y * rotH * scale + (rotH * scale) / 2
    );
    ctx.rotate((sideState.rotation * Math.PI) / 180);
    ctx.drawImage(
      sideState.source,
      (-srcW * scale) / 2,
      (-srcH * scale) / 2,
      srcW * scale,
      srcH * scale
    );
    ctx.restore();

    if (!rawOriginal && (state.visual.grayscale || state.visual.contrast !== 100)) {
      const imgData = ctx.getImageData(0, 0, outW, outH);
      const data = imgData.data;
      const doGray = state.visual.grayscale;
      const contrastFactor = state.visual.contrast / 100;

      for (let i = 0; i < data.length; i += 4) {
        let r = data[i];
        let g = data[i + 1];
        let b = data[i + 2];

        if (doGray) {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          r = g = b = lum;
        }
        if (contrastFactor !== 1) {
          r = (r - 128) * contrastFactor + 128;
          g = (g - 128) * contrastFactor + 128;
          b = (b - 128) * contrastFactor + 128;
        }

        data[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        data[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        data[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
      ctx.putImageData(imgData, 0, 0);
    }

    if (!ignoreCrop && maxDim <= MAX_PREVIEW_DIM) {
      sideState.cachedBase = off;
      sideState.cacheKey = key;
    }
    return off;
  }

  // Apply redaction boxes (solid, pixelate, blur) onto ctx
  function drawMask(ctx, baseCanvas, docW, docH, mask, isHoveredForDelete) {
    const rx = Math.round(mask.x * docW);
    const ry = Math.round(mask.y * docH);
    const rw = Math.max(2, Math.round(mask.w * docW));
    const rh = Math.max(2, Math.round(mask.h * docH));

    ctx.save();
    if (mask.style === 'solid') {
      ctx.fillStyle = '#090d16';
      ctx.fillRect(rx, ry, rw, rh);
    } else if (mask.style === 'pixelate') {
      const block = Math.max(8, Math.round(Math.min(docW, docH) * 0.022));
      const smallW = Math.max(1, Math.round(rw / block));
      const smallH = Math.max(1, Math.round(rh / block));
      const tmp = document.createElement('canvas');
      tmp.width = smallW;
      tmp.height = smallH;
      const tctx = tmp.getContext('2d');
      tctx.imageSmoothingEnabled = true;
      tctx.drawImage(baseCanvas, rx, ry, rw, rh, 0, 0, smallW, smallH);

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, 0, 0, smallW, smallH, rx, ry, rw, rh);
      ctx.imageSmoothingEnabled = true;
    } else if (mask.style === 'blur') {
      const factor = Math.max(10, Math.round(Math.min(docW, docH) * 0.028));
      const smallW = Math.max(2, Math.round(rw / factor));
      const smallH = Math.max(2, Math.round(rh / factor));
      const tmp = document.createElement('canvas');
      tmp.width = smallW;
      tmp.height = smallH;
      const tctx = tmp.getContext('2d');
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(baseCanvas, rx, ry, rw, rh, 0, 0, smallW, smallH);

      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(tmp, 0, 0, smallW, smallH, rx - 4, ry - 4, rw + 8, rh + 8);
    }

    if (isHoveredForDelete) {
      ctx.fillStyle = 'rgba(220, 38, 38, 0.35)';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = Math.max(2, docW * 0.003);
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(rx, ry, rw, rh);
    }
    ctx.restore();
  }

  // Draw watermark over document area (0..docW, 0..docH)
  function drawWatermark(ctx, docW, docH) {
    if (!state.watermark.enabled) return;
    const text = buildWatermarkText();
    if (!text) return;

    const diag = Math.hypot(docW, docH);
    const fontPx = Math.max(12, Math.round((state.watermark.fontSize / 900) * diag));
    const angleRad = (state.watermark.angle * Math.PI) / 180;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, docW, docH);
    ctx.clip();

    ctx.globalAlpha = state.watermark.opacity;
    ctx.font = `700 ${fontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = state.watermark.color;

    const isWhite = state.watermark.color.toLowerCase() === '#ffffff';
    if (isWhite) {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.lineWidth = Math.max(2, fontPx * 0.1);
      ctx.lineJoin = 'round';
    }

    const renderText = (str, x, y) => {
      if (isWhite) {
        ctx.strokeText(str, x, y);
      }
      ctx.fillText(str, x, y);
    };

    if (state.watermark.layout === 'tile') {
      const measured = ctx.measureText(text).width;
      const densityMap = {
        1: { gapX: 1.55, gapY: 5.0 },
        2: { gapX: 1.25, gapY: 3.4 },
        3: { gapX: 1.08, gapY: 2.3 },
      };
      const cfg = densityMap[state.watermark.density] || densityMap[2];
      const stepX = Math.max(measured + fontPx * 1.4, measured * cfg.gapX);
      const stepY = fontPx * cfg.gapY;

      ctx.translate(docW / 2, docH / 2);
      ctx.rotate(angleRad);

      const extent = diag * 0.85;
      let row = 0;
      for (let y = -extent; y <= extent; y += stepY) {
        const offsetX = row % 2 === 0 ? 0 : stepX * 0.5;
        for (let x = -extent; x <= extent; x += stepX) {
          renderText(text, x + offsetX, y);
        }
        row += 1;
      }
    } else if (state.watermark.layout === 'single') {
      ctx.translate(docW / 2, docH / 2);
      ctx.rotate(angleRad);
      let bigFont = Math.round(fontPx * 1.45);
      ctx.font = `800 ${bigFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
      const maxLineW = docW * 0.92;
      const measured = ctx.measureText(text).width;
      if (measured > maxLineW) {
        bigFont = Math.max(12, Math.floor(bigFont * (maxLineW / measured)));
        ctx.font = `800 ${bigFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
      }
      const lineSpan = Math.min(diag * 0.65, ctx.measureText(text).width + bigFont * 1.2);
      ctx.strokeStyle = isWhite ? 'rgba(15, 23, 42, 0.85)' : state.watermark.color;
      ctx.lineWidth = Math.max(2, bigFont * 0.08);
      ctx.beginPath();
      ctx.moveTo(-lineSpan / 2, -bigFont * 0.85);
      ctx.lineTo(lineSpan / 2, -bigFont * 0.85);
      ctx.moveTo(-lineSpan / 2, bigFont * 0.85);
      ctx.lineTo(lineSpan / 2, bigFont * 0.85);
      ctx.stroke();

      renderText(text, 0, 0);
    } else if (state.watermark.layout === 'cross') {
      const angles = [angleRad, -angleRad || Math.PI / 6];
      angles.forEach((a) => {
        ctx.save();
        ctx.translate(docW / 2, docH / 2);
        ctx.rotate(a);
        let bigFont = Math.round(fontPx * 1.2);
        ctx.font = `800 ${bigFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
        const maxLineW = docW * 0.95;
        const measured = ctx.measureText(text).width;
        if (measured > maxLineW) {
          bigFont = Math.max(12, Math.floor(bigFont * (maxLineW / measured)));
          ctx.font = `800 ${bigFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
        }
        renderText(text, 0, 0);
        ctx.restore();
      });
    }

    ctx.restore();
  }

  // Crop mode rendering
  function getCropHandlePoints(boxPx) {
    const { x, y, w, h } = boxPx;
    const cx = x + w / 2;
    const cy = y + h / 2;
    return [
      { id: 'nw', x, y, cursor: 'nwse-resize' },
      { id: 'n', x: cx, y, cursor: 'ns-resize' },
      { id: 'ne', x: x + w, y, cursor: 'nesw-resize' },
      { id: 'e', x: x + w, y: cy, cursor: 'ew-resize' },
      { id: 'se', x: x + w, y: y + h, cursor: 'nwse-resize' },
      { id: 's', x: cx, y: y + h, cursor: 'ns-resize' },
      { id: 'sw', x, y: y + h, cursor: 'nesw-resize' },
      { id: 'w', x, y: cy, cursor: 'ew-resize' },
    ];
  }

  function renderCropOverlay(sideState) {
    const base = getProcessedBaseCanvas(sideState, MAX_PREVIEW_DIM, true, true);
    const W = base.width;
    const H = base.height;

    dom.canvas.width = W;
    dom.canvas.height = H;
    state.lastDocWidth = W;
    state.lastDocHeight = H;

    const ctx = dom.canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(base, 0, 0);

    const d = state.cropMode.draft;
    const bx = d.x * W;
    const by = d.y * H;
    const bw = d.w * W;
    const bh = d.h * H;

    // Dimmed exterior outside crop rectangle
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.rect(bx, by, bw, bh);
    ctx.fill('evenodd');

    // Rule-of-thirds guides
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = Math.max(1, W * 0.0012);
    ctx.beginPath();
    ctx.moveTo(bx + bw / 3, by);
    ctx.lineTo(bx + bw / 3, by + bh);
    ctx.moveTo(bx + (bw * 2) / 3, by);
    ctx.lineTo(bx + (bw * 2) / 3, by + bh);
    ctx.moveTo(bx, by + bh / 3);
    ctx.lineTo(bx + bw, by + bh / 3);
    ctx.moveTo(bx, by + (bh * 2) / 3);
    ctx.lineTo(bx + bw, by + (bh * 2) / 3);
    ctx.stroke();

    // Crisp crop border
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, W * 0.0024);
    ctx.strokeRect(bx, by, bw, bh);

    // Corner & edge handles
    const handleR = Math.max(7, Math.min(12, Math.min(W, H) * 0.016));
    const handles = getCropHandlePoints({ x: bx, y: by, w: bw, h: bh });
    handles.forEach((pt) => {
      const isCorner = pt.id.length === 2;
      ctx.beginPath();
      if (isCorner) {
        ctx.arc(pt.x, pt.y, handleR, 0, Math.PI * 2);
      } else {
        const pillW = pt.id === 'n' || pt.id === 's' ? handleR * 2.2 : handleR * 1.1;
        const pillH = pt.id === 'n' || pt.id === 's' ? handleR * 1.1 : handleR * 2.2;
        ctx.rect(pt.x - pillW / 2, pt.y - pillH / 2, pillW, pillH);
      }
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = Math.max(2, handleR * 0.28);
      ctx.stroke();
    });

    // Subtle badge showing crop ratio / size
    const { rotW, rotH } = getNaturalRotatedDims(sideState.source, sideState.rotation);
    const cropPxW = Math.round(d.w * rotW);
    const cropPxH = Math.round(d.h * rotH);
    const tagText =
      state.cropMode.ratio === 'dni'
        ? `DNI · ${cropPxW} × ${cropPxH} px`
        : `${cropPxW} × ${cropPxH} px`;
    const tagFont = Math.max(12, Math.round(Math.min(W, H) * 0.022));
    ctx.font = `600 ${tagFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
    const textW = ctx.measureText(tagText).width;
    const padX = 10;
    const tagH = tagFont + 10;
    const tagX = clamp(bx + 10, 6, W - textW - padX * 2 - 6);
    const tagY = by > tagH + 10 ? by - tagH - 8 : by + 10;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fillRect(tagX, tagY, textW + padX * 2, tagH);
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(tagText, tagX + padX, tagY + tagH / 2);

    ctx.restore();
  }

  // Render a side to any target canvas (used for both live preview and export)
  function renderSideToCanvas(sideState, targetCanvas, options = {}) {
    const {
      maxDim = MAX_PREVIEW_DIM,
      isPreview = false,
      rawOriginal = false,
    } = options;

    if (!sideState.source) return null;

    const base = getProcessedBaseCanvas(sideState, maxDim, rawOriginal, false);
    const docW = base.width;
    const docH = base.height;
    const showFooter = !rawOriginal && state.visual.footerStrip;
    const stripH = showFooter ? Math.max(36, Math.round(Math.min(docW, docH) * 0.075)) : 0;

    targetCanvas.width = docW;
    targetCanvas.height = docH + stripH;

    const ctx = targetCanvas.getContext('2d');
    ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);

    // 1. Base processed document
    ctx.drawImage(base, 0, 0);

    if (!rawOriginal) {
      // 2. Redaction masks
      sideState.masks.forEach((mask, idx) => {
        const hovered =
          isPreview &&
          state.tool === 'delete' &&
          state.interaction.hoverMaskIndex === idx;
        drawMask(ctx, base, docW, docH, mask, hovered);
      });

      // 3. Watermark
      drawWatermark(ctx, docW, docH);

      // 4. Security footer strip
      if (showFooter) {
        ctx.save();
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, docH, docW, stripH);

        const stripFont = Math.max(11, Math.round(stripH * 0.36));
        ctx.font = `600 ${stripFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const footerText = `DOCUMENTO PROTEGIDO · ${buildWatermarkText()}`;
        const maxTextW = docW - 24;
        ctx.fillText(footerText, docW / 2, docH + stripH / 2, maxTextW);
        ctx.restore();
      }
    }

    // 5. Active drawing rectangle overlay (preview only)
    if (isPreview && !rawOriginal && state.interaction.drawing) {
      const { startX, startY, currentX, currentY } = state.interaction;
      const x = Math.min(startX, currentX) * docW;
      const y = Math.min(startY, currentY) * docH;
      const w = Math.abs(currentX - startX) * docW;
      const h = Math.abs(currentY - startY) * docH;

      ctx.save();
      ctx.fillStyle = 'rgba(29, 78, 216, 0.22)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = Math.max(2, docW * 0.0025);
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }

    return { docW, docH, totalH: docH + stripH };
  }

  function renderPreview() {
    const current = getActiveSideState();
    if (!current.source) return;

    if (state.cropMode.active && state.cropMode.draft) {
      renderCropOverlay(current);
      return;
    }

    const dims = renderSideToCanvas(current, dom.canvas, {
      maxDim: MAX_PREVIEW_DIM,
      isPreview: true,
      rawOriginal: state.comparingOriginal,
    });
    if (dims) {
      state.lastDocWidth = dims.docW;
      state.lastDocHeight = dims.docH;
    }
  }

  // Crop helpers
  function buildDefaultCropDraft(sideState, ratioMode) {
    const { rotW, rotH } = getNaturalRotatedDims(sideState.source, sideState.rotation);
    if (ratioMode === 'free') {
      return { x: 0.06, y: 0.06, w: 0.88, h: 0.88 };
    }
    const targetRatio = rotW >= rotH ? DNI_ASPECT_RATIO : 1 / DNI_ASPECT_RATIO;
    const maxW = rotW * 0.88;
    const maxH = rotH * 0.88;
    let cw = maxW;
    let ch = cw / targetRatio;
    if (ch > maxH) {
      ch = maxH;
      cw = ch * targetRatio;
    }
    const nw = cw / rotW;
    const nh = ch / rotH;
    return {
      x: (1 - nw) / 2,
      y: (1 - nh) / 2,
      w: nw,
      h: nh,
    };
  }

  function fitDraftToRatio(draft, sideState, ratioMode) {
    if (ratioMode !== 'dni') return draft;
    const { rotW, rotH } = getNaturalRotatedDims(sideState.source, sideState.rotation);
    const targetRatio = rotW >= rotH ? DNI_ASPECT_RATIO : 1 / DNI_ASPECT_RATIO;
    const cx = (draft.x + draft.w / 2) * rotW;
    const cy = (draft.y + draft.h / 2) * rotH;
    let bw = draft.w * rotW;
    let bh = bw / targetRatio;
    if (bh > rotH) {
      bh = rotH;
      bw = bh * targetRatio;
    }
    if (bw > rotW) {
      bw = rotW;
      bh = bw / targetRatio;
    }
    const bx = clamp(cx - bw / 2, 0, rotW - bw);
    const by = clamp(cy - bh / 2, 0, rotH - bh);
    return {
      x: bx / rotW,
      y: by / rotH,
      w: bw / rotW,
      h: bh / rotH,
    };
  }

  function remapMasksBetweenCrops(masks, oldCrop, newCrop) {
    const o = oldCrop || { x: 0, y: 0, w: 1, h: 1 };
    const n = newCrop || { x: 0, y: 0, w: 1, h: 1 };
    const out = [];
    masks.forEach((m) => {
      const fx1 = o.x + m.x * o.w;
      const fy1 = o.y + m.y * o.h;
      const fx2 = o.x + (m.x + m.w) * o.w;
      const fy2 = o.y + (m.y + m.h) * o.h;

      const nx1 = clamp((fx1 - n.x) / n.w, 0, 1);
      const ny1 = clamp((fy1 - n.y) / n.h, 0, 1);
      const nx2 = clamp((fx2 - n.x) / n.w, 0, 1);
      const ny2 = clamp((fy2 - n.y) / n.h, 0, 1);

      if (nx2 - nx1 >= 0.01 && ny2 - ny1 >= 0.01) {
        out.push({
          x: nx1,
          y: ny1,
          w: nx2 - nx1,
          h: ny2 - ny1,
          style: m.style,
        });
      }
    });
    return out;
  }

  function enterCropMode() {
    const side = getActiveSideState();
    if (!side.source) return;
    state.comparingOriginal = false;
    state.interaction.drawing = false;
    state.cropMode.active = true;
    state.cropMode.dragging = null;
    state.cropMode.draft = side.crop
      ? { ...side.crop }
      : buildDefaultCropDraft(side, state.cropMode.ratio);
    syncUI();
    renderPreview();
  }

  function cancelCropMode() {
    if (!state.cropMode.active) return;
    state.cropMode.active = false;
    state.cropMode.draft = null;
    state.cropMode.dragging = null;
    syncUI();
    renderPreview();
  }

  function applyCropMode() {
    if (!state.cropMode.active || !state.cropMode.draft) return;
    const side = getActiveSideState();
    const d = state.cropMode.draft;
    const isFull = d.x < 0.004 && d.y < 0.004 && d.w > 0.992 && d.h > 0.992;
    const nextCrop = isFull ? null : { x: d.x, y: d.y, w: d.w, h: d.h };

    side.masks = remapMasksBetweenCrops(side.masks, side.crop, nextCrop);
    side.crop = nextCrop;
    side.cachedBase = null;
    side.cacheKey = '';

    state.cropMode.active = false;
    state.cropMode.draft = null;
    state.cropMode.dragging = null;
    syncUI();
    renderPreview();
    showToast(nextCrop ? 'Recorte aplicado' : 'Imagen restablecida al tamaño original');
  }

  function resetCrop() {
    const side = getActiveSideState();
    if (!side.source) return;
    side.masks = remapMasksBetweenCrops(side.masks, side.crop, null);
    side.crop = null;
    side.cachedBase = null;
    side.cacheKey = '';
    state.cropMode.active = false;
    state.cropMode.draft = null;
    state.cropMode.dragging = null;
    syncUI();
    renderPreview();
    showToast('Recorte restablecido al encuadre original');
  }

  // Hit testing in crop mode (canvas pixel coords)
  function getCanvasPixelCoords(evt) {
    const rect = dom.canvas.getBoundingClientRect();
    const scaleX = dom.canvas.width / rect.width;
    const scaleY = dom.canvas.height / rect.height;
    return {
      px: (evt.clientX - rect.left) * scaleX,
      py: (evt.clientY - rect.top) * scaleY,
      scaleX,
    };
  }

  function hitTestCrop(px, py, scaleX) {
    const W = dom.canvas.width;
    const H = dom.canvas.height;
    const d = state.cropMode.draft;
    const boxPx = { x: d.x * W, y: d.y * H, w: d.w * W, h: d.h * H };
    const hitRadius = Math.max(16, 18 * scaleX);

    const handles = getCropHandlePoints(boxPx);
    for (let i = 0; i < handles.length; i += 1) {
      const h = handles[i];
      if (Math.hypot(px - h.x, py - h.y) <= hitRadius) {
        return { handle: h.id, cursor: h.cursor, boxPx };
      }
    }

    if (
      px >= boxPx.x &&
      px <= boxPx.x + boxPx.w &&
      py >= boxPx.y &&
      py <= boxPx.y + boxPx.h
    ) {
      return { handle: 'move', cursor: 'move', boxPx };
    }

    return null;
  }

  function updateCropDrag(px, py) {
    const drag = state.cropMode.dragging;
    if (!drag) return;

    const W = dom.canvas.width;
    const H = dom.canvas.height;
    const minPx = Math.max(48, Math.min(W, H) * 0.12);
    const dx = px - drag.startPxX;
    const dy = py - drag.startPxY;
    const s = drag.startBoxPx;
    const handle = drag.handle;

    let nx = s.x;
    let ny = s.y;
    let nw = s.w;
    let nh = s.h;

    if (handle === 'move') {
      nx = clamp(s.x + dx, 0, W - s.w);
      ny = clamp(s.y + dy, 0, H - s.h);
    } else if (state.cropMode.ratio === 'free') {
      let left = s.x;
      let right = s.x + s.w;
      let top = s.y;
      let bottom = s.y + s.h;

      if (handle.includes('w')) left = clamp(s.x + dx, 0, right - minPx);
      if (handle.includes('e')) right = clamp(s.x + s.w + dx, left + minPx, W);
      if (handle.includes('n')) top = clamp(s.y + dy, 0, bottom - minPx);
      if (handle.includes('s')) bottom = clamp(s.y + s.h + dy, top + minPx, H);

      nx = left;
      ny = top;
      nw = right - left;
      nh = bottom - top;
    } else {
      // Aspect-locked DNI ratio
      const targetRatio = W >= H ? DNI_ASPECT_RATIO : 1 / DNI_ASPECT_RATIO;
      const minW = Math.max(minPx, minPx * targetRatio);
      const minH = minW / targetRatio;

      if (handle.length === 2) {
        // Corner drag: anchor opposite corner
        const anchorX = handle.includes('w') ? s.x + s.w : s.x;
        const anchorY = handle.includes('n') ? s.y + s.h : s.y;
        const dirX = handle.includes('w') ? -1 : 1;
        const dirY = handle.includes('n') ? -1 : 1;

        const maxAvailW = dirX === 1 ? W - anchorX : anchorX;
        const maxAvailH = dirY === 1 ? H - anchorY : anchorY;
        const maxAllowedW = Math.min(maxAvailW, maxAvailH * targetRatio);

        const rawW = (px - anchorX) * dirX;
        const rawH = (py - anchorY) * dirY;
        const proposedW = Math.max(rawW, rawH * targetRatio);

        nw = clamp(proposedW, Math.min(minW, maxAllowedW), maxAllowedW);
        nh = nw / targetRatio;
        nx = dirX === 1 ? anchorX : anchorX - nw;
        ny = dirY === 1 ? anchorY : anchorY - nh;
      } else if (handle === 'e' || handle === 'w') {
        const anchorX = handle === 'w' ? s.x + s.w : s.x;
        const dirX = handle === 'w' ? -1 : 1;
        const centerY = s.y + s.h / 2;
        const maxAvailW = dirX === 1 ? W - anchorX : anchorX;
        const maxHalfH = Math.min(centerY, H - centerY);
        const maxAllowedW = Math.min(maxAvailW, maxHalfH * 2 * targetRatio);

        const rawW = (px - anchorX) * dirX;
        nw = clamp(rawW, Math.min(minW, maxAllowedW), maxAllowedW);
        nh = nw / targetRatio;
        nx = dirX === 1 ? anchorX : anchorX - nw;
        ny = clamp(centerY - nh / 2, 0, H - nh);
      } else if (handle === 'n' || handle === 's') {
        const anchorY = handle === 'n' ? s.y + s.h : s.y;
        const dirY = handle === 'n' ? -1 : 1;
        const centerX = s.x + s.w / 2;
        const maxAvailH = dirY === 1 ? H - anchorY : anchorY;
        const maxHalfW = Math.min(centerX, W - centerX);
        const maxAllowedH = Math.min(maxAvailH, (maxHalfW * 2) / targetRatio);

        const rawH = (py - anchorY) * dirY;
        nh = clamp(rawH, Math.min(minH, maxAllowedH), maxAllowedH);
        nw = nh * targetRatio;
        ny = dirY === 1 ? anchorY : anchorY - nh;
        nx = clamp(centerX - nw / 2, 0, W - nw);
      }
    }

    state.cropMode.draft = {
      x: clamp(nx / W, 0, 1),
      y: clamp(ny / H, 0, 1),
      w: clamp(nw / W, 0.02, 1),
      h: clamp(nh / H, 0.02, 1),
    };
  }

  // Coordinate conversion from pointer event to normalized document [0..1]
  function getPointerDocCoords(evt) {
    const rect = dom.canvas.getBoundingClientRect();
    const scaleX = dom.canvas.width / rect.width;
    const scaleY = dom.canvas.height / rect.height;
    const canvasX = (evt.clientX - rect.left) * scaleX;
    const canvasY = (evt.clientY - rect.top) * scaleY;

    const docW = state.lastDocWidth || dom.canvas.width;
    const docH = state.lastDocHeight || dom.canvas.height;

    const nx = clamp(canvasX / docW, 0, 1);
    const ny = clamp(canvasY / docH, 0, 1);
    return { nx, ny, insideDoc: canvasY <= docH };
  }

  function findMaskAt(nx, ny) {
    const masks = getActiveSideState().masks;
    for (let i = masks.length - 1; i >= 0; i -= 1) {
      const m = masks[i];
      if (nx >= m.x && nx <= m.x + m.w && ny >= m.y && ny <= m.y + m.h) {
        return i;
      }
    }
    return -1;
  }

  // Pointer interactions on Canvas
  dom.canvas.addEventListener('pointerdown', (evt) => {
    const current = getActiveSideState();
    if (!current.source) return;

    if (state.cropMode.active && state.cropMode.draft) {
      const { px, py, scaleX } = getCanvasPixelCoords(evt);
      const hit = hitTestCrop(px, py, scaleX);
      if (hit) {
        dom.canvas.setPointerCapture(evt.pointerId);
        state.cropMode.dragging = {
          handle: hit.handle,
          startPxX: px,
          startPxY: py,
          startBoxPx: hit.boxPx,
        };
        dom.canvas.style.cursor = hit.cursor;
      }
      return;
    }

    if (state.comparingOriginal) return;

    const { nx, ny, insideDoc } = getPointerDocCoords(evt);
    if (!insideDoc) return;

    if (state.tool === 'delete') {
      const hit = findMaskAt(nx, ny);
      if (hit !== -1) {
        current.masks.splice(hit, 1);
        state.interaction.hoverMaskIndex = -1;
        syncUI();
        renderPreview();
        showToast('Zona de censura eliminada');
      }
      return;
    }

    dom.canvas.setPointerCapture(evt.pointerId);
    state.interaction.drawing = true;
    state.interaction.startX = nx;
    state.interaction.startY = ny;
    state.interaction.currentX = nx;
    state.interaction.currentY = ny;
    renderPreview();
  });

  dom.canvas.addEventListener('pointermove', (evt) => {
    const current = getActiveSideState();
    if (!current.source) return;

    if (state.cropMode.active && state.cropMode.draft) {
      const { px, py, scaleX } = getCanvasPixelCoords(evt);
      if (state.cropMode.dragging) {
        updateCropDrag(px, py);
        renderPreview();
      } else {
        const hit = hitTestCrop(px, py, scaleX);
        dom.canvas.style.cursor = hit ? hit.cursor : 'default';
      }
      return;
    }

    if (state.comparingOriginal) return;

    const { nx, ny, insideDoc } = getPointerDocCoords(evt);

    if (state.tool === 'delete') {
      const hit = insideDoc ? findMaskAt(nx, ny) : -1;
      if (hit !== state.interaction.hoverMaskIndex) {
        state.interaction.hoverMaskIndex = hit;
        renderPreview();
      }
      return;
    }

    if (!state.interaction.drawing) return;
    state.interaction.currentX = nx;
    state.interaction.currentY = ny;
    renderPreview();
  });

  function finishPointerAction(evt) {
    if (state.cropMode.active && state.cropMode.dragging) {
      state.cropMode.dragging = null;
      if (evt && dom.canvas.hasPointerCapture && dom.canvas.hasPointerCapture(evt.pointerId)) {
        dom.canvas.releasePointerCapture(evt.pointerId);
      }
      return;
    }

    if (!state.interaction.drawing) return;
    state.interaction.drawing = false;
    if (evt && dom.canvas.hasPointerCapture && dom.canvas.hasPointerCapture(evt.pointerId)) {
      dom.canvas.releasePointerCapture(evt.pointerId);
    }

    const x = Math.min(state.interaction.startX, state.interaction.currentX);
    const y = Math.min(state.interaction.startY, state.interaction.currentY);
    const w = Math.abs(state.interaction.currentX - state.interaction.startX);
    const h = Math.abs(state.interaction.currentY - state.interaction.startY);

    if (w >= 0.012 && h >= 0.012) {
      getActiveSideState().masks.push({
        x,
        y,
        w,
        h,
        style: state.maskStyle,
      });
      syncUI();
    }
    renderPreview();
  }

  dom.canvas.addEventListener('pointerup', finishPointerAction);
  dom.canvas.addEventListener('pointercancel', finishPointerAction);
  dom.canvas.addEventListener('pointerleave', () => {
    if (state.tool === 'delete' && state.interaction.hoverMaskIndex !== -1) {
      state.interaction.hoverMaskIndex = -1;
      renderPreview();
    }
  });

  // Loading an image file locally (never leaves browser)
  function loadFileIntoSide(file, sideName = state.activeSide) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('Selecciona un archivo de imagen válido (JPG, PNG, WebP).');
      return;
    }

    if (state.cropMode.active) {
      state.cropMode.active = false;
      state.cropMode.draft = null;
      state.cropMode.dragging = null;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const side = state.sides[sideName];
      side.source = img;
      side.rotation = 0;
      side.crop = null;
      side.masks = [];
      side.cachedBase = null;
      side.cacheKey = '';
      syncUI();
      renderPreview();
      showToast(
        sideName === 'front'
          ? 'Anverso cargado localmente (metadatos protegidos)'
          : 'Reverso cargado localmente (metadatos protegidos)'
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      showToast('No se pudo leer la imagen. Prueba con JPG o PNG.');
    };
    img.src = objectUrl;
  }

  function rotateRectNormalized(r, delta) {
    if (delta === 90) {
      return { ...r, x: 1 - (r.y + r.h), y: r.x, w: r.h, h: r.w };
    }
    return { ...r, x: r.y, y: 1 - (r.x + r.w), w: r.h, h: r.w };
  }

  // Rotate current side & transform crop + masks accurately
  function rotateCurrentSide(delta) {
    const side = getActiveSideState();
    if (!side.source) return;
    side.rotation = (side.rotation + delta + 360) % 360;
    if (side.crop) {
      side.crop = rotateRectNormalized(side.crop, delta);
    }
    if (state.cropMode.active && state.cropMode.draft) {
      state.cropMode.draft = rotateRectNormalized(state.cropMode.draft, delta);
    }
    side.masks = side.masks.map((m) => rotateRectNormalized(m, delta));
    side.cachedBase = null;
    side.cacheKey = '';
    renderPreview();
  }

  // Build fictional sample Spanish DNI for instant testing
  function generateSampleDniCanvas(sideName) {
    const c = document.createElement('canvas');
    c.width = 1012;
    c.height = 638;
    const ctx = c.getContext('2d');

    const bg = ctx.createLinearGradient(0, 0, c.width, c.height);
    bg.addColorStop(0, '#eef4fb');
    bg.addColorStop(0.5, '#f9f7ef');
    bg.addColorStop(1, '#e8eef7');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);

    ctx.strokeStyle = 'rgba(37, 99, 235, 0.08)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 16; i += 1) {
      ctx.beginPath();
      for (let x = 0; x <= c.width; x += 20) {
        const y = 70 + i * 35 + Math.sin(x * 0.015 + i * 0.5) * 14;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, c.width - 16, c.height - 16);

    if (sideName === 'front') {
      ctx.fillStyle = '#1e3a8a';
      ctx.fillRect(8, 8, c.width - 16, 78);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 22px Arial, sans-serif';
      ctx.fillText('ESPAÑA · DOCUMENTO NACIONAL DE IDENTIDAD (EJEMPLO FICTICIO)', 34, 54);

      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(890, 20, 90, 54);
      ctx.fillStyle = '#facc15';
      ctx.font = '800 22px Arial, sans-serif';
      ctx.fillText('ES', 919, 55);

      ctx.fillStyle = '#dbe4f0';
      ctx.fillRect(46, 120, 240, 310);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.strokeRect(46, 120, 240, 310);

      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.arc(166, 222, 52, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(166, 365, 84, 72, 0, Math.PI, 0, false);
      ctx.fill();

      ctx.fillStyle = '#64748b';
      ctx.font = '700 16px Arial, sans-serif';
      ctx.fillText('DNI NÚM.', 46, 474);
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 32px monospace';
      ctx.fillText('00000000T', 46, 512);

      const fields = [
        ['PRIMER APELLIDO', 'GARCÍA', 330, 145],
        ['SEGUNDO APELLIDO', 'LÓPEZ', 330, 215],
        ['NOMBRE', 'MARÍA', 330, 285],
        ['SEXO', 'F', 330, 355],
        ['NACIONALIDAD', 'ESP', 440, 355],
        ['FECHA DE NACIMIENTO', '15 04 1990', 600, 355],
        ['NUM. SOPORTE (IDESP)', 'AAA000000', 330, 425],
        ['VÁLIDO HASTA', '01 01 2032', 640, 425],
      ];
      fields.forEach(([label, val, x, y]) => {
        ctx.fillStyle = '#64748b';
        ctx.font = '700 14px Arial, sans-serif';
        ctx.fillText(label, x, y);
        ctx.fillStyle = '#0f172a';
        ctx.font = '700 25px Arial, sans-serif';
        ctx.fillText(val, x, y + 30);
      });

      ctx.fillStyle = '#64748b';
      ctx.font = '700 14px Arial, sans-serif';
      ctx.fillText('FIRMA', 330, 500);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(335, 565);
      ctx.bezierCurveTo(370, 505, 405, 590, 445, 535);
      ctx.bezierCurveTo(475, 495, 500, 575, 555, 540);
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.font = '700 14px Arial, sans-serif';
      ctx.fillText('CAN', 820, 520);
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 28px monospace';
      ctx.fillText('123456', 820, 558);

      ctx.fillStyle = 'rgba(220, 38, 38, 0.72)';
      ctx.font = '700 14px Arial, sans-serif';
      ctx.fillText('MUESTRA FICTICIA SIN VALIDEZ', 46, 595);
    } else {
      ctx.fillStyle = '#1e3a8a';
      ctx.fillRect(8, 8, c.width - 16, 60);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 20px Arial, sans-serif';
      ctx.fillText('REVERSO DNI · MUESTRA DE EJEMPLO FICTICIA', 34, 45);

      ctx.fillStyle = '#d4af37';
      ctx.fillRect(54, 110, 120, 96);
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 2;
      ctx.strokeRect(54, 110, 120, 96);

      const backFields = [
        ['DOMICILIO', 'C/ MAYOR, 123, 2ºB · 28001 MADRID (MADRID)', 215, 130],
        ['LUGAR DE NACIMIENTO', 'MADRID (MADRID)', 215, 205],
        ['HIJO/A DE', 'CARLOS / ANA', 215, 280],
        ['EQUIPO', '280000001', 215, 355],
      ];
      backFields.forEach(([label, val, x, y]) => {
        ctx.fillStyle = '#64748b';
        ctx.font = '700 14px Arial, sans-serif';
        ctx.fillText(label, x, y);
        ctx.fillStyle = '#0f172a';
        ctx.font = '700 23px Arial, sans-serif';
        ctx.fillText(val, x, y + 30);
      });

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(28, 445, c.width - 56, 155);
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 28px monospace';
      ctx.fillText('IDESPAAA00000000000000T<<<<<<<', 46, 495);
      ctx.fillText('9004156F3201014ESP<<<<<<<<<<<8', 46, 538);
      ctx.fillText('GARCIA<LOPEZ<<MARIA<<<<<<<<<<<', 46, 581);
    }

    return c;
  }

  function loadSampleDemo() {
    state.cropMode.active = false;
    state.cropMode.draft = null;
    state.cropMode.dragging = null;

    state.sides.front.source = generateSampleDniCanvas('front');
    state.sides.front.rotation = 0;
    state.sides.front.crop = null;
    state.sides.front.masks = [];
    state.sides.front.cachedBase = null;
    state.sides.front.cacheKey = '';

    state.sides.back.source = generateSampleDniCanvas('back');
    state.sides.back.rotation = 0;
    state.sides.back.crop = null;
    state.sides.back.masks = [];
    state.sides.back.cachedBase = null;
    state.sides.back.cacheKey = '';

    state.activeSide = 'front';
    syncUI();
    renderPreview();
    showToast('DNI ficticio cargado (anverso y reverso). ¡Prueba a recortar o tapar la firma!');
  }

  // Export helpers
  function buildExportFilename(ext) {
    const cleanPurpose = state.watermark.purpose
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32);
    const dateStamp = new Date().toISOString().slice(0, 10);
    return `dniseguro-${cleanPurpose || 'copia'}-${dateStamp}.${ext}`;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function renderExportCanvases() {
    const list = [];
    if (state.sides.front.source) {
      const c = document.createElement('canvas');
      renderSideToCanvas(state.sides.front, c, { maxDim: MAX_EXPORT_DIM, isPreview: false });
      list.push({ side: 'front', canvas: c });
    }
    if (state.sides.back.source) {
      const c = document.createElement('canvas');
      renderSideToCanvas(state.sides.back, c, { maxDim: MAX_EXPORT_DIM, isPreview: false });
      list.push({ side: 'back', canvas: c });
    }
    return list;
  }

  function mergeCanvasesVertically(canvases) {
    const gap = 36;
    const pad = 28;
    const maxW = Math.max(...canvases.map((c) => c.width));
    const totalH =
      canvases.reduce((acc, c) => acc + c.height, 0) +
      gap * (canvases.length - 1) +
      pad * 2;

    const merged = document.createElement('canvas');
    merged.width = maxW + pad * 2;
    merged.height = totalH;
    const ctx = merged.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, merged.width, merged.height);

    let y = pad;
    canvases.forEach((c) => {
      const x = Math.round((merged.width - c.width) / 2);
      ctx.drawImage(c, x, y);
      y += c.height + gap;
    });
    return merged;
  }

  function exportImage(format) {
    if (!hasAnyImage() || state.cropMode.active) return;
    const mime = format === 'png' ? 'image/png' : 'image/jpeg';
    const quality = format === 'png' ? undefined : 0.92;

    let targetCanvas;
    if (hasBothImages() && dom.optCombineBoth.checked) {
      const rendered = renderExportCanvases().map((item) => item.canvas);
      targetCanvas = mergeCanvasesVertically(rendered);
    } else {
      const active = getActiveSideState().source
        ? getActiveSideState()
        : state.sides.front.source
        ? state.sides.front
        : state.sides.back;
      targetCanvas = document.createElement('canvas');
      renderSideToCanvas(active, targetCanvas, { maxDim: MAX_EXPORT_DIM, isPreview: false });
    }

    targetCanvas.toBlob(
      (blob) => {
        if (!blob) {
          showToast('Error al generar la imagen.');
          return;
        }
        triggerDownload(blob, buildExportFilename(format));
        dom.exportStarCta.hidden = false;
        showToast(`Descargado en ${format.toUpperCase()} sin metadatos EXIF.`);
      },
      mime,
      quality
    );
  }

  // Pure-JS Minimal PDF 1.4 builder (A4, embeds JPEG XObjects directly, zero dependencies)
  function dataUrlToUint8Array(dataUrl) {
    const base64 = dataUrl.split(',')[1];
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function buildProtectedPdfBlob(renderedList) {
    const encoder = new TextEncoder();
    const enc = (str) => encoder.encode(str);

    const pageW = 595.28;
    const pageH = 841.89;
    const margin = 42;
    const gap = 28;
    const availW = pageW - margin * 2;
    const availH = pageH - margin * 2;

    const images = renderedList.map((item) => {
      const jpegDataUrl = item.canvas.toDataURL('image/jpeg', 0.92);
      return {
        bytes: dataUrlToUint8Array(jpegDataUrl),
        width: item.canvas.width,
        height: item.canvas.height,
      };
    });

    const slotH = images.length === 2 ? (availH - gap) / 2 : availH * 0.72;
    const placements = images.map((img) => {
      const scale = Math.min(availW / img.width, slotH / img.height);
      return {
        w: img.width * scale,
        h: img.height * scale,
      };
    });

    const totalBlockH =
      placements.reduce((sum, p) => sum + p.h, 0) +
      (placements.length === 2 ? gap : 0);
    let cursorTop = pageH - (pageH - totalBlockH) / 2;

    const contentLines = [];
    placements.forEach((p, idx) => {
      const x = (pageW - p.w) / 2;
      const y = cursorTop - p.h;
      cursorTop = y - gap;
      contentLines.push(
        `q ${p.w.toFixed(2)} 0 0 ${p.h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im${idx + 1} Do Q`
      );
    });
    const contentStreamBytes = enc(contentLines.join('\n'));

    const objects = [];
    const xObjectRefs = images.map((_, i) => `/Im${i + 1} ${5 + i} 0 R`).join(' ');

    objects.push([enc('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')]);
    objects.push([enc('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n')]);
    objects.push([
      enc(
        `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << ${xObjectRefs} >> >> /Contents 4 0 R >>\nendobj\n`
      ),
    ]);
    objects.push([
      enc(`4 0 obj\n<< /Length ${contentStreamBytes.length} >>\nstream\n`),
      contentStreamBytes,
      enc('\nendstream\nendobj\n'),
    ]);

    images.forEach((img, idx) => {
      const objNum = 5 + idx;
      objects.push([
        enc(
          `${objNum} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`
        ),
        img.bytes,
        enc('\nendstream\nendobj\n'),
      ]);
    });

    const parts = [];
    const header = enc('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    parts.push(header);
    let offset = header.length;

    const offsets = [0];
    objects.forEach((chunks) => {
      offsets.push(offset);
      chunks.forEach((chunk) => {
        parts.push(chunk);
        offset += chunk.length;
      });
    });

    const xrefStart = offset;
    const xrefLines = [`xref\n0 ${objects.length + 1}\n`, '0000000000 65535 f \n'];
    for (let i = 1; i < offsets.length; i += 1) {
      xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    }
    const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
    parts.push(enc(xrefLines.join('') + trailer));

    return new Blob(parts, { type: 'application/pdf' });
  }

  function exportPdf() {
    if (!hasAnyImage() || state.cropMode.active) return;
    const rendered = renderExportCanvases();
    const pdfBlob = buildProtectedPdfBlob(rendered);
    triggerDownload(pdfBlob, buildExportFilename('pdf'));
    dom.exportStarCta.hidden = false;
    showToast('PDF protegido (A4) descargado sin metadatos EXIF.');
  }

  // Wipe all data from memory
  function wipeAllMemory() {
    state.cropMode.active = false;
    state.cropMode.draft = null;
    state.cropMode.dragging = null;

    ['front', 'back'].forEach((sideName) => {
      const s = state.sides[sideName];
      if (s.cachedBase) {
        s.cachedBase.width = 0;
        s.cachedBase.height = 0;
      }
      state.sides[sideName] = createEmptySide();
    });
    const ctx = dom.canvas.getContext('2d');
    ctx.clearRect(0, 0, dom.canvas.width, dom.canvas.height);
    dom.canvas.width = 1;
    dom.canvas.height = 1;
    dom.fileInput.value = '';
    dom.cameraInput.value = '';
    state.activeSide = 'front';
    syncUI();
    showToast('Memoria limpiada: todas las imágenes han sido eliminadas.');
  }

  // Event Bindings
  dom.btnSelectFile.addEventListener('click', () => dom.fileInput.click());
  dom.btnReplaceImage.addEventListener('click', () => dom.fileInput.click());
  dom.btnCamera.addEventListener('click', () => dom.cameraInput.click());
  dom.btnDemo.addEventListener('click', loadSampleDemo);

  dom.fileInput.addEventListener('change', (evt) => {
    if (evt.target.files && evt.target.files[0]) {
      loadFileIntoSide(evt.target.files[0]);
      evt.target.value = '';
    }
  });

  dom.cameraInput.addEventListener('change', (evt) => {
    if (evt.target.files && evt.target.files[0]) {
      loadFileIntoSide(evt.target.files[0]);
      evt.target.value = '';
    }
  });

  // Drag & drop support
  ['dragenter', 'dragover'].forEach((eventName) => {
    dom.dropzone.addEventListener(eventName, (evt) => {
      evt.preventDefault();
      dom.dropzone.classList.add('drag-over');
    });
  });

  ['dragleave', 'drop'].forEach((eventName) => {
    dom.dropzone.addEventListener(eventName, (evt) => {
      evt.preventDefault();
      dom.dropzone.classList.remove('drag-over');
    });
  });

  dom.dropzone.addEventListener('drop', (evt) => {
    const file = evt.dataTransfer && evt.dataTransfer.files && evt.dataTransfer.files[0];
    if (file) {
      loadFileIntoSide(file);
    }
  });

  // Clipboard paste support (Ctrl+V / Cmd+V)
  window.addEventListener('paste', (evt) => {
    const items = evt.clipboardData && evt.clipboardData.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].type.startsWith('image/')) {
        const blob = items[i].getAsFile();
        if (blob) {
          loadFileIntoSide(blob);
          break;
        }
      }
    }
  });

  // Side tabs
  document.querySelectorAll('.side-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      if (state.cropMode.active) {
        state.cropMode.active = false;
        state.cropMode.draft = null;
        state.cropMode.dragging = null;
      }
      state.activeSide = tab.dataset.side;
      state.interaction.hoverMaskIndex = -1;
      syncUI();
      renderPreview();
    });
  });

  // Rotation, Crop & Original compare
  dom.btnRotateLeft.addEventListener('click', () => rotateCurrentSide(-90));
  dom.btnRotateRight.addEventListener('click', () => rotateCurrentSide(90));

  dom.btnCrop.addEventListener('click', () => {
    if (state.cropMode.active) {
      cancelCropMode();
    } else {
      enterCropMode();
    }
  });
  dom.btnCropApply.addEventListener('click', applyCropMode);
  dom.btnCropCancel.addEventListener('click', cancelCropMode);
  dom.btnCropReset.addEventListener('click', resetCrop);

  document.querySelectorAll('[data-crop-ratio]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextRatio = btn.dataset.cropRatio;
      state.cropMode.ratio = nextRatio;
      document.querySelectorAll('[data-crop-ratio]').forEach((b) =>
        b.classList.toggle('active', b === btn)
      );
      if (state.cropMode.active && state.cropMode.draft) {
        state.cropMode.draft = fitDraftToRatio(
          state.cropMode.draft,
          getActiveSideState(),
          nextRatio
        );
        renderPreview();
      }
    });
  });

  const startCompare = () => {
    if (!getActiveSideState().source || state.cropMode.active) return;
    state.comparingOriginal = true;
    renderPreview();
  };
  const stopCompare = () => {
    if (!state.comparingOriginal) return;
    state.comparingOriginal = false;
    renderPreview();
  };
  dom.btnCompare.addEventListener('pointerdown', startCompare);
  dom.btnCompare.addEventListener('pointerup', stopCompare);
  dom.btnCompare.addEventListener('pointerleave', stopCompare);
  dom.btnCompare.addEventListener('pointercancel', stopCompare);

  // Redaction tools & styles
  document.querySelectorAll('[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tool = btn.dataset.tool;
      state.interaction.hoverMaskIndex = -1;
      document.querySelectorAll('[data-tool]').forEach((b) =>
        b.classList.toggle('active', b === btn)
      );
      syncUI();
      renderPreview();
    });
  });

  document.querySelectorAll('[data-mask-style]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.maskStyle = btn.dataset.maskStyle;
      document.querySelectorAll('[data-mask-style]').forEach((b) =>
        b.classList.toggle('active', b === btn)
      );
    });
  });

  dom.btnUndoMask.addEventListener('click', () => {
    const masks = getActiveSideState().masks;
    if (masks.length > 0) {
      masks.pop();
      syncUI();
      renderPreview();
    }
  });

  dom.btnClearMasks.addEventListener('click', () => {
    const masks = getActiveSideState().masks;
    if (masks.length > 0) {
      masks.length = 0;
      syncUI();
      renderPreview();
      showToast('Zonas de censura borradas en esta cara');
    }
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (evt) => {
    if (state.cropMode.active) {
      if (evt.key === 'Enter') {
        evt.preventDefault();
        applyCropMode();
        return;
      }
      if (evt.key === 'Escape') {
        evt.preventDefault();
        cancelCropMode();
        return;
      }
    }

    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if ((evt.ctrlKey || evt.metaKey) && evt.key.toLowerCase() === 'z') {
      const masks = getActiveSideState().masks;
      if (masks.length > 0) {
        evt.preventDefault();
        masks.pop();
        syncUI();
        renderPreview();
      }
    }
  });

  // Watermark controls
  dom.wmEnabled.addEventListener('change', () => {
    state.watermark.enabled = dom.wmEnabled.checked;
    syncUI();
    renderPreview();
  });

  dom.wmPurpose.addEventListener('input', () => {
    state.watermark.purpose = dom.wmPurpose.value;
    syncUI();
    renderPreview();
  });

  dom.wmPrefix.addEventListener('input', () => {
    state.watermark.prefix = dom.wmPrefix.value;
    syncUI();
    renderPreview();
  });

  dom.wmIncludeDate.addEventListener('change', () => {
    state.watermark.includeDate = dom.wmIncludeDate.checked;
    syncUI();
    renderPreview();
  });

  document.querySelectorAll('#purpose-chips .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.watermark.purpose = chip.dataset.purpose;
      dom.wmPurpose.value = chip.dataset.purpose;
      syncUI();
      renderPreview();
    });
  });

  document.querySelectorAll('[data-wm-layout]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.watermark.layout = btn.dataset.wmLayout;
      document.querySelectorAll('[data-wm-layout]').forEach((b) =>
        b.classList.toggle('active', b === btn)
      );
      syncUI();
      renderPreview();
    });
  });

  dom.wmOpacity.addEventListener('input', () => {
    state.watermark.opacity = Number(dom.wmOpacity.value) / 100;
    syncUI();
    renderPreview();
  });

  dom.wmFontSize.addEventListener('input', () => {
    state.watermark.fontSize = Number(dom.wmFontSize.value);
    syncUI();
    renderPreview();
  });

  dom.wmAngle.addEventListener('input', () => {
    state.watermark.angle = Number(dom.wmAngle.value);
    syncUI();
    renderPreview();
  });

  dom.wmDensity.addEventListener('input', () => {
    state.watermark.density = Number(dom.wmDensity.value);
    syncUI();
    renderPreview();
  });

  document.querySelectorAll('#wm-colors .swatch').forEach((swatch) => {
    swatch.addEventListener('click', () => {
      state.watermark.color = swatch.dataset.color;
      document.querySelectorAll('#wm-colors .swatch').forEach((s) =>
        s.classList.toggle('active', s === swatch)
      );
      renderPreview();
    });
  });

  // Visual protection controls
  dom.optGrayscale.addEventListener('change', () => {
    state.visual.grayscale = dom.optGrayscale.checked;
    renderPreview();
  });

  dom.optFooterStrip.addEventListener('change', () => {
    state.visual.footerStrip = dom.optFooterStrip.checked;
    renderPreview();
  });

  dom.optContrast.addEventListener('input', () => {
    state.visual.contrast = Number(dom.optContrast.value);
    syncUI();
    renderPreview();
  });

  // Export & Wipe
  dom.btnExportPdf.addEventListener('click', exportPdf);
  dom.btnExportJpg.addEventListener('click', () => exportImage('jpg'));
  dom.btnExportPng.addEventListener('click', () => exportImage('png'));
  dom.btnWipe.addEventListener('click', wipeAllMemory);

  if (dom.btnShare) {
    dom.btnShare.addEventListener('click', async () => {
      const shareData = {
        title: 'DNISeguro — Protege las copias de tu DNI',
        text: 'Herramienta 100 % local y gratuita para recortar, tapar datos y añadir marca de agua legal al DNI sin subirlo a ningún servidor:',
        url: 'https://dvigo.github.io/dniseguro/',
      };
      if (navigator.share) {
        try {
          await navigator.share(shareData);
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
          await navigator.clipboard.writeText(shareData.url);
          showToast('Enlace copiado al portapapeles para compartir.');
          return;
        } catch (_) {
          // Fall through to manual copy prompt
        }
      }
      window.prompt('Copia el enlace para compartir DNISeguro:', shareData.url);
    });
  }

  // Legal Guide Modal
  dom.btnGuide.addEventListener('click', () => dom.guideModal.showModal());
  dom.btnCloseGuide.addEventListener('click', () => dom.guideModal.close());
  dom.btnOkGuide.addEventListener('click', () => dom.guideModal.close());
  dom.guideModal.addEventListener('click', (evt) => {
    if (evt.target === dom.guideModal) {
      dom.guideModal.close();
    }
  });

  // Initial sync
  syncUI();
})();
