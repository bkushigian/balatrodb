/* The run summary: one run on a card, as a picture you can take somewhere.

   Drawn on a canvas rather than laid out in HTML, because the point is the
   PNG -- and a canvas is the one thing a browser will hand back as an image
   without a library. Everything it draws is same-origin (the atlases and the
   font come from assets/), so the canvas is never tainted and toBlob works.

   Loaded after balatro.js, whose formatting, names and sprite table it uses.
   RUN_REC is the dashboard page's own; it is read when a card is drawn, by
   which time that script has run. */

const SUM_W = 1200, SUM_H = 675, SUM_SCALE = 2, SUM_MAX = 3;

// The palette, as the stylesheet names it. Read once from :root so the card
// cannot drift from the page it was opened on.
const sumVar = name =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const SUM_CLS = {
  "sc-chips": "--chips", "sc-mult": "--mult", "sc-xmult": "--mult",
  "sc-money": "--money", "sc-level": "--green", "sc-hand": "--ink-dim",
  "sc-other": "--ink-dim",
};

// Atlases and seals, loaded once and kept.
const SUM_IMG = {};
const sumImage = src => SUM_IMG[src] || (SUM_IMG[src] = new Promise(res => {
  const im = new Image();
  im.onload = () => res(im);
  im.onerror = () => res(null);      // no art extracted: draw without it
  im.src = src;
}));

// fmt() escapes for innerHTML in the one case it returns raw log text; a
// canvas wants the text itself.
const sumPlain = s => String(s)
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'");

// What a record says on the card: its name, what was measured, the value as
// the game would write it, and the colour of that quantity.
function sumRecord(rec) {
  if (rec.kind === "run") {
    const [label, , cls, f] = RUN_REC[rec.subject] || [rec.subject, "", "sc-other", fmt];
    return { name: label, what: "this run holds the record",
             value: sumPlain(f(rec.value_txt)), cls };
  }
  const [, name, what] = RECORD_KIND[rec.kind] || ["sc-other", x => x, ""];
  return { name: name(rec.subject), what,
           value: recPre(rec) + sumPlain(recFmt(rec)(rec.value_txt)),
           cls: recCls(rec) };
}

// Stable across redraws and reopenings, so a choice can be remembered.
const sumRecId = rec => [rec.kind, rec.subject, rec.held ?? ""].join("|");

async function drawSummaryCard(canvas, d, chosen) {
  // The game's face has to be in before the first fillText, or the card is
  // drawn in the fallback and never redrawn.
  try { await document.fonts.load('32px "m6x11"'); } catch { /* fallback face */ }

  const r = d.run;
  const C = Object.fromEntries(["bg", "surface", "sunken", "ink", "ink-dim",
    "ink-mute", "mult", "chips", "money", "gold", "purple", "green", "blind"]
    .map(k => [k, sumVar("--" + k)]));
  const LIP = "#222b2c";
  const colour = cls => sumVar(SUM_CLS[cls] || "--ink-dim");

  canvas.width = SUM_W * SUM_SCALE;
  canvas.height = SUM_H * SUM_SCALE;
  const g = canvas.getContext("2d");
  g.scale(SUM_SCALE, SUM_SCALE);
  g.imageSmoothingEnabled = false;       // pixel art, and a pixel font
  g.textBaseline = "alphabetic";

  const font = px => `${px}px "m6x11", "Courier New", monospace`;
  const box = (x, y, w, h, rad, fill) => {
    g.beginPath();
    g.moveTo(x + rad, y);
    g.arcTo(x + w, y, x + w, y + h, rad);
    g.arcTo(x + w, y + h, x, y + h, rad);
    g.arcTo(x, y + h, x, y, rad);
    g.arcTo(x, y, x + w, y, rad);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  // The dashboard's embossed panel: the block, and a darker lip under it.
  const panel = (x, y, w, h, fill) => {
    box(x, y + 4, w, h, 8, LIP);
    box(x, y, w, h, 8, fill || C.surface);
  };
  // Shrinks to fit rather than overflowing: a score can be "7.68e18" or
  // "naneinf", a joker "Certificate of Authenticity".
  const text = (s, x, y, o) => {
    s = String(s);
    let px = o.px;
    g.font = font(px);
    while (o.max && px > 10 && g.measureText(s).width > o.max) g.font = font(--px);
    g.textAlign = o.align || "left";
    if (o.shadow) {
      g.fillStyle = "#1b2325";
      g.fillText(s, x + 2, y + 2);
    }
    g.fillStyle = o.fill || C.ink;
    g.fillText(s, x, y);
    return g.measureText(s).width;
  };
  const label = (s, x, y) => {
    g.save();
    if ("letterSpacing" in g) g.letterSpacing = "1.5px";
    text(s.toUpperCase(), x, y, { px: 15, fill: C["ink-mute"] });
    g.restore();
  };

  // One cell of an atlas, soul layer included (the Legendaries and Hologram
  // are a blank card without it).
  // The editions, as the page draws them: Negative from the recoloured
  // atlas, the other three as a sheen over the card.
  const SHEEN = {
    foil: [[0, "#2b6cff"], [.6, "#8fd8ff"], [1, "#2b6cff"]],
    holo: [[0, "#ff4fd8"], [.6, "#7a4bff"], [1, "#ff4fd8"]],
    polychrome: [[0, "#ff5c5c"], [.25, "#ffd84f"], [.5, "#63ff8f"],
                 [.75, "#4fd8ff"], [1, "#c06cff"]],
  };
  const art = async (key, x, y, w, edition) => {
    const s = SPR && SPR.sprites && SPR.sprites[key];
    const a = s && SPR.atlases[s.a];
    if (!a) return false;
    const ed = editionOf(edition);
    let im = await sumImage("assets/" + s.a);
    if (!im) return false;
    if (ed === "negative") {
      const neg = await negativeAtlas(s.a);
      if (neg) im = neg.canvas;
    }
    const h = w * a.ch / a.cw;
    for (const c of s.soul ? [s, s.soul] : [s]) {
      g.drawImage(im, c.x * a.cw, c.y * a.ch, a.cw, a.ch, x, y, w, h);
    }
    if (SHEEN[ed]) {
      g.save();
      // Clipped to the card's rounded outline, so the cell's transparent
      // corners stay transparent.
      g.beginPath();
      const rad = w * 0.08;
      g.moveTo(x + rad, y);
      g.arcTo(x + w, y, x + w, y + h, rad);
      g.arcTo(x + w, y + h, x, y + h, rad);
      g.arcTo(x, y + h, x, y, rad);
      g.arcTo(x, y, x + w, y, rad);
      g.clip();
      const grad = g.createLinearGradient(x, y + h, x + w, y);
      for (const [at, col] of SHEEN[ed]) grad.addColorStop(at, col);
      g.globalCompositeOperation = "screen";
      g.globalAlpha = 0.5;
      g.fillStyle = grad;
      g.fillRect(x, y, w, h);
      g.restore();
    }
    return true;
  };
  const pill = (s, right, y, fill, ink) => {
    g.font = font(17);
    const w = g.measureText(s).width + 30;
    box(right - w, y + 3, w, 30, 15, "rgba(0,0,0,.45)");
    box(right - w, y, w, 30, 15, fill);
    text(s, right - w / 2, y + 21, { px: 17, fill: ink, align: "center" });
    return w;
  };

  const M = 32, IN = SUM_W - 2 * M;
  g.fillStyle = C.bg;
  g.fillRect(0, 0, SUM_W, SUM_H);

  // ── the run: deck, stake, how it went ─────────────────────────────────
  let x = M;
  if (await art(r.deck_key, x, 24, 68)) x += 68 + 18;
  text(nameOf(r.deck_key, r.deck_name) || "Unknown deck", x, 66,
       { px: 42, shadow: true, max: 560 });
  let sx = x;
  if (r.stake_key) {
    if (await art(r.stake_key, sx, 82, 28)) sx += 28 + 8;
    sx += text(nameOf(r.stake_key), sx, 104, { px: 22, fill: C["ink-dim"] }) + 18;
  }
  if (r.seed) {
    text("seed " + r.seed, sx, 104,
         { px: 22, fill: r.seeded ? C.gold : C["ink-mute"] });
  }

  // Winning and ending are different facts, as on the run list.
  const pills = [];
  if (r.won) pills.push(["WON", C.gold, "#1b2223"]);
  if (r.went_endless) pills.push(["ENDLESS", C.purple, "#fff"]);
  if (!r.result) pills.push(["IN PROGRESS", C.green, "#12211d"]);
  else if (r.result === "died") pills.push(["DIED", C.blind, "#fff"]);
  else if (!r.won) pills.push([String(r.result).toUpperCase(), "#566264", C["ink-dim"]]);
  let px = SUM_W - M;
  for (const [s, fill, ink] of pills.reverse()) px -= pill(s, px, 30, fill, ink) + 8;
  if (r.started_ts) {
    text(new Date(r.started_ts * 1000).toLocaleDateString([],
           { year: "numeric", month: "short", day: "numeric" }),
         SUM_W - M, 104, { px: 20, fill: C["ink-mute"], align: "right" });
  }

  // ── the figures ───────────────────────────────────────────────────────
  const money = v => v === null || v === undefined ? "—" : "$" + fmt(v);
  const tiles = [
    ["Furthest ante", fmt(d.ante), "", C.gold],
    ["Best score", sumPlain(fmtScore(d.best_hand)), d.best_hand_name || "", C.mult],
    ["Most money", money(d.peak_money), "peak balance", C.money],
    ["Spent", money(d.spent), d.earned ? "of " + money(d.earned) + " earned" : "", C.money],
    ["Hands", fmt(d.hands_played), "played", C.chips],
    ["Rounds won", fmt(d.rounds_won), "", C.green],
  ];
  const GAP = 12, TW = (IN - GAP * (tiles.length - 1)) / tiles.length, TY = 136;
  tiles.forEach(([k, v, n, col], i) => {
    const tx = M + i * (TW + GAP);
    panel(tx, TY, TW, 116);
    label(k, tx + 14, TY + 28);
    text(v, tx + 14, TY + 72, { px: 40, fill: col, max: TW - 28 });
    if (n) text(n, tx + 14, TY + 98, { px: 16, fill: C["ink-dim"], max: TW - 28 });
  });

  // ── the records ───────────────────────────────────────────────────────
  const RY = 304, RH = 128;
  label(chosen.length === 1 ? "Record" : "Records", M, RY - 14);
  if (!chosen.length) {
    text((d.records || []).length ? "None chosen." : "This run set no records.",
         M, RY + 34, { px: 22, fill: C["ink-mute"] });
  }
  const RW = (IN - GAP * (SUM_MAX - 1)) / SUM_MAX;
  for (const [i, rec] of chosen.entries()) {
    const rx = M + i * (RW + GAP), v = sumRecord(rec);
    panel(rx, RY, RW, RH);
    let tx = rx + 16;
    if (rec.kind === "run") {
      // No card to draw for "most money", so the same badge the live panel
      // gives it: a glyph in the colour of the quantity.
      box(rx + 16, RY + 14, 74, 100, 8, C.sunken);
      text((RUN_REC[rec.subject] || [, "?"])[1], rx + 53, RY + 82,
           { px: 56, fill: colour(v.cls), align: "center" });
      tx += 74 + 16;
    } else {
      const key = rec.kind === "joker" ? rec.subject : planetOf(rec.subject);
      if (await art(key, rx + 16, RY + 14, 74)) {
        tx += 74 + 16;
        if (rec.held !== null && rec.held !== undefined) {
          const seal = await sumImage(
            `assets/hand_${rec.held ? "held" : "unheld"}.png`);
          if (seal) {
            g.save();
            g.imageSmoothingEnabled = true;    // the seal is not pixel art
            g.drawImage(seal, rx + 16 + 74 - 22, RY + 14 + 99 - 24, 30, 30);
            g.restore();
          }
        }
        // The contest seal, in the opposite corner as on the dashboard.
        // A ringed disc like the hand; both contests stack, the ∞ behind.
        const disc = (cx, cy, glyph, ring, px) => {
          g.beginPath(); g.arc(cx, cy, 15, 0, 2 * Math.PI);
          g.fillStyle = "#12171a"; g.fill();
          g.beginPath(); g.arc(cx, cy, 14, 0, 2 * Math.PI);
          g.fillStyle = ring; g.fill();
          g.beginPath(); g.arc(cx, cy, 11.6, 0, 2 * Math.PI);
          g.fillStyle = "rgba(32, 40, 42, .92)"; g.fill();
          text(glyph, cx, cy + px * .34, { px, fill: ring, align: "center" });
        };
        const cx = rx + 16 + 8, cy = RY + 14 + 99 - 6;
        const ALL = ["∞", "#b08fd0", 24], STD = ["8", C.gold, 20];
        if (rec.contest === "both") {
          disc(cx - 12, cy - 12, ...ALL);
          disc(cx, cy, ...STD);
        } else if (rec.contest === "all") disc(cx, cy, ...ALL);
        else if (rec.contest === "standard") disc(cx, cy, ...STD);
      }
    }
    const room = rx + RW - 16 - tx;
    text(v.name, tx, RY + 40, { px: 26, max: room });
    text(v.what, tx, RY + 62, { px: 16, fill: C["ink-mute"], max: room });
    text(v.value, tx, RY + 106, { px: 40, fill: colour(v.cls), max: room });
  }

  // ── the board it ended on ─────────────────────────────────────────────
  const JY = 480, board = d.board || [];
  if (board.length) {
    label(r.result ? "Final jokers" : "Jokers", M, JY - 14);
    // Fanned once there are more than fit side by side, as a full hand is.
    const JW = 72, step = Math.min(JW + 10,
      board.length > 1 ? (IN - JW) / (board.length - 1) : 0);
    for (const [i, { key, edition }] of board.entries()) {
      const jx = M + i * step;
      if (!(await art(key, jx, JY, JW, edition))) {
        box(jx, JY, JW, 96, 6, C.sunken);
        text(nameOf(key), jx + JW / 2, JY + 52,
             { px: 13, fill: C["ink-dim"], align: "center", max: JW - 8 });
      }
    }
  }

  // ── whose card this is ────────────────────────────────────────────────
  const by = SUM_H - 26;
  const w = text("Balatro", M, by, { px: 26, shadow: true });
  text("DB", M + w, by, { px: 26, fill: C.mult, shadow: true });
}

// ── the dialog around it ─────────────────────────────────────────────────

// Which records each run's card shows, kept for the page's lifetime so
// reopening a summary does not undo the choosing.
const SUM_PICKED = {};

async function openSummary(id) {
  const d = await fetch("/api/run_summary?id=" + encodeURIComponent(id))
    .then(r => r.json());
  if (!d.run) return;
  const dlg = $("#summary"), canvas = $("#sumcanvas");
  const recs = d.records || [];
  // The first three as the server orders them: the run's own records, then
  // jokers, then hands, biggest first within each.
  const picked = SUM_PICKED[id]
    || (SUM_PICKED[id] = new Set(recs.slice(0, SUM_MAX).map(sumRecId)));
  const chosen = () => recs.filter(x => picked.has(sumRecId(x)));

  const paint = () => drawSummaryCard(canvas, d, chosen());
  const options = () => {
    const full = picked.size >= SUM_MAX;
    $("#sumhint").textContent = !recs.length ? "This run set no records."
      : `Records on the card: ${picked.size} of up to ${SUM_MAX}`;
    $("#sumrecs").innerHTML = recs.map((rec, i) => {
      const v = sumRecord(rec), on = picked.has(sumRecId(rec));
      const pic = rec.kind === "run" ? ""
        : recordArt(rec, 26) || "";
      return `<button class="seg pixel-pill sumrec" data-i="${i}"
          aria-pressed="${on}"${!on && full ? " disabled" : ""}
          title="${esc(v.what)}">${pic}<span>${esc(v.name)}</span>${
          // A hand has three records and one Planet card between them, so
          // the button has to say which: score, level or times played.
          rec.kind === "run" ? "" : `<i>${esc(v.what)}</i>`}
          <b>${esc(v.value)}</b></button>`;
    }).join("");
  };
  $("#sumrecs").onclick = ev => {
    const b = ev.target.closest("button[data-i]");
    if (!b || b.disabled) return;
    const key = sumRecId(recs[+b.dataset.i]);
    if (picked.has(key)) picked.delete(key); else picked.add(key);
    options();
    paint();
  };

  const name = `balatro-${(d.run.deck_name || "run").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`
    + `-${d.run.seed || id}.png`;
  const blob = () => new Promise(res => canvas.toBlob(res, "image/png"));
  const say = (b, s) => {
    const was = b.textContent;
    b.textContent = s;
    setTimeout(() => { b.textContent = was; }, 1300);
  };
  $("#sumsave").onclick = async () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await blob());
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $("#sumcopy").onclick = async () => {
    try {
      // The promise form, so the write starts inside the click.
      await navigator.clipboard.write(
        [new ClipboardItem({ "image/png": blob() })]);
      say($("#sumcopy"), "Copied");
    } catch {
      say($("#sumcopy"), "Could not copy — save it instead");
    }
  };

  options();
  await paint();
  if (!dlg.open) dlg.showModal();
}
