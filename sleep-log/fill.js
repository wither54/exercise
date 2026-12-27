/* Draws logged data onto the original clinic PDFs.
   Coordinates were measured from the original files (PyMuPDF, top-left origin)
   and are converted to PDF space (bottom-left origin) here. */
(function (root) {
  const PAGE_H = 792;

  // ---- Sleep diary geometry (portrait page, landscape content) ----
  // Row edges along page x. Row 1 of each week is nearest the sample row.
  const WEEK_ROWS = [
    [236.6, 262.0, 287.4, 312.9, 338.3, 363.7, 389.2, 414.5],
    [420.3, 445.8, 471.2, 496.6, 522.1, 547.5, 572.9, 598.3],
  ];
  // Hour box edges along page y (top-left origin): Noon box starts at 620.1, 11AM box ends at 29.9.
  const HOUR_EDGES = [620.1, 595.6, 571.0, 546.25, 521.4, 496.9, 472.3, 447.8, 423.2,
    398.75, 374.3, 349.8, 325.2, 300.6, 276.1, 251.25, 226.5, 202.0, 177.4, 152.8,
    128.3, 103.6, 79.0, 54.5, 29.9];
  const COL_DATE = [785.8, 721.5], COL_DOW = [721.5, 679.9], COL_TYPE = [679.9, 620.1];
  const SHADE = [0.463, 0.471, 0.482]; // same gray as the form's own sample row
  const INSET = 0.6;

  function rowEdges(i) { // i = 0..13
    const w = WEEK_ROWS[i < 7 ? 0 : 1], k = i % 7;
    return [w[k], w[k + 1]];
  }
  // minute offset from noon (0..1440) -> page y (top-left origin)
  function yAt(min) {
    const h = Math.min(23, Math.floor(min / 60)), f = (min - h * 60) / 60;
    return HOUR_EDGES[h] + (HOUR_EDGES[h + 1] - HOUR_EDGES[h]) * f;
  }
  const P = (y) => PAGE_H - y;

  // Text rotated 90° so it reads the same way as the form's printed text.
  function textRot(page, L, font, str, size, xa, xb, ya, yb) {
    // ya/yb are top-left-origin y bounds of the cell (ya > yb), xa/xb row bounds
    const w = font.widthOfTextAtSize(str, size);
    const cap = font.heightAtSize(size, { descender: false }) * 0.72;
    const cx = (xa + xb) / 2, cy = P((ya + yb) / 2);
    page.drawText(str, { x: cx + cap / 2, y: cy - w / 2, size, font, rotate: L.degrees(90), color: L.rgb(0, 0, 0) });
  }

  const DOW = ['Sun.', 'Mon.', 'Tue.', 'Wed.', 'Thu.', 'Fri.', 'Sat.'];

  function rowDate(startISO, i) {
    const [y, m, d] = startISO.split('-').map(Number);
    return new Date(y, m - 1, d + i, 12);
  }

  async function fillDiary(L, bytes, state) {
    const doc = await L.PDFDocument.load(bytes);
    const page = doc.getPages()[0];
    const font = await doc.embedFont(L.StandardFonts.Helvetica);
    const shade = L.rgb(...SHADE);

    state.days.forEach((day, i) => {
      if (i > 13) return;
      const [xa, xb] = rowEdges(i);
      const dt = rowDate(state.start, i);
      const hasData = day.s.some(Boolean) || day.bed.length || day.marks.length || state.fillAllDates;
      if (!hasData) return;
      const dateStr = `${dt.getMonth() + 1}/${dt.getDate()}/${String(dt.getFullYear()).slice(2)}`;
      textRot(page, L, font, dateStr, 9.5, xa, xb, COL_DATE[0], COL_DATE[1]);
      textRot(page, L, font, DOW[dt.getDay()], 9.5, xa, xb, COL_DOW[0], COL_DOW[1]);
      if (day.type) textRot(page, L, font, day.type, day.type.length > 7 ? 8.5 : 9.5, xa, xb, COL_TYPE[0], COL_TYPE[1]);

      // shading, half-hour resolution
      for (let h = 0; h < 24; h++) {
        const a = day.s[h * 2], b = day.s[h * 2 + 1];
        if (!a && !b) continue;
        const top = HOUR_EDGES[h], bot = HOUR_EDGES[h + 1], mid = (top + bot) / 2;
        let y0, y1; // y0 > y1 (top-left origin)
        if (a && b) { y0 = top - INSET; y1 = bot + INSET; }
        else if (a) { y0 = top - INSET; y1 = mid; }
        else { y0 = mid; y1 = bot + INSET; }
        page.drawRectangle({ x: xa + INSET, y: P(y0), width: (xb - xa) - 2 * INSET, height: y0 - y1, color: shade });
      }

      // bed lines
      for (const m of day.bed) {
        // a bed line exactly on an hour edge would merge with the printed grid line,
        // so nudge it a hair into the earlier box where it stays visible
        let yy = yAt(m);
        const edge = HOUR_EDGES.find((e) => Math.abs(e - yy) < 2.5);
        if (edge !== undefined) yy = edge + 2.5;
        const y = P(yy);
        page.drawLine({ start: { x: xa + 4, y }, end: { x: xb - 4, y }, thickness: 1.3, color: L.rgb(0, 0, 0) });
      }

      // letters, grouped by hour box
      const byHour = {};
      for (const mk of day.marks) {
        const h = Math.floor(mk.m / 60);
        (byHour[h] = byHour[h] || []);
        if (!byHour[h].includes(mk.k)) byHour[h].push(mk.k);
      }
      for (const h in byHour) {
        const ks = byHour[h].sort((p, q) => 'CMEA'.indexOf(p) - 'CMEA'.indexOf(q));
        let top = HOUR_EDGES[h], bot = HOUR_EDGES[+h + 1];
        // keep letters clear of a bed line drawn in the same hour box
        const bl = day.bed.find((m) => Math.floor(m / 60) === +h);
        if (bl !== undefined) {
          const mid = (top + bot) / 2;
          if ((bl % 60) < 30) top = mid; else bot = mid;
        }
        const n = ks.length;
        const size = bl !== undefined ? 8.5 : n === 1 ? 10 : 9;
        if (n <= 2) {
          // stacked across the row, like the "C / M" in the form's sample
          const step = (xb - xa) / (n + 1);
          ks.forEach((k, j) => {
            const cx = xa + step * (j + 1);
            textRot(page, L, font, k, size, cx - step / 2, cx + step / 2, top, bot);
          });
        } else {
          const midY = (top + bot) / 2, midX = (xa + xb) / 2;
          ks.forEach((k, j) => {
            const c = j % 2, r = Math.floor(j / 2);
            const ya = c === 0 ? top : midY, yb = c === 0 ? midY : bot;
            const xa2 = r === 0 ? xa : midX, xb2 = r === 0 ? midX : xb;
            textRot(page, L, font, k, 7.5, xa2, xb2, ya, yb);
          });
        }
      }
    });
    return doc.save();
  }

  // ---- Epworth geometry ----
  const ESS_NUM_X = [417.15, 444.9, 472.65, 500.35];
  const ESS_ROW_TOP = [391.9, 421.1, 450.4, 479.7, 509.0, 538.4, 567.7, 597.0];

  async function fillEpworth(L, bytes, state) {
    const doc = await L.PDFDocument.load(bytes);
    const page = doc.getPages()[0];
    const font = await doc.embedFont(L.StandardFonts.Helvetica);
    if (state.name) page.drawText(state.name, { x: 393, y: P(84) + 1.5, size: 11, font, color: L.rgb(0, 0, 0) });
    state.ess.forEach((v, i) => {
      if (v === null || v === undefined) return;
      page.drawEllipse({ x: ESS_NUM_X[v], y: P(ESS_ROW_TOP[i] + 7.3), xScale: 8.5, yScale: 8.5, borderColor: L.rgb(0, 0, 0), borderWidth: 1.2 });
    });
    return doc.save();
  }

  async function merge(L, list) {
    const out = await L.PDFDocument.create();
    for (const b of list) {
      const d = await L.PDFDocument.load(b);
      const pages = await out.copyPages(d, d.getPageIndices());
      pages.forEach((p) => out.addPage(p));
    }
    return out.save();
  }

  const api = { fillDiary, fillEpworth, merge };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SleepPDF = api;
})(typeof self !== 'undefined' ? self : this);
