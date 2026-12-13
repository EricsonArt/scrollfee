/*
 * ScrollFee buddy for the web: the boy and his dumbbell, drawn as SVG.
 *
 * Faithful port of android/app/src/main/java/com/focusguard/ui/buddy/Buddy.kt
 * (BuddyScene, MeditatingBuddy, drawCharacter, drawFace, drawTear, drawStar, drawSparkle,
 * drawGoalItem for Goal.FITNESS). Same 0..100 unit space, colors, geometry and layer order.
 * No dependencies, no build step. Exposes window.Buddy.
 *
 *   Buddy.character(opts) -> '<svg>' string, one still frame of the character (viewBox 0 0 100 100)
 *   Buddy.dumbbell(opts)  -> '<svg>' string, one still frame of the dumbbell (viewBox -50 -50 100 100)
 *   Buddy.mount(el, opts) -> { setMood(h), jump(), destroy() }  animated, appended into el
 *
 * opts (all optional):
 *   h        mood -1..1 (1 = jumping for joy, 0.55 good, 0.2 idle, -0.35 meh, -1 crying). Default 1 (0.5 when meditating).
 *   level    1..7, default 6. 3+ star on shirt + red headband, 4+ medal, 6+ crown, arms get thicker per level.
 *   girl     false. true = long hair, side fringe, hair clip.
 *   skin     index into Buddy.SKIN_TONES (default 1, like the app) or a '#rrggbb' string.
 *   shirt    '#FF6B5A' (the fitness goal color).
 *   scene    mount only. true (default) = character + floating dumbbell + sparkles in a wide box
 *            (viewBox 0 0 100*aspect 100, layout of BuddyScene). false = character only (viewBox 0 0 100 100).
 *   meditate false. true = cross-legged pose of MeditatingBuddy, breathing every 8 s (always character only).
 *   aspect   scene width / height, default 1.7 (close to the home screen in the app).
 *   glow     true. Soft radial glow in the mood color behind the character.
 *   label    aria-label of the svg, default 'ScrollFee buddy'. '' = decorative (aria-hidden).
 *   t, blink still-frame functions only: loop phase 0..1 and eyelid 0..1 to draw. Default 0.
 *
 * The svg uses overflow:visible, like a Compose Canvas: hops and the crown can leave the box a little.
 */
(function (root) {
  'use strict';

  var PI = Math.PI;
  var TAU = 2 * PI;
  var INK = '#1E1E24';
  var BLUSH = '#FF7A8A';
  var TEAR = '#6EC3FF';
  var GOLD = '#F5B82E';
  var PANTS = '#3B4254';
  var HAIR = '#3A2A20';
  var SHOE = '#F4F4F5';
  var SOLE = '#BFC3CC';
  var FITNESS = '#FF6B5A';
  var WHITE = '#FFFFFF';
  var BLACK = '#000000';
  // GoalStore.SKIN_TONES
  var SKIN_TONES = ['#FFDDC6', '#F2C29B', '#C98E62', '#8D5A3B'];

  var uid = 0;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function n(v) { return Math.round(v * 100) / 100; }
  function a3(v) { return Math.round(v * 1000) / 1000; }

  // ── Easing and spring (Compose FastOutSlowInEasing, spring(dampingRatio, stiffness)) ──

  function cubicBezier(x1, y1, x2, y2) {
    function bx(t) { return ((1 - 3 * x2 + 3 * x1) * t + (3 * x2 - 6 * x1)) * t * t + 3 * x1 * t; }
    function by(t) { return ((1 - 3 * y2 + 3 * y1) * t + (3 * y2 - 6 * y1)) * t * t + 3 * y1 * t; }
    function dx(t) { return 3 * (1 - 3 * x2 + 3 * x1) * t * t + 2 * (3 * x2 - 6 * x1) * t + 3 * x1; }
    return function (x) {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      var t = x, i, d, e;
      for (i = 0; i < 8; i++) {
        e = bx(t) - x;
        if (Math.abs(e) < 1e-6) return by(t);
        d = dx(t);
        if (Math.abs(d) < 1e-6) break;
        t -= e / d;
      }
      var lo = 0, hi = 1;
      t = x;
      for (i = 0; i < 30; i++) {
        e = bx(t);
        if (Math.abs(e - x) < 1e-6) break;
        if (e < x) lo = t; else hi = t;
        t = (lo + hi) / 2;
      }
      return by(t);
    };
  }
  var fastOutSlowIn = cubicBezier(0.4, 0, 0.2, 1);

  // Animatable: tween(ms, FastOutSlowIn) 0 -> 1, then spring back to 0 (start velocity ~0, mass 1).
  // Returns null when the motion has settled.
  function tweenThenSpring(elapsedMs, tweenMs, damping, stiffness) {
    if (elapsedMs < tweenMs) return fastOutSlowIn(elapsedMs / tweenMs);
    var s = (elapsedMs - tweenMs) / 1000;
    var w0 = Math.sqrt(stiffness);
    var wd = w0 * Math.sqrt(1 - damping * damping);
    var env = Math.exp(-damping * w0 * s);
    if (env < 0.004) return null;
    return env * (Math.cos(wd * s) + (damping * w0 / wd) * Math.sin(wd * s));
  }

  // ── Colors (Compose lerp(Color, Color) interpolates in Oklab) ──

  function hexRgb(hex) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.substr(0, 2), 16) / 255, parseInt(h.substr(2, 2), 16) / 255, parseInt(h.substr(4, 2), 16) / 255];
  }
  function rgbHex(c) {
    var s = '#';
    for (var i = 0; i < 3; i++) {
      var v = Math.round(clamp(c[i], 0, 1) * 255);
      s += (v < 16 ? '0' : '') + v.toString(16);
    }
    return s.toUpperCase();
  }
  function toLin(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function fromLin(c) { return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(Math.max(c, 0), 1 / 2.4) - 0.055; }
  function toOklab(c) {
    var r = toLin(c[0]), g = toLin(c[1]), b = toLin(c[2]);
    var l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    var m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    var s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    ];
  }
  function fromOklab(c) {
    var l = c[0] + 0.3963377774 * c[1] + 0.2158037573 * c[2];
    var m = c[0] - 0.1055613458 * c[1] - 0.0638541728 * c[2];
    var s = c[0] - 0.0894841775 * c[1] - 1.2914855480 * c[2];
    l = l * l * l; m = m * m * m; s = s * s * s;
    return [
      fromLin(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      fromLin(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      fromLin(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)
    ];
  }
  var colorCache = {};
  function lerpColor(a, b, f) {
    f = Math.round(clamp(f, 0, 1) * 1000) / 1000;
    if (f === 0) return a;
    var key = a + b + f;
    var hit = colorCache[key];
    if (hit) return hit;
    var A = toOklab(hexRgb(a)), B = toOklab(hexRgb(b));
    return (colorCache[key] = rgbHex(fromOklab([A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f, A[2] + (B[2] - A[2]) * f])));
  }
  function desaturate(hex, amount) {
    if (amount <= 0) return hex;
    var c = hexRgb(hex);
    var g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    return lerpColor(hex, rgbHex([g, g, g]), amount);
  }
  function moodGlow(h) {
    if (h > 0.7) return '#34C374';
    if (h > 0.1) return '#8FA3FF';
    if (h > -0.6) return '#E9963A';
    return '#6D7B91';
  }

  // ── SVG primitives (Compose DrawScope calls) ──

  function fo(a) { return a == null || a >= 1 ? '' : ' fill-opacity="' + a3(Math.max(a, 0)) + '"'; }
  function so(a) { return a == null || a >= 1 ? '' : ' stroke-opacity="' + a3(Math.max(a, 0)) + '"'; }
  function circle(cx, cy, r, fill, a) {
    return '<circle cx="' + n(cx) + '" cy="' + n(cy) + '" r="' + n(r) + '" fill="' + fill + '"' + fo(a) + '/>';
  }
  function ring(cx, cy, r, stroke, sw, a) {
    return '<circle cx="' + n(cx) + '" cy="' + n(cy) + '" r="' + n(r) + '" fill="none" stroke="' + stroke + '" stroke-width="' + n(sw) + '"' + so(a) + '/>';
  }
  // drawOval(topLeft, size)
  function oval(x, y, w, h, fill, a) {
    return '<ellipse cx="' + n(x + w / 2) + '" cy="' + n(y + h / 2) + '" rx="' + n(w / 2) + '" ry="' + n(h / 2) + '" fill="' + fill + '"' + fo(a) + '/>';
  }
  function rect(x, y, w, h, fill) {
    return '<rect x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(h) + '" fill="' + fill + '"/>';
  }
  function rrect(x, y, w, h, r, fill) {
    return '<rect x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(h) + '" rx="' + n(r) + '" fill="' + fill + '"/>';
  }
  function rrectStroke(x, y, w, h, r, stroke, sw, a) {
    return '<rect x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(h) + '" rx="' + n(r) + '" fill="none" stroke="' + stroke + '" stroke-width="' + n(sw) + '"' + so(a) + '/>';
  }
  function line(x1, y1, x2, y2, stroke, sw, round, a) {
    return '<line x1="' + n(x1) + '" y1="' + n(y1) + '" x2="' + n(x2) + '" y2="' + n(y2) + '" stroke="' + stroke + '" stroke-width="' + n(sw) + '"' +
      (round ? ' stroke-linecap="round"' : '') + so(a) + '/>';
  }
  function path(d, fill, a) { return '<path d="' + d + '" fill="' + fill + '"' + fo(a) + '/>'; }
  function strokePath(d, stroke, sw) {
    return '<path d="' + d + '" fill="none" stroke="' + stroke + '" stroke-width="' + n(sw) + '" stroke-linecap="round"/>';
  }
  function M(x, y) { return 'M' + n(x) + ' ' + n(y); }
  function L(x, y) { return 'L' + n(x) + ' ' + n(y); }
  function Q(cx, cy, x, y) { return 'Q' + n(cx) + ' ' + n(cy) + ' ' + n(x) + ' ' + n(y); }
  // drawArc(useCenter = true) inside the oval (x, y, w, h). Angles in degrees, clockwise from 3 o'clock.
  function arcWedge(x, y, w, h, startDeg, sweepDeg, fill) {
    var cx = x + w / 2, cy = y + h / 2, rx = w / 2, ry = h / 2;
    var a0 = startDeg * PI / 180, a1 = (startDeg + sweepDeg) * PI / 180;
    return path(M(cx, cy) + L(cx + rx * Math.cos(a0), cy + ry * Math.sin(a0)) +
      'A' + n(rx) + ' ' + n(ry) + ' 0 ' + (sweepDeg > 180 ? 1 : 0) + ' 1 ' +
      n(cx + rx * Math.cos(a1)) + ' ' + n(cy + ry * Math.sin(a1)) + 'Z', fill);
  }

  // ── Small shapes ──

  function tear(cx, cy, r, color, a) {
    return path(M(cx, cy - r * 1.8) + Q(cx + r * 1.1, cy - r * 0.2, cx, cy + r) + Q(cx - r * 1.1, cy - r * 0.2, cx, cy - r * 1.8) + 'Z', color, a);
  }
  function star(cx, cy, r, color, a) {
    var d = '';
    for (var i = 0; i < 10; i++) {
      var ang = -PI / 2 + i * PI / 5;
      var rr = i % 2 === 0 ? r : r * 0.45;
      d += (i === 0 ? M : L)(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr);
    }
    return path(d + 'Z', color, a);
  }
  function sparkle(cx, cy, r, color, a) {
    return path(M(cx, cy - r) + Q(cx, cy, cx + r, cy) + Q(cx, cy, cx, cy + r) + Q(cx, cy, cx - r, cy) + Q(cx, cy, cx, cy - r) + 'Z', color, a);
  }

  // drawFace: eyes, brows, cheeks, mouth, tears or sweat. r = head radius.
  function face(cx, cy, r, h, blink, t, cheeks, calm) {
    var s = '', ex = r * 0.38, ey = cy - r * 0.05, i, side;
    for (i = 0; i < 2; i++) {
      side = i ? 1 : -1;
      var x = cx + side * ex, y = ey;
      if (calm) {
        s += strokePath(M(x - r * 0.13, y) + Q(x, y + r * 0.11, x + r * 0.13, y), INK, r * 0.06);
      } else if (h > 0.85) {
        s += strokePath(M(x - r * 0.13, y + r * 0.04) + Q(x, y - r * 0.16, x + r * 0.13, y + r * 0.04), INK, r * 0.07);
      } else {
        var ew = r * 0.11;
        var eh = r * (h < -0.5 ? 0.11 : 0.15) * (1 - blink * 0.92);
        s += oval(x - ew, y - eh, ew * 2, eh * 2, INK);
        if (blink < 0.5) s += circle(x + ew * 0.35, y - eh * 0.4, r * 0.035, WHITE);
      }
      if (h < 0.1) {
        var worry = clamp(0.1 - h, 0, 1.1);
        s += line(cx + side * r * 0.2, ey - r * (0.26 + 0.08 * worry), cx + side * r * 0.55, ey - r * (0.25 - 0.04 * worry), INK, r * 0.05, true, 0.8);
      }
    }
    if (cheeks) {
      var ca = 0.15 + 0.35 * Math.max(h, 0);
      s += circle(cx - r * 0.62, cy + r * 0.22, r * 0.14, BLUSH, ca) + circle(cx + r * 0.62, cy + r * 0.22, r * 0.14, BLUSH, ca);
    }
    var my = cy + r * 0.33, mw = r * (0.2 + 0.06 * Math.abs(h));
    if (h > 0.85) {
      s += path(M(cx - mw, my - r * 0.02) + Q(cx, my + r * 0.42, cx + mw, my - r * 0.02) + 'Z', '#7A2E3A');
      s += circle(cx, my + r * 0.15, r * 0.09, '#FF8A9B');
    } else {
      var curve = h * r * 0.22;
      s += strokePath(M(cx - mw, my - curve * 0.3) + Q(cx, my + curve, cx + mw, my - curve * 0.3), INK, r * 0.065);
    }
    if (h < -0.6) {
      var fall = (t * 2) % 1;
      for (i = 0; i < 2; i++) {
        side = i ? 1 : -1;
        s += tear(cx + side * ex, ey + r * 0.18 + fall * r * 0.6, r * 0.1, TEAR, 1 - fall * 0.8);
      }
    } else if (h < -0.1) {
      var swing = Math.sin(t * TAU * 2) * r * 0.03;
      s += tear(cx + r * 0.78, cy - r * 0.45 + swing, r * 0.09, TEAR, 0.85);
    }
    return s;
  }

  // ── Character (drawCharacter), split into layers so the animation only rebuilds what moves ──

  var HEAD_R = 19;
  function slumpOf(h) { return h < 0 ? -h * 2.5 : 0; }
  function headY(h) { return 28 + slumpOf(h) * 1.3; }
  function armWidth(c) { return 6.2 + clamp(c.level - 1, 0, 6) * 0.75; } // the dumbbell goal is always set
  function shirtOf(c, h) { return desaturate(c.shirt, h < 0 ? -h * 0.35 : 0); }

  // Shadow, legs and shoes.
  function partBack(c) {
    var s = c.meditate ? oval(22, 87, 56, 6, BLACK, 0.14) : oval(33, 94, 34, 5, BLACK, 0.14);
    if (!c.meditate) {
      for (var i = 0; i < 2; i++) {
        var side = i ? 1 : -1;
        s += rrect(50 + side * 5.5 - 4, 72, 8, 20, 4, PANTS);
        s += oval(50 + side * 6.5 - 6, 89.5, 12, 6, SHOE);
        s += oval(50 + side * 6.5 - 6, 93, 12, 2.5, SOLE);
      }
    }
    return s;
  }

  // Arms: raised and waving on a great day, hanging on a bad one.
  function partArms(c, h, t) {
    if (c.meditate) return '';
    var s = '', skin = c.skin, shirt = shirtOf(c, h), slump = slumpOf(h), armW = armWidth(c);
    var up = clamp((h - 0.6) / 0.4, 0, 1);
    for (var i = 0; i < 2; i++) {
      var side = i ? 1 : -1;
      var sx = 50 + side * 13, sy = 53 + slump;
      var wave = Math.sin(t * TAU * 4 + (side < 0 ? 0 : PI)) * 2.5 * up;
      var dx = 50 + side * (17.5 + 2.5 * Math.max(h, 0)), dy = 76 + slump;
      var rx = 50 + side * 27, ry = 29 + wave;
      var hx = dx + (rx - dx) * up, hy = dy + (ry - dy) * up;
      var ex = sx + (hx - sx) * 0.42, ey = sy + (hy - sy) * 0.42;
      s += line(sx, sy, hx, hy, skin, armW, true);
      s += line(sx, sy, ex, ey, shirt, armW + 2.2, true);
      s += circle(hx, hy, armW * 0.62, skin);
    }
    return s;
  }

  // Torso, neckline, level rewards, and the meditation arms + crossed legs.
  function partTorso(c, h) {
    var skin = c.skin, shirt = shirtOf(c, h), slump = slumpOf(h), tt = 47 + slump, s = '';
    s += rrect(36, tt, 28, 29 - slump, 9, shirt);
    s += rrectStroke(36, tt, 28, 29 - slump, 9, BLACK, 0.9, 0.16);
    s += arcWedge(44, tt - 4, 12, 8, 20, 140, skin);
    if (c.level >= 3) s += star(42.5, tt + 8, 2.6, WHITE, 0.9);
    if (c.level >= 4) {
      s += line(46, tt + 1, 50, tt + 9, '#4C7DFF', 1.6, false);
      s += line(54, tt + 1, 50, tt + 9, '#FF5C8A', 1.6, false);
      s += circle(50, tt + 11.5, 3.3, GOLD);
      s += circle(50, tt + 11.5, 1.6, '#FFE08A');
    }
    if (c.meditate) {
      var armW = armWidth(c), knees = [], i;
      for (i = 0; i < 2; i++) {
        var side = i ? 1 : -1;
        var sx = 50 + side * 13, sy = 53, ex = 50 + side * 20, ey = 66, hx = 50 + side * 23.5, hy = 77;
        s += line(sx, sy, ex, ey, skin, armW, true);
        s += line(ex, ey, hx, hy, skin, armW, true);
        s += line(sx, sy, sx + (ex - sx) * 0.6, sy + (ey - sy) * 0.6, shirt, armW + 2.2, true);
        knees.push([hx, hy]);
      }
      s += line(27, 79, 63, 85.5, lerpColor(PANTS, BLACK, 0.18), 11, true);
      s += line(64, 86, 70, 86.5, SHOE, 6, true);
      s += line(73, 79, 37, 85.5, PANTS, 11, true);
      s += line(36, 86, 30, 86.5, SHOE, 6, true);
      for (i = 0; i < 2; i++) {
        s += circle(knees[i][0], knees[i][1], armW * 0.62, skin);
        s += ring(knees[i][0], knees[i][1], 1.5, INK, 0.8, 0.35);
      }
    }
    return s;
  }

  // Head tilt: sways gently, hangs to the side when sad. rotate(deg, pivot) at the chin.
  function headTransform(h, t) {
    var tilt = h < -0.2 ? (-h - 0.2) * 8 : Math.sin(t * TAU) * 2;
    return 'rotate(' + a3(tilt) + ' 50 ' + n(headY(h) + HEAD_R) + ')';
  }

  // Hair, face disc, ears, clipped fringe, hair clip, headband.
  function partHead(c, h, id) {
    var x = 50, y = headY(h), r = HEAD_R, skin = c.skin, s = '';
    var clip = id + 'head';
    if (c.girl) s += rrect(x - r - 3.5, y - r * 0.55, 2 * r + 7, r * 1.95, r * 0.9, HAIR);
    s += oval(x - r - 1.6, y - r - 3.2, 2 * r + 3.2, r * 1.25, HAIR);
    s += circle(x, y, r, skin);
    s += ring(x, y, r, BLACK, 0.9, 0.16);
    s += circle(x - r + 0.3, y + 2, 3.4, skin);
    s += circle(x + r - 0.3, y + 2, 3.4, skin);
    s += '<clipPath id="' + clip + '"><circle cx="' + n(x) + '" cy="' + n(y) + '" r="' + r + '"/></clipPath>';
    s += '<g clip-path="url(#' + clip + ')">';
    s += rect(x - r, y - r - 1, 2 * r, r * 0.62, HAIR);
    if (c.girl) {
      s += oval(x - r * 1.05, y - r * 0.75, r * 1.25, r * 0.8, HAIR);
      s += oval(x + r * 0.05, y - r * 0.8, r * 1.1, r * 0.55, HAIR);
      s += rect(x - r, y - r * 0.4, r * 0.22, r * 1.3, HAIR);
      s += rect(x + r * 0.78, y - r * 0.4, r * 0.22, r * 1.3, HAIR);
    } else {
      var fringe = [[-0.62, 0.32], [-0.2, 0.36], [0.25, 0.34], [0.66, 0.3]];
      for (var i = 0; i < fringe.length; i++) s += circle(x + r * fringe[i][0], y - r * 0.42, r * fringe[i][1], HAIR);
    }
    s += '</g>';
    if (c.girl) {
      s += circle(x + r * 0.62, y - r * 0.62, 2.6, shirtOf(c, h));
      s += circle(x + r * 0.55, y - r * 0.7, 0.9, WHITE, 0.55);
    }
    if (c.level >= 3) s += '<g clip-path="url(#' + clip + ')">' + rect(x - r, y - r * 0.5, 2 * r, 3.2, FITNESS) + '</g>';
    return s;
  }

  function partFace(c, h, blink, t) {
    return face(50, headY(h) + HEAD_R * 0.12, HEAD_R, h, blink, t, true, c.meditate);
  }

  // Crown (level 6+).
  function partTop(c, h) {
    if (c.level < 6) return '';
    var x = 50, cy = headY(h) - HEAD_R - 2;
    return path(M(x - 8, cy + 2) + L(x - 8, cy - 4) + L(x - 4, cy - 1) + L(x, cy - 6) + L(x + 4, cy - 1) + L(x + 8, cy - 4) + L(x + 8, cy + 2) + 'Z', GOLD);
  }

  // ── Dumbbell (drawGoalItem FITNESS), drawn around (0, 0), sz = side of its square ──

  function itemBody(sz, h) {
    var desat = h < 0 ? -h * 0.45 : 0;
    var base = desaturate(FITNESS, desat);
    var dark = lerpColor(base, BLACK, 0.25);
    var s = '';
    for (var i = 0; i < 2; i++) {
      var side = i ? 1 : -1;
      s += rrect(side * sz * 0.4 - sz * 0.1, -sz * 0.36, sz * 0.2, sz * 0.72, sz * 0.07, dark);
      s += rrect(side * sz * 0.27 - sz * 0.06, -sz * 0.27, sz * 0.12, sz * 0.54, sz * 0.05, base);
    }
    s += rrect(-sz * 0.21, -sz * 0.18, sz * 0.42, sz * 0.36, sz * 0.16, desaturate('#D9DDE4', desat));
    return s;
  }
  function itemFace(sz, h, blink, t) { return face(0, sz * 0.01, sz * 0.27, h, blink, t, true, false); }

  // Gold sparkles around the scene on a great day. T = loop count without wrapping, so the ring never jumps.
  function sparkles(cx, h, t, T) {
    if (h <= 0.75) return '';
    var a = clamp((h - 0.75) / 0.25, 0, 1), s = '';
    for (var i = 0; i < 7; i++) {
      var ang = (i / 7) * TAU + T * 0.6;
      var rr = 100 * (0.36 + 0.05 * Math.sin(t * TAU * 2 + i));
      var tw = 0.5 + 0.5 * Math.sin(t * TAU * 3 + i * 1.7);
      s += sparkle(cx + Math.cos(ang) * rr * 1.25, 50 + Math.sin(ang) * rr * 0.85, 2.2 + 2.5 * tw, GOLD, a * (0.35 + 0.65 * tw));
    }
    return s;
  }

  // ── Layout and motion (BuddyScene / MeditatingBuddy with height = 100 units) ──

  function config(opts) {
    opts = opts || {};
    var skin = opts.skin == null ? 1 : opts.skin;
    if (typeof skin === 'number') skin = SKIN_TONES[clamp(Math.round(skin), 0, SKIN_TONES.length - 1)];
    var meditate = !!opts.meditate;
    var scene = opts.scene !== false && !meditate;
    var W = scene ? 100 * (opts.aspect > 0 ? +opts.aspect : 1.7) : 100;
    return {
      h: clamp(opts.h == null ? (meditate ? 0.5 : 1) : +opts.h, -1, 1),
      level: opts.level == null ? 6 : Math.round(+opts.level),
      girl: !!opts.girl,
      skin: skin,
      shirt: opts.shirt || FITNESS,
      meditate: meditate,
      scene: scene,
      glow: opts.glow !== false,
      label: opts.label == null ? 'ScrollFee buddy' : String(opts.label),
      W: W,
      cx: W / 2,
      itemSize: Math.min(W * 0.2, 27),
      t: +opts.t || 0,
      blink: +opts.blink || 0
    };
  }

  // st: { h, t (0..1 loop), T (loops, unwrapped), blink, jump, itemJump, breath }
  function charTransform(c, st) {
    var jumpY = -st.jump * 16;
    if (c.meditate) {
      var k = 1 + st.breath * 0.035;
      return 'translate(0 ' + n(-st.breath * 2.5 + jumpY) + ') translate(50 88) scale(' + Math.round(k * 1e4) / 1e4 + ') translate(-50 -88)';
    }
    var bob = Math.sin(st.t * TAU * 2) * 1.2;
    var hop = st.h > 0.85 ? -Math.abs(Math.sin(st.t * TAU * 2)) * 3.5 : 0;
    if (c.scene) return 'translate(' + n(c.cx - 50 * 0.86) + ' ' + n(7 + bob + hop + jumpY) + ') scale(0.86)';
    return 'translate(0 ' + n(bob + hop + jumpY) + ')';
  }
  function itemCenter(c, st) {
    var h = st.h, t = st.t;
    var float = Math.sin(t * TAU) * 2.6;
    var happyHop = h > 0.85 ? -Math.abs(Math.sin(t * 2 * TAU)) * 4 : 0;
    var droop = h < 0 ? -h * 6 : 0;
    var tap = -st.itemJump * 14;
    return [c.cx + 0.33 * c.W, 55 + float + happyHop + droop + tap];
  }
  function itemTransform(c, st, p) {
    var tilt = st.h < 0 ? st.h * 14 : Math.sin(st.t * TAU) * 5;
    return 'translate(' + n(p[0]) + ' ' + n(p[1]) + ') rotate(' + a3(tilt) + ')';
  }

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }
  function svgOpen(viewBox, label, extraStyle) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + viewBox + '" width="100%" height="100%" preserveAspectRatio="xMidYMid meet"' +
      ' style="display:block;overflow:visible' + (extraStyle || '') + '"' +
      (label ? ' role="img" aria-label="' + esc(label) + '"' : ' aria-hidden="true"') + ' focusable="false">';
  }
  // Android draws gradients with premultiplied interpolation, so fading to Color.Transparent keeps the hue:
  // in SVG that is the same color fading to opacity 0 (fading to black here would leave a grey rim).
  function glowMarkup(id, cx, h) {
    var g = moodGlow(h);
    return '<defs><radialGradient id="' + id + 'glow" gradientUnits="userSpaceOnUse" cx="' + n(cx) + '" cy="55" r="50">' +
      '<stop offset="0" stop-color="' + g + '" stop-opacity="0.22"/>' +
      '<stop offset="1" stop-color="' + g + '" stop-opacity="0"/></radialGradient></defs>' +
      '<circle cx="' + n(cx) + '" cy="55" r="50" fill="url(#' + id + 'glow)"/>';
  }

  // Whole picture as markup; every moving layer is a <g data-b="..."> so mount() can update it alone.
  function build(c, st, id, extraStyle) {
    var h = st.h;
    var s = svgOpen('0 0 ' + n(c.W) + ' 100', c.label, extraStyle);
    if (c.glow) s += glowMarkup(id, c.cx, h);
    if (c.scene) s += '<g data-b="spark">' + sparkles(c.cx, h, st.t, st.T) + '</g>';
    s += '<g data-b="char" transform="' + charTransform(c, st) + '">' +
      '<g data-b="back">' + partBack(c) + '</g>' +
      '<g data-b="arms">' + partArms(c, h, st.t) + '</g>' +
      '<g data-b="torso">' + partTorso(c, h) + '</g>' +
      '<g data-b="head" transform="' + headTransform(h, st.t) + '">' +
      '<g data-b="headS">' + partHead(c, h, id) + '</g>' +
      '<g data-b="face">' + partFace(c, h, st.blink, st.t) + '</g>' +
      '<g data-b="top">' + partTop(c, h) + '</g>' +
      '</g></g>';
    if (c.scene) {
      var p = itemCenter(c, st);
      s += '<g data-b="item" transform="' + itemTransform(c, st, p) + '">' +
        '<g data-b="itemS">' + itemBody(c.itemSize, h) + '</g>' +
        '<g data-b="itemF">' + itemFace(c.itemSize, h, st.blink, st.t) + '</g></g>';
    }
    return s + '</svg>';
  }

  // ── Public API ──

  function character(opts) {
    var o = {};
    for (var k in opts) if (Object.prototype.hasOwnProperty.call(opts, k)) o[k] = opts[k];
    o.scene = false;
    var c = config(o);
    return build(c, { h: c.h, t: c.t, T: c.t, blink: c.blink, jump: 0, itemJump: 0, breath: 0 }, 'bd' + (++uid) + '-');
  }

  function dumbbell(opts) {
    opts = opts || {};
    var h = clamp(opts.h == null ? 1 : +opts.h, -1, 1), sz = 92;
    var label = opts.label == null ? 'Dumbbell buddy' : String(opts.label);
    return svgOpen('-50 -50 100 100', label) + itemBody(sz, h) + itemFace(sz, h, +opts.blink || 0, +opts.t || 0) + '</svg>';
  }

  function mount(el, opts) {
    var c = config(opts);
    var id = 'bd' + (++uid) + '-';
    var win = root;
    var now0 = win.performance ? performance.now() : Date.now();
    var reduced = !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var still = { h: c.h, t: 0, T: 0, blink: 0, jump: 0, itemJump: 0, breath: 0 };

    el.insertAdjacentHTML('beforeend', build(c, still, id, ';cursor:pointer;-webkit-tap-highlight-color:transparent'));
    var svg = el.lastElementChild;
    var refs = {};
    var keys = ['spark', 'char', 'back', 'arms', 'torso', 'head', 'headS', 'face', 'top', 'item', 'itemS', 'itemF'];
    for (var i = 0; i < keys.length; i++) refs[keys[i]] = svg.querySelector('[data-b="' + keys[i] + '"]');
    var glowStops = svg.querySelectorAll('stop');
    var last = {};
    function put(k, html) { if (last[k] !== html) { last[k] = html; refs[k].innerHTML = html; } }
    function tf(k, v) { if (last[k + '@'] !== v) { last[k + '@'] = v; refs[k].setAttribute('transform', v); } }

    var hNow = c.h, tween = null, lastH = null, lastGlow = moodGlow(c.h);
    var blinkStart = -1, nextBlink = now0 + 2200 + Math.random() * 3000;
    var jumpStart = -1, itemJumpStart = -1;
    var itemPos = c.scene ? itemCenter(c, still) : [0, 0];
    var raf = 0, visible = true, destroyed = false;

    function moodAt(now) {
      if (tween) {
        var e = (now - tween.start) / 900;
        if (e >= 1) { hNow = tween.to; tween = null; } else hNow = tween.from + (tween.to - tween.from) * fastOutSlowIn(e);
      }
      return hNow;
    }
    function blinkAt(now) {
      if (c.meditate) return 0;
      if (blinkStart < 0 && now >= nextBlink) blinkStart = now;
      if (blinkStart < 0) return 0;
      var e = now - blinkStart;
      if (e < 70) return fastOutSlowIn(e / 70);
      if (e < 180) return 1 - fastOutSlowIn((e - 70) / 110);
      blinkStart = -1;
      nextBlink = now + 2200 + Math.random() * 3000;
      return 0;
    }
    function springAt(now, startAt, tweenMs, damping, stiffness) {
      if (startAt < 0) return null;
      return tweenThenSpring(now - startAt, tweenMs, damping, stiffness);
    }

    function draw(now) {
      var h = moodAt(now), st;
      if (reduced) {
        st = still;
        st.h = h;
      } else {
        var e = now - now0;
        var period = c.meditate ? 7000 : 4000;
        var cyc = (e % 8000) / 8000;
        var tri = cyc < 0.5 ? cyc * 2 : (1 - cyc) * 2;
        var j = springAt(now, jumpStart, 190, 0.4, 260);
        if (j === null) jumpStart = -1;
        var ij = springAt(now, itemJumpStart, 170, 0.35, 300);
        if (ij === null) itemJumpStart = -1;
        st = {
          h: h,
          t: (e % period) / period,
          T: e / 4000,
          blink: blinkAt(now),
          jump: j || 0,
          itemJump: ij || 0,
          breath: c.meditate ? (1 - Math.cos(PI * tri)) / 2 : 0
        };
      }
      if (h !== lastH) {
        lastH = h;
        put('back', partBack(c));
        put('torso', partTorso(c, h));
        put('headS', partHead(c, h, id));
        put('top', partTop(c, h));
        if (c.scene) put('itemS', itemBody(c.itemSize, h));
        var g = moodGlow(h);
        if (g !== lastGlow) {
          lastGlow = g;
          for (var s = 0; s < glowStops.length; s++) glowStops[s].setAttribute('stop-color', g);
        }
      }
      put('arms', partArms(c, h, st.t));
      put('face', partFace(c, h, st.blink, st.t));
      tf('char', charTransform(c, st));
      tf('head', headTransform(h, st.t));
      if (c.scene) {
        put('spark', sparkles(c.cx, h, st.t, st.T));
        put('itemF', itemFace(c.itemSize, h, st.blink, st.t));
        itemPos = itemCenter(c, st);
        tf('item', itemTransform(c, st, itemPos));
      }
    }

    function frame(now) {
      raf = 0;
      if (!running()) return;
      draw(now);
      raf = win.requestAnimationFrame(frame);
    }
    function running() { return !destroyed && !reduced && visible && !(win.document && document.hidden); }
    function update() {
      if (running()) { if (!raf) raf = win.requestAnimationFrame(frame); } else if (raf) { win.cancelAnimationFrame(raf); raf = 0; }
    }

    // Tap on the dumbbell = it hops; tap on the character = he jumps (same hit boxes as BuddyScene).
    function onClick(ev) {
      var m = svg.getScreenCTM && svg.getScreenCTM();
      if (!m) return;
      var pt = svg.createSVGPoint();
      pt.x = ev.clientX; pt.y = ev.clientY;
      pt = pt.matrixTransform(m.inverse());
      if (c.scene) {
        var half = c.itemSize / 2 + 3;
        if (Math.abs(pt.x - itemPos[0]) <= half && Math.abs(pt.y - itemPos[1]) <= half) {
          if (!reduced) { itemJumpStart = performance.now(); update(); }
          return;
        }
      }
      var s = c.scene ? 0.86 : 1, top = c.scene ? 7 : 0;
      if (pt.x >= c.cx - 22 * s - 5 && pt.x <= c.cx + 22 * s + 5 && pt.y >= top - 5 && pt.y <= top + 96 * s + 5) api.jump();
    }
    svg.addEventListener('click', onClick);

    var io = null;
    if ('IntersectionObserver' in win) {
      io = new win.IntersectionObserver(function (entries) {
        visible = entries[entries.length - 1].isIntersecting;
        update();
      });
      io.observe(el);
    }
    document.addEventListener('visibilitychange', update);

    var api = {
      /** Tween to a new mood over 900 ms (FastOutSlowIn), like animateFloatAsState in the app. */
      setMood: function (h) {
        h = clamp(+h, -1, 1);
        var now = performance.now();
        if (reduced) { tween = null; hNow = h; draw(now); return; }
        tween = { from: moodAt(now), to: h, start: now };
        update();
      },
      /** Spring-like hop (tween 190 ms up, spring dampingRatio 0.4 / stiffness 260 down). */
      jump: function () {
        if (reduced || destroyed) return;
        jumpStart = performance.now();
        update();
      },
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        if (raf) win.cancelAnimationFrame(raf);
        raf = 0;
        if (io) io.disconnect();
        document.removeEventListener('visibilitychange', update);
        svg.removeEventListener('click', onClick);
        if (svg.parentNode) svg.parentNode.removeChild(svg);
      }
    };

    draw(now0);
    update();
    return api;
  }

  root.Buddy = {
    character: character,
    dumbbell: dumbbell,
    mount: mount,
    moodGlow: moodGlow,
    SKIN_TONES: SKIN_TONES.slice()
  };
})(window);
