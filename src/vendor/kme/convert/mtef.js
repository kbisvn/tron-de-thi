/*
 * KBIS Math Editor - MathType equation reader.
 *   "Equation Native" stream (OLE object Equation.DSMT4 / Equation.DSMT6 / Equation.3)
 *   -> MTEF tree (v5 fully, v3 best effort) -> KME item list -> editable equation model.
 * Record layouts follow the MathType SDK "MTEF5" specification.
 */
(function (KME) {
  'use strict';

  // --------------------------------------------------------------- byte reader
  function Reader(b, pos) { this.b = b; this.p = pos || 0; }
  Reader.prototype.eof = function () { return this.p >= this.b.length; };
  Reader.prototype.u8 = function () { if (this.p >= this.b.length) throw new Error('MTEF: unexpected end of data'); return this.b[this.p++]; };
  Reader.prototype.s8 = function () { var v = this.u8(); return v > 127 ? v - 256 : v; };
  Reader.prototype.u16 = function () { var lo = this.u8(), hi = this.u8(); return lo | (hi << 8); };
  Reader.prototype.mtuint = function () { var v = this.u8(); return v < 0xFF ? v : this.u16(); };
  Reader.prototype.stringz = function () { var s = ''; for (var c = this.u8(); c !== 0; c = this.u8()) s += String.fromCharCode(c); return s; };
  Reader.prototype.skip = function (n) { this.p += n; };

  var O = {
    NUDGE: 0x08, CHAR_EMBELL: 0x01, CHAR_FUNC_START: 0x02, CHAR_ENC_CHAR_8: 0x04, CHAR_ENC_CHAR_16: 0x10, CHAR_ENC_NO_MTCODE: 0x20,
    LINE_NULL: 0x01, LINE_LSPACE: 0x04, LP_RULER: 0x02, COLOR_CMYK: 0x01, COLOR_NAME: 0x04
  };

  // --------------------------------------------------------------- MTEF v5 parser
  function readNudge(r) {
    var dx = r.u8(), dy = r.u8();
    if (dx === 128 && dy === 128) { r.u16(); r.u16(); }
  }
  function readRuler(r) { var n = r.u8(); for (var i = 0; i < n; i++) { r.u8(); r.u16(); } }

  /** read records until END (tag 0); returns the meaningful objects */
  function readList5(r, ctx) {
    var out = [];
    while (!r.eof()) {
      var tag = r.u8();
      if (tag === 0) break;
      var obj = readRecord5(r, tag, ctx);
      if (obj) out.push(obj);
    }
    return out;
  }
  function readRecord5(r, tag, ctx) {
    var opt, i, o;
    switch (tag) {
      case 1: { // LINE
        opt = r.u8();
        if (opt & O.NUDGE) readNudge(r);
        if (opt & O.LINE_LSPACE) r.u16();
        if (opt & O.LP_RULER) readRuler(r);
        if (opt & O.LINE_NULL) return { k: 'line', items: [], isNull: true };
        return { k: 'line', items: readList5(r, ctx) };
      }
      case 2: { // CHAR
        opt = r.u8();
        if (opt & O.NUDGE) readNudge(r);
        var tf = r.s8() + 128;
        var code = null, fpos = null;
        if (!(opt & O.CHAR_ENC_NO_MTCODE)) code = r.u16();
        if (opt & O.CHAR_ENC_CHAR_8) fpos = r.u8();
        else if (opt & O.CHAR_ENC_CHAR_16) fpos = r.u16();
        var emb = [];
        if (opt & O.CHAR_EMBELL) emb = readList5(r, ctx).filter(function (x) { return x.k === 'embell'; }).map(function (x) { return x.code; });
        return { k: 'char', tf: tf, code: code != null ? code : fpos, embells: emb, func: !!(opt & O.CHAR_FUNC_START), style: ctx.style, color: ctx.color };
      }
      case 3: { // TMPL
        opt = r.u8();
        if (opt & O.NUDGE) readNudge(r);
        var sel = r.u8(), v1 = r.u8(), varr = v1;
        if (v1 & 0x80) varr = (v1 & 0x7F) | (r.u8() << 8);
        var topt = r.u8();
        return { k: 'tmpl', sel: sel, v: varr, topt: topt, subs: readList5(r, ctx) };
      }
      case 4: { // PILE
        opt = r.u8();
        if (opt & O.NUDGE) readNudge(r);
        var ha = r.u8(), va = r.u8();
        if (opt & O.LP_RULER) readRuler(r);
        return { k: 'pile', halign: ha, valign: va, lines: readList5(r, ctx).filter(function (x) { return x.k === 'line'; }) };
      }
      case 5: { // MATRIX
        opt = r.u8();
        if (opt & O.NUDGE) readNudge(r);
        r.u8(); r.u8(); r.u8(); // valign, h_just, v_just
        var rows = r.u8(), cols = r.u8();
        r.skip(((rows + 4) >> 2) + ((cols + 4) >> 2));
        return { k: 'matrix', rows: rows, cols: cols, cells: readList5(r, ctx).filter(function (x) { return x.k === 'line' || x.k === 'pile'; }) };
      }
      case 6: { // EMBELL
        opt = r.u8();
        if (opt & O.NUDGE) readNudge(r);
        return { k: 'embell', code: r.u8() };
      }
      case 7: readRuler(r); return null;
      case 8: r.mtuint(); r.u8(); return null; // FONT_STYLE_DEF
      case 9: { // SIZE
        var s = r.u8();
        if (s === 101) r.u16(); else if (s === 100) { r.u8(); r.u16(); } else r.u8();
        return null;
      }
      case 10: case 11: case 12: case 13: case 14: ctx.size = tag; return null; // FULL, SUB, SUB2, SYM, SUBSYM
      case 15: ctx.colorIndex = r.mtuint(); ctx.color = ctx.colors[ctx.colorIndex] || null; return null;
      case 16: { // COLOR_DEF
        opt = r.u8();
        var vals = [];
        for (i = 0; i < ((opt & O.COLOR_CMYK) ? 4 : 3); i++) vals.push(r.u16());
        if (opt & O.COLOR_NAME) r.stringz();
        var hex = null;
        if (!(opt & O.COLOR_CMYK)) hex = '#' + vals.map(function (x) { return ('0' + Math.round(x / 257).toString(16)).slice(-2); }).join('');
        else { var c = vals[0] / 65535, m = vals[1] / 65535, y = vals[2] / 65535, k = vals[3] / 65535; hex = '#' + [c, m, y].map(function (x) { return ('0' + Math.round(255 * (1 - x) * (1 - k)).toString(16)).slice(-2); }).join(''); }
        ctx.colors.push(hex === '#000000' ? null : hex);
        return null;
      }
      case 17: r.mtuint(); ctx.fonts.push(r.stringz()); return null; // FONT_DEF
      case 18: { // EQN_PREFS: nibble encoded
        r.u8();
        var nib = { hi: true, cur: 0 };
        var readNib = function () {
          if (nib.hi) { nib.cur = r.u8(); nib.hi = false; return nib.cur >> 4; }
          nib.hi = true; return nib.cur & 0x0F;
        };
        var entries = function (count) {
          for (var q = 0; q < count; q++) { readNib(); for (var g = 0; g < 64 && readNib() !== 0x0F; g++); }
        };
        var sc = r.u8(); entries(sc);
        nib.hi = true; // byte alignment
        var sp = r.u8(); entries(sp);
        nib.hi = true;
        var st = r.u8();
        for (i = 0; i < st; i++) { var fd = r.u8(); if (fd !== 0) r.u8(); }
        return null;
      }
      case 19: r.stringz(); return null; // ENCODING_DEF
      case 100: { var n = r.u8(); r.skip(n); return null; } // FUTURE
      case 102: { // comment
        var len = r.mtuint(), start = r.p; r.p = start + len; void start; return null;
      }
      default:
        if (tag >= 100) { var n2 = r.mtuint(); r.skip(n2); return null; }
        throw new Error('MTEF: unknown record ' + tag + ' at ' + (r.p - 1));
    }
  }

  // --------------------------------------------------------------- MTEF v3 parser (Equation Editor 3.x / MathType 3-4)
  // Tag byte: low nibble = record type, high nibble = options. Templates are mapped onto the v5 selectors.
  var V3_SEL = { // v3 selector -> [v5 selector, v5 variation]
    0: [0, 3], 1: [1, 3], 2: [2, 3], 3: [3, 3], 4: [4, 3], 5: [5, 3], 6: [6, 3], 7: [7, 3],
    8: [9, 'LBLB'], 9: [9, 'RBRB'], 10: [9, 'RBLB'], 11: [9, 'LBRP'], 12: [9, 'LPRB'],
    13: [10, 0], 14: [11, 0], 16: [12, 0], 17: [13, 0],
    18: [14, 0x10 | 4], 19: [14, 0x20 | 4], 20: [14, 0x30 | 4],
    21: [15, 1], 22: [15, 2], 23: [15, 3], 24: [15, 1], 25: [15, 2], 26: [15, 3],
    27: [24, 1], 28: [24, 0], 29: [16, 0], 30: [16, 0], 31: [17, 0], 32: [17, 0], 33: [18, 0], 34: [18, 0],
    35: [19, 0], 36: [19, 0], 37: [20, 0], 38: [20, 0], 39: [23, 0], 40: [26, 0], 41: [11, 2],
    42: [21, 0], 43: [22, 0], 45: [30, 3], 46: [31, 0], 47: [31, 0], 48: [34, 0]
  };
  function readList3(r, ctx) {
    var out = [];
    while (!r.eof()) {
      var tag = r.u8();
      if ((tag & 0x0F) === 0) break;
      var obj = readRecord3(r, tag, ctx);
      if (obj) out.push(obj);
    }
    return out;
  }
  function readRecord3(r, tag, ctx) {
    var type = tag & 0x0F, opt = tag >> 4;
    if (opt & 0x08 && type <= 6) readNudge(r);
    switch (type) {
      case 1: // LINE
        if (opt & 0x04) r.u16();
        if (opt & 0x02) readRuler(r);
        if (opt & 0x01) return { k: 'line', items: [], isNull: true };
        return { k: 'line', items: readList3(r, ctx) };
      case 2: { // CHAR
        var tf = r.s8() + 128, code = r.u16(), emb = [];
        if (opt & 0x02) emb = readList3(r, ctx).filter(function (x) { return x.k === 'embell'; }).map(function (x) { return x.code; });
        return { k: 'char', tf: tf, code: code, embells: emb, func: !!(opt & 0x01), v3: true };
      }
      case 3: { // TMPL
        var sel = r.u8(), varr = r.u8(); r.u8();
        var subs = readList3(r, ctx);
        return mapV3Template(sel, varr, subs);
      }
      case 4: { // PILE
        var ha = r.u8(), va = r.u8();
        if (opt & 0x02) readRuler(r);
        return { k: 'pile', halign: ha, valign: va, lines: readList3(r, ctx).filter(function (x) { return x.k === 'line'; }) };
      }
      case 5: { // MATRIX
        r.u8(); r.u8(); r.u8();
        var rows = r.u8(), cols = r.u8();
        r.skip(((rows + 3) >> 2) + ((cols + 3) >> 2));
        return { k: 'matrix', rows: rows, cols: cols, cells: readList3(r, ctx).filter(function (x) { return x.k === 'line' || x.k === 'pile'; }) };
      }
      case 6: return { k: 'embell', code: r.u8() };
      case 7: readRuler(r); return null;
      case 8: r.s8(); r.u8(); r.stringz(); return null; // FONT
      case 9: { var s = r.u8(); if (s === 101) r.u16(); else if (s === 100) { r.u8(); r.u16(); } else r.u8(); return null; }
      case 10: case 11: case 12: case 13: case 14: return null;
      default: throw new Error('MTEF3: unknown record ' + tag);
    }
  }
  function mapV3Template(sel, varr, subs) {
    var m = V3_SEL[sel];
    var lines = subs.filter(function (x) { return x.k === 'line' || x.k === 'pile'; });
    if (sel === 15) { // tmSCRIPT: variation 0 super, 1 sub, 2 sub+super; slots [sub?, sup?]
      if (varr === 0) return { k: 'tmpl', sel: 28, v: 0, subs: [{ k: 'line', items: [], isNull: true }].concat(lines) };
      if (varr === 1) return { k: 'tmpl', sel: 27, v: 0, subs: lines };
      return { k: 'tmpl', sel: 29, v: 0, subs: lines };
    }
    if (sel === 44) { // left script
      return { k: 'tmpl', sel: varr === 0 ? 28 : varr === 1 ? 27 : 29, v: 1, subs: varr === 0 ? [{ k: 'line', items: [], isNull: true }].concat(lines) : lines };
    }
    if (!m) return { k: 'tmpl', sel: -1, v: 0, subs: subs };
    var v = m[1];
    if (sel <= 7) v = varr === 1 ? 1 : varr === 2 ? 2 : 3; // left / right / both
    if (m[0] >= 15 && m[0] <= 20) { // integrals & big operators: variation 0 none, 1 lower, 2 both
      var lim = varr === 1 ? 0x10 : varr >= 2 ? 0x30 : 0;
      var isSum = m[0] !== 15 && (sel % 2 === 1); // non-"I" variants put limits above/below
      v = (m[0] === 15 ? m[1] : 0) | lim | (isSum ? 0x40 : 0);
      if (sel >= 24 && sel <= 26) v |= 4; // contour ("S" = surface) integrals
    }
    if (m[0] === 23) v = varr === 1 ? 0x30 : 0x10;
    if (sel === 13) v = varr ? 1 : 0;
    if (sel === 27 || sel === 28) v = sel === 28 ? 1 : 0;
    return { k: 'tmpl', sel: m[0], v: v, subs: subs, v3: true };
  }

  // --------------------------------------------------------------- stream header
  /**
   * Parse an "Equation Native" stream (or bare MTEF bytes).
   * Returns { version, app, objects:[...] }
   */
  function parse(bytes) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    var start = 0;
    // EQNOLEFILEHDR: cbHdr (uint16) = 28
    if (bytes.length > 28 && (bytes[0] | (bytes[1] << 8)) === 28 && (bytes[28] === 2 || bytes[28] === 3 || bytes[28] === 5)) start = 28;
    var r = new Reader(bytes, start);
    var version = r.u8();
    var ctx = { colors: [null], fonts: [], color: null, style: null };
    var res = { version: version, app: '', objects: [] };
    if (version === 5) {
      r.u8(); r.u8(); r.u8(); r.u8(); // platform, product, product version, subversion
      res.app = r.stringz();
      r.u8(); // equation options
      while (!r.eof()) {
        var tag = r.u8();
        if (tag === 0) { if (res.objects.length) break; continue; }
        var o = readRecord5(r, tag, ctx);
        if (o) res.objects.push(o);
      }
    } else if (version === 3 || version === 2) {
      r.u8(); r.u8(); r.u8(); r.u8();
      res.app = 'MTEF3';
      while (!r.eof()) {
        var t3 = r.u8();
        if ((t3 & 0x0F) === 0) { if (res.objects.length) break; continue; }
        var o3 = readRecord3(r, t3, ctx);
        if (o3) res.objects.push(o3);
      }
    } else throw new Error('Unsupported MTEF version ' + version);
    return res;
  }

  // --------------------------------------------------------------- tree -> KME items
  var EMB = { // embellishment -> character decoration
    2: ['Top', '˙'], 3: ['Top', '¨'], 4: ['Top', '⃛'], 24: ['Top', '⃜'],
    5: ['TopRight', '′'], 6: ['TopRight', '″'], 18: ['TopRight', '‴'], 7: ['TopLeft', '‵'],
    8: ['Top', '˜'], 9: ['Top', 'ˆ'], 11: ['Top', '→'], 12: ['Top', '←'], 13: ['Top', '↔'], 14: ['Top', '⇀'], 15: ['Top', '↼'],
    17: ['Top', '¯'], 19: ['Top', '⌢'], 20: ['Top', '⌣'],
    25: ['Bottom', '˙'], 26: ['Bottom', '¨'], 27: ['Bottom', '⃛'], 28: ['Bottom', '⃜'], 29: ['Bottom', '¯'], 30: ['Bottom', '˜'],
    31: ['Bottom', '⌢'], 32: ['Bottom', '⌣'], 33: ['Bottom', '→'], 34: ['Bottom', '←'], 35: ['Bottom', '↔'], 36: ['Bottom', '⇀'], 37: ['Bottom', '↼']
  };
  var EMB_OVER = { 10: 'RightCross', 16: 'StrikeThrough', 21: 'Cross', 22: 'RightCross', 23: 'LeftCross' };
  var NEGATE = { '=': '≠', '<': '≮', '>': '≯', '∈': '∉', '≤': '≰', '≥': '≱', '≡': '≢', '⊂': '⊄', '⊃': '⊅', '∼': '≁', '∃': '∄', '⊆': '⊈', '⊇': '⊉', '≈': '≉', '∋': '∌', '|': '∤', '∥': '∦' };
  var FENCE = ['Angle', 'Round', 'Curly', 'Square', 'Bar', 'DoubleBar', 'Floor', 'Ceiling', 'SquareBar'];
  var SPACE = { 0xEF00: null, 0xEF01: ' ', 0xEF02: ' ', 0xEF03: ' ', 0xEF04: ' ', 0xEF05: '  ', 0xEF06: ' ', 0xEF07: ' ', 0xEF08: ' ' };
  var PUA = { // frequent MTExtra / private-use code points
    0xE900: '⊷', 0xE901: '⊶', 0xEB00: '⟨', 0xEB01: '⟩', 0xEC00: '(', 0xEC01: ')', 0xEC02: '[', 0xEC03: ']', 0xEC04: '{', 0xEC05: '}',
    0xE98F: '⋯', 0xE990: '⋮', 0xE991: '⋰', 0xE992: '⋱', 0xEE04: '∕', 0xF8E5: '¯', 0xF8F5: '|', 0xF8FC: '|'
  };

  function Conv(opts) { this.warnings = []; this.opts = opts || {}; }
  Conv.prototype.warn = function (m) { if (this.warnings.indexOf(m) < 0) this.warnings.push(m); };

  Conv.prototype.charOf = function (c) {
    var code = c.code;
    if (code == null) return '';
    if (c.tf === 24 || (code >= 0xEF00 && code <= 0xEF0F)) { var sp = SPACE[code]; return sp === undefined ? ' ' : (sp || ''); }
    if (c.tf === 23) return ''; // marker
    if (PUA[code]) return PUA[code];
    if (code >= 0xE000 && code <= 0xF8FF) { this.warn('Ký tự riêng của MathType (U+' + code.toString(16).toUpperCase() + ') không có trong Unicode, đã bỏ qua.'); return ''; }
    if (c.v3 && code < 0x100 && c.tf === 6) return SYMBOL_FONT[code] || String.fromCharCode(code); // Symbol-font codes in old files
    if (code === 0x2D) return '−';
    return String.fromCodePoint(code);
  };
  /** one MTEF char -> KME 'ch' item (or null) */
  Conv.prototype.charItem = function (c) {
    var v = this.charOf(c);
    if (!v) return null;
    var tf = c.tf, textMode = tf === 1 || tf === 9 || tf === 10 || tf === 12;
    var italic;
    switch (tf) {
      case 3: italic = /\p{L}/u.test(v); break;            // variable
      case 1: case 12: italic = false; break;                 // text
      case 7: italic = false; break;                          // vector-matrix (bold)
      default: italic = false;
    }
    var decos = [];
    (c.embells || []).forEach(function (e) {
      if (e === 10 && NEGATE[v]) { v = NEGATE[v]; return; }
      if (EMB[e]) decos.push({ type: 'Unicode', position: EMB[e][0], unicode: EMB[e][1] });
      else if (EMB_OVER[e]) decos.push({ type: EMB_OVER[e], position: 'Over', unicode: '' });
    });
    return { k: 'ch', v: v, italic: italic, bold: tf === 7, mode: textMode ? 'Text' : 'Math', color: c.color || null, decos: decos };
  };

  /** convert an object list (contents of a line) */
  Conv.prototype.list = function (objs) {
    var out = [], self = this;
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (o.k === 'char') {
        var ci = this.charItem(o);
        if (ci) Array.from(ci.v).forEach(function (ch, n) { out.push(Object.assign({}, ci, { v: ch, decos: n ? [] : ci.decos })); });
      }
      else if (o.k === 'tmpl') {
        if (o.sel === 21 || o.sel === 22) { // INTOP / SUMOP: the operator applies to what follows on the line
          var rest = [];
          var stop = i + 1;
          while (stop < objs.length && !isRelation(objs[stop])) stop++;
          rest = objs.slice(i + 1, stop);
          out = out.concat(this.bigOp(o, rest));
          i = stop - 1;
          continue;
        }
        out = out.concat(this.tmpl(o));
      }
      else if (o.k === 'pile') out.push(this.pile(o));
      else if (o.k === 'matrix') out.push(this.matrix(o));
      else if (o.k === 'line') out = out.concat(this.list(o.items));
    }
    void self;
    return out;
  };
  function isRelation(o) {
    return o.k === 'char' && o.code != null && '=<>≤≥≠≈≡∼≃≅∝⇒⇔→←↔∈∉⊂⊃⊆⊇,;'.indexOf(String.fromCodePoint(o.code)) >= 0;
  }
  Conv.prototype.slot = function (o) {
    if (!o) return [];
    if (o.k === 'pile') return [this.pile(o)];
    if (o.k === 'line') return o.isNull ? [] : this.list(o.items);
    return this.list([o]);
  };
  var HALIGN = { 1: 'Left', 2: 'Center', 3: 'Right', 4: 'Left', 5: 'Right' };
  Conv.prototype.pile = function (p) {
    var self = this;
    if (p.lines.length === 1) return { k: 'grp', items: this.slot(p.lines[0]) };
    return { k: 'rows', rows: p.lines.map(function (l) { return self.slot(l); }), align: HALIGN[p.halign] || 'Center' };
  };
  Conv.prototype.matrix = function (m) {
    var self = this, cells = [];
    for (var i = 0; i < m.rows * m.cols; i++) cells.push(this.slot(m.cells[i]));
    if (m.cols === 1 && m.rows > 1) return { k: 's', type: 'Matrix', data: [m.rows, 1], slots: cells };
    void self;
    return { k: 's', type: 'Matrix', data: [m.rows, m.cols], slots: cells };
  };
  function S(type, data, slots) { return { k: 's', type: type, data: data, slots: slots }; }

  Conv.prototype.naryInfo = function (o) {
    var v = o.v, sym;
    switch (o.sel) {
      case 15: {
        var n = v & 3 || 1, loop = v & 0xC;
        if (n === 1) sym = loop === 4 ? 'ContourIntegral' : loop === 8 ? 'ClockContourIntegral' : loop === 0xC ? 'AntiClockContourIntegral' : 'Integral';
        else if (n === 2) sym = loop ? 'SurfaceIntegral' : 'DoubleIntegral';
        else sym = loop ? 'VolumeIntegral' : 'TripleIntegral';
        break;
      }
      case 16: sym = 'Sum'; break;
      case 17: sym = 'Product'; break;
      case 18: sym = 'CoProduct'; break;
      case 19: sym = 'Union'; break;
      case 20: sym = 'Intersection'; break;
    }
    // operator character inside the template, when it differs (e.g. ∮ written with tmINTEG)
    var ch = o.subs.filter(function (x) { return x.k === 'char'; })[0];
    if (ch && ch.code) {
      var map = { 0x2211: 'Sum', 0x220F: 'Product', 0x2210: 'CoProduct', 0x22C3: 'Union', 0x22C2: 'Intersection', 0x222B: 'Integral', 0x222C: 'DoubleIntegral', 0x222D: 'TripleIntegral', 0x222E: 'ContourIntegral', 0x222F: 'SurfaceIntegral', 0x2230: 'VolumeIntegral', 0x2232: 'ClockContourIntegral', 0x2233: 'AntiClockContourIntegral' };
      if (map[ch.code]) sym = map[ch.code];
    }
    return { sym: sym, lower: !!(v & 0x10), upper: !!(v & 0x20), under: !!(v & 0x40) };
  };
  Conv.prototype.nary = function (info, main, lower, upper) {
    var pos;
    var hasL = info.lower && lower && lower.length, hasU = info.upper && upper && upper.length;
    if (hasL && hasU) pos = info.under ? 'BottomAndTop' : 'SubAndSuper';
    else if (hasL) pos = info.under ? 'Bottom' : 'Sub';
    else if (hasU) pos = info.under ? 'BottomAndTop' : 'SubAndSuper';
    else pos = 'None';
    var slots = pos === 'None' ? [main] : (pos === 'Bottom' || pos === 'Sub') ? [lower, main] : [hasL ? lower : [], upper, main];
    return [S('SignComposite', [pos, info.sym], slots)];
  };
  Conv.prototype.bigOp = function (o, restObjs) {
    var lines = o.subs.filter(function (x) { return x.k === 'line' || x.k === 'pile'; });
    var ch = o.subs.filter(function (x) { return x.k === 'char'; })[0];
    var sym = o.sel === 21 ? 'Integral' : 'Sum';
    var map = { 0x2211: 'Sum', 0x220F: 'Product', 0x2210: 'CoProduct', 0x22C3: 'Union', 0x22C2: 'Intersection', 0x222B: 'Integral', 0x222C: 'DoubleIntegral', 0x222D: 'TripleIntegral', 0x222E: 'ContourIntegral', 0x222F: 'SurfaceIntegral', 0x2230: 'VolumeIntegral' };
    if (ch && map[ch.code]) sym = map[ch.code];
    // subobjects: [main (null), lower, upper] + operator char
    var lo = lines.length >= 3 ? lines[1] : lines[0], up = lines.length >= 3 ? lines[2] : lines[1];
    var info = { sym: sym, lower: true, upper: true, under: o.sel === 22 || !!(o.v & 0x40) };
    return this.nary(info, this.list(restObjs), this.slot(lo), this.slot(up));
  };

  Conv.prototype.tmpl = function (o) {
    var lines = o.subs.filter(function (x) { return x.k === 'line' || x.k === 'pile'; });
    var chars = o.subs.filter(function (x) { return x.k === 'char'; });
    var self = this, v = o.v;
    var sl = function (i) { return self.slot(lines[i]); };
    switch (o.sel) {
      case 0: case 1: case 2: case 3: case 4: case 5: case 6: case 7: case 8: {
        var t = FENCE[o.sel], L = v & 1, R = v & 2;
        if (!L && !R) { L = R = 1; }
        if (L && R) return [S('LeftRightBracket', ['Left' + t, 'Right' + t], [sl(0)])];
        if (L) return [S('LeftBracket', 'Left' + t, [sl(0)])];
        return [S('RightBracket', 'Right' + t, [sl(0)])];
      }
      case 9: { // interval: fence characters are in the template
        var lc = chars[0] ? this.charOf(chars[0]) : '[', rc = chars[1] ? this.charOf(chars[1]) : ']';
        var bt = function (c, left) {
          var b = { '(': 'Round', ')': 'Round', '[': 'Square', ']': 'Square', '{': 'Curly', '}': 'Curly', '⟨': 'Angle', '⟩': 'Angle', '|': 'Bar' }[c] || 'Square';
          if (b === 'Square' && ((left && c === ']') || (!left && c === '['))) return (left ? 'Right' : 'Left') + 'Square';
          return (left ? 'Left' : 'Right') + b;
        };
        return [S('LeftRightBracket', [bt(lc, true), bt(rc, false)], [sl(0)])];
      }
      case 10: // root
        if (v & 1) return [S('nRoot', null, [sl(1), sl(0)])];
        return [S('SquareRoot', null, [sl(0)])];
      case 11: { // fraction
        var dt = (v & 2) ? ((v & 4) ? 'DivHoriz' : (v & 1) ? 'DivSlantedSmall' : 'DivSlanted') : (v & 1) ? 'DivRegularSmall' : 'DivRegular';
        return [S('Division', dt, [sl(0), sl(1)])];
      }
      case 12: return [S('Decorated', [(v & 1) ? 'DoubleBar' : 'Bar', 'Bottom'], [sl(0)])];
      case 13: return [S('Decorated', [(v & 1) ? 'DoubleBar' : 'Bar', 'Top'], [sl(0)])];
      case 14: { // arrow with text above / below
        var dbl = v & 1, harp = v & 2, top = v & 4, bot = v & 8, l = v & 0x10, r = v & 0x20, type;
        if (dbl || harp) {
          if (harp) type = l ? 'RightSmallLeftHarpoon' : r ? 'SmallRightLeftHarpoon' : 'RightLeftHarpoon';
          else type = l ? 'RightSmallLeftArrow' : r ? 'SmallRightLeftArrow' : 'RightLeftArrow';
        } else type = l && r ? 'DoubleArrow' : l ? 'LeftArrow' : 'RightArrow';
        if (!top && !bot) top = 1;
        if (top && bot) return [S('Arrow', [type, 'BottomAndTop'], [sl(0), sl(1)])];
        return [S('Arrow', [type, top ? 'Top' : 'Bottom'], [top ? sl(0) : sl(1)])];
      }
      case 15: case 16: case 17: case 18: case 19: case 20:
        return this.nary(this.naryInfo(o), sl(0), sl(1), sl(2));
      case 21: case 22: return this.bigOp(o, []);
      case 23: { // limit: main, lower, upper
        var lo = (v & 0x10) || !(v & 0x20) ? sl(1) : [], up = (v & 0x20) ? sl(2) : [];
        if (lo.length && up.length) return [S('Composite', 'BottomAndTop', [sl(0), up, lo])];
        if (up.length) return [S('Composite', 'Top', [sl(0), up])];
        return [S('Composite', 'Bottom', [sl(0), lo])];
      }
      case 24: case 25: { // horizontal brace / bracket: main, label
        var kind = o.sel === 24 ? 'Curly' : 'Square';
        if (v & 1) return [S('TopBracket', 'Top' + kind, [sl(1), sl(0)])];
        return [S('BottomBracket', 'Bottom' + kind, [sl(0), sl(1)])];
      }
      case 26: // long division: dividend, quotient
        if (v & 1) return [S('Division', 'DivMathWithTop', [sl(1), sl(0)])];
        return [S('Division', 'DivMath', [sl(0)])];
      case 27: case 28: case 29: { // sub / sup; base is the previous object on the line
        var pos = (v & 1) ? 'Left' : 'Right';
        var sub = sl(0), sup = sl(1);
        if (o.sel === 27 || (o.sel === 29 && !sup.length && sub.length)) return [S('Sub', pos, [sub])];
        if (o.sel === 28 || (o.sel === 29 && !sub.length)) return [S('Super', pos, [sup])];
        return [S('SubAndSuper', pos, [sup, sub])];
      }
      case 30: { // Dirac bra-ket
        var bra = v & 1, ket = v & 2;
        if (bra && ket) return [S('DoubleArrowBarBracket', null, [sl(0), sl(1)])];
        if (ket) return [S('LeftRightBracket', ['LeftBar', 'RightAngle'], [sl(lines.length > 1 ? 1 : 0)])];
        return [S('LeftRightBracket', ['LeftAngle', 'RightBar'], [sl(0)])];
      }
      case 31: { // vector arrow over / under
        var vt = (v & 8) ? ((v & 1) ? 'LeftHarpoonUpBarb' : 'RightHarpoonUpBarb') : ((v & 1) && (v & 2)) ? 'DoubleArrow' : (v & 1) ? 'LeftArrow' : 'RightArrow';
        return [S('Decorated', [vt, (v & 4) ? 'Bottom' : 'Top'], [sl(0)])];
      }
      case 32: return [S('Decorated', ['Tilde', 'Top'], [sl(0)])];
      case 33: return [S('Decorated', ['Hat', 'Top'], [sl(0)])];
      case 34: return [S('Decorated', ['Parenthesis', 'Top'], [sl(0)])];
      case 35: return [S('Box', 'RightTop', [sl(0)])];
      case 36: { // strike-through
        var st = (v & 2) && (v & 4) ? 'Cross' : (v & 2) ? 'RightCross' : (v & 4) ? 'LeftCross' : 'StrikeThrough';
        return [S('Decorated', [st, 'Middle'], [sl(0)])];
      }
      case 37: { // box
        var Lb = v & 2, Rb = v & 4, Tb = v & 8, Bb = v & 0x10, bx = 'All';
        if (!(Lb && Rb && Tb && Bb) && (Lb || Rb || Tb || Bb)) {
          bx = (Rb ? 'Right' : 'Left') + (Bb ? 'Bottom' : 'Top');
        }
        return [S('Box', bx, [sl(0)])];
      }
      default:
        this.warn('Mẫu MathType chưa hỗ trợ (selector ' + o.sel + '), đã giữ nội dung.');
        var all = [];
        lines.forEach(function (l) { all = all.concat(self.slot(l)); });
        return all;
    }
  };

  // Symbol-font (8-bit) codes used by very old Equation Editor files
  var SYMBOL_FONT = (function () {
    var m = {}, greek = 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ', lgreek = 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ';
    for (var i = 0; i < 26; i++) { m[0x41 + i] = greek[i]; m[0x61 + i] = lgreek[i]; }
    Object.assign(m, { 0x22: '∀', 0x24: '∃', 0x27: '∋', 0x2D: '−', 0x40: '≅', 0x5E: '⊥', 0xA3: '≤', 0xA5: '∞', 0xB1: '±', 0xB3: '≥', 0xB4: '×', 0xB6: '∂', 0xB9: '≠', 0xBA: '≡', 0xBB: '≈', 0xBC: '…', 0xC6: '∅', 0xC7: '∩', 0xC8: '∪', 0xC9: '⊃', 0xCA: '⊇', 0xCC: '⊂', 0xCD: '⊆', 0xCE: '∈', 0xCF: '∉', 0xD0: '∠', 0xD1: '∇', 0xD6: '√', 0xD7: '⋅', 0xD8: '¬', 0xD9: '∧', 0xDA: '∨', 0xDB: '⇔', 0xDC: '⇐', 0xDD: '⇑', 0xDE: '⇒', 0xDF: '⇓', 0xAB: '↔', 0xAC: '←', 0xAD: '↑', 0xAE: '→', 0xAF: '↓', 0xB0: '°', 0xB8: '÷', 0xD5: '∏', 0xE5: '∑', 0xF2: '∫', 0xA2: '′', 0xB2: '″' });
    return m;
  })();

  /** MTEF parse result -> KME item list */
  function toItems(parsed, opts) {
    var c = new Conv(opts);
    var items = c.list(parsed.objects);
    // a lone top-level pile = a multi-line equation
    if (items.length === 1 && items[0].k === 'grp') items = items[0].items;
    return { items: items, warnings: c.warnings };
  }

  /** bytes of an OLE object (oleObjectN.bin) or Equation Native stream -> {items, warnings, version} */
  function fromOle(bytes) {
    var u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var native = u8;
    if (u8[0] === 0xD0 && u8[1] === 0xCF) {
      var cfb = new KME.CFB(u8);
      native = cfb.find('Equation Native');
      if (!native) throw new Error('Không tìm thấy luồng "Equation Native" trong đối tượng OLE');
    }
    var p = parse(native);
    var r = toItems(p);
    r.version = p.version; r.app = p.app;
    return r;
  }

  /** build an equation into root (replacing its content) */
  function load(root, bytes) {
    var r = fromOle(bytes);
    KME.LatexImport.loadItems(root, r.items);
    return r;
  }

  KME.MTEF = { parse: parse, toItems: toItems, fromOle: fromOle, load: load };
})(window.KME = window.KME || {});
