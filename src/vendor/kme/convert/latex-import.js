/*
 * KBIS Math Editor — LaTeX -> equation model.
 * Accepts amsmath-style LaTeX and the "Office LaTeX" dialect that ONLYOFFICE / Word
 * produce from OMML (\below, \above, \rect, \array{..}, \sfrac, \mid, \funcapply ...).
 * Symbol table: Editor/Resources/unicode2latex.json of the original Math-Editor.
 */
(function (KME) {
  'use strict';

  // ------------------------------------------------------------------ tokenizer
  function tokenize(s) {
    var toks = [], i = 0;
    while (i < s.length) {
      var c = s[i];
      if (c === '\\') {
        // Office LaTeX writes \nbsp glued to the next word (\nbsptích)
        if (/^\\nbsp/.test(s.slice(i))) { toks.push({ t: 'cmd', v: 'nbsp' }); i += 5; continue; }
        var m = /^\\([A-Za-z]+)\*?/.exec(s.slice(i));
        if (m) { toks.push({ t: 'cmd', v: m[1], star: m[0].endsWith('*') }); i += m[0].length; continue; }
        toks.push({ t: 'cmd', v: s[i + 1] || '' }); i += 2; continue;
      }
      if (c === '%') { while (i < s.length && s[i] !== '\n') i++; continue; }
      if (c === '{') { toks.push({ t: '{' }); i++; continue; }
      if (c === '}') { toks.push({ t: '}' }); i++; continue; }
      if (c === '^' || c === '_' || c === '&' || c === '[' || c === ']' || c === "'") { toks.push({ t: c }); i++; continue; }
      if (/\s/.test(c)) { var j = i; while (j < s.length && /\s/.test(s[j])) j++; toks.push({ t: 'ws' }); i = j; continue; }
      var cp = s.codePointAt(i), ch = String.fromCodePoint(cp);
      var ma = mathAlpha(cp);
      if (ma) toks.push({ t: 'ch', v: ma.ch, italic: ma.italic, bold: ma.bold, styled: true });
      else toks.push({ t: 'ch', v: ch });
      i += ch.length;
    }
    return toks;
  }

  /** Mathematical Alphanumeric Symbols (U+1D400..) -> plain letter + style; ONLYOFFICE writes 𝑎 for italic a */
  function mathAlpha(cp) {
    if (cp === 0x210E) return { ch: 'h', italic: true, bold: false };
    if (cp < 0x1D400 || cp > 0x1D7FF) return null;
    var blocks = [[0x1D400, true, false, true], [0x1D434, false, true, false], [0x1D468, true, true, false]]; // bold, italic, bold-italic (A-Z a-z)
    for (var b = 0; b < blocks.length; b++) {
      var st = blocks[b][0];
      if (cp >= st && cp < st + 52) { var k = cp - st; return { ch: String.fromCharCode(k < 26 ? 65 + k : 97 + k - 26), bold: blocks[b][1] === true && b !== 1, italic: b >= 1 }; }
    }
    if (cp >= 0x1D6A8 && cp <= 0x1D7C9) { // Greek styled blocks: map to plain Greek
      var g = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡϴΣΤΥΦΧΨΩ∇αβγδεζηθικλμνξοπρςστυφχψω∂ϵϑϰϕϱϖ';
      var off = (cp - 0x1D6A8) % 58;
      var it = ((cp - 0x1D6A8) / 58 | 0) % 2 === 1;
      return { ch: g[off] || '?', italic: it, bold: cp < 0x1D6E2 || cp >= 0x1D71C };
    }
    if (cp >= 0x1D7CE && cp <= 0x1D7FF) return { ch: String.fromCharCode(48 + (cp - 0x1D7CE) % 10), italic: false, bold: cp < 0x1D7D8 };
    return null;
  }

  // ------------------------------------------------------------------ tables
  var FUNCS = ['arccos', 'arcsin', 'arctan', 'arg', 'cos', 'cosh', 'cot', 'coth', 'csc', 'deg', 'det', 'dim', 'exp', 'gcd', 'hom', 'inf', 'ker', 'lg', 'lim', 'liminf', 'limsup', 'ln', 'log', 'max', 'min', 'Pr', 'sec', 'sin', 'sinh', 'sup', 'tan', 'tanh', 'tg', 'cotg', 'arctg', 'arccotg', 'sh', 'ch', 'th', 'cth'];
  var LIMIT_FUNCS = ['lim', 'liminf', 'limsup', 'max', 'min', 'sup', 'inf', 'det', 'gcd', 'Pr'];
  var NARY = {
    sum: ['Sum', false], prod: ['Product', false], coprod: ['CoProduct', false], bigcap: ['Intersection', false], bigcup: ['Union', false],
    int: ['Integral', true], iint: ['DoubleIntegral', true], iiint: ['TripleIntegral', true], oint: ['ContourIntegral', true],
    oiint: ['SurfaceIntegral', true], oiiint: ['VolumeIntegral', true], varointclockwise: ['ClockContourIntegral', true], ointctrclockwise: ['AntiClockContourIntegral', true],
    intop: ['Integral', true], smallint: ['Integral', true]
  };
  var NARY_CHARS = { '∑': 'sum', '∏': 'prod', '∐': 'coprod', '⋂': 'bigcap', '⋃': 'bigcup', '∫': 'int', '∬': 'iint', '∭': 'iiint', '∮': 'oint', '∯': 'oiint', '∰': 'oiiint', '∲': 'varointclockwise', '∳': 'ointctrclockwise' };
  var DELIMS = {
    '(': 'Round', ')': 'Round', '[': 'Square', ']': 'Square', '\\{': 'Curly', '\\}': 'Curly', '\\lbrace': 'Curly', '\\rbrace': 'Curly', '{': 'Curly', '}': 'Curly',
    '|': 'Bar', '\\vert': 'Bar', '\\lvert': 'Bar', '\\rvert': 'Bar', '\\|': 'DoubleBar', '\\Vert': 'DoubleBar', '\\lVert': 'DoubleBar', '\\rVert': 'DoubleBar', '‖': 'DoubleBar',
    '\\langle': 'Angle', '\\rangle': 'Angle', '⟨': 'Angle', '⟩': 'Angle', '〈': 'Angle', '〉': 'Angle', '<': 'Angle', '>': 'Angle',
    '\\lfloor': 'Floor', '\\rfloor': 'Floor', '⌊': 'Floor', '⌋': 'Floor', '\\lceil': 'Ceiling', '\\rceil': 'Ceiling', '⌈': 'Ceiling', '⌉': 'Ceiling',
    '\\lbrack': 'Square', '\\rbrack': 'Square', '⟦': 'SquareBar', '⟧': 'SquareBar', '\\llbracket': 'SquareBar', '\\rrbracket': 'SquareBar'
  };
  var OPEN_DELIMS = ['(', '[', '\\{', '\\lbrace', '\\langle', '⟨', '\\lfloor', '⌊', '\\lceil', '⌈', '\\lbrack', '⟦', '\\llbracket', '\\lvert', '\\lVert', '{'];
  function bracketType(d, isLeft) {
    var base = DELIMS[d];
    if (!base) return null;
    if (base === 'Square' && ((isLeft && (d === ']' || d === '\\rbrack')) || (!isLeft && (d === '[' || d === '\\lbrack')))) {
      return (isLeft ? 'Right' : 'Left') + 'Square'; // reversed square brackets ]a[
    }
    return (isLeft ? 'Left' : 'Right') + base;
  }
  var ACCENTS_STRUCT = { // -> Decorated(decorationType, position)
    widehat: ['Hat', 'Top'], widetilde: ['Tilde', 'Top'], overline: ['Bar', 'Top'], underline: ['Bar', 'Bottom'], bar: ['Bar', 'Top'],
    Bar: ['DoubleBar', 'Top'], overrightarrow: ['RightArrow', 'Top'], overleftarrow: ['LeftArrow', 'Top'], overleftrightarrow: ['DoubleArrow', 'Top'],
    underrightarrow: ['RightArrow', 'Bottom'], underleftarrow: ['LeftArrow', 'Bottom'], underleftrightarrow: ['DoubleArrow', 'Bottom'],
    overparen: ['Parenthesis', 'Top'], wideparen: ['Parenthesis', 'Top'], overgroup: ['Tortoise', 'Top'],
    cancel: ['RightCross', 'Middle'], bcancel: ['LeftCross', 'Middle'], xcancel: ['Cross', 'Middle'], sout: ['StrikeThrough', 'Middle'],
    overrightharpoon: ['RightHarpoonUpBarb', 'Top'], overleftharpoon: ['LeftHarpoonUpBarb', 'Top'],
    vec: ['RightArrow', 'Top'], hvec: ['RightHarpoonUpBarb', 'Top'], lhvec: ['LeftHarpoonUpBarb', 'Top'], tvec: ['DoubleArrow', 'Top'], lvec: ['LeftArrow', 'Top'],
    hat: ['Hat', 'Top'], tilde: ['Tilde', 'Top'], ubar: ['Bar', 'Bottom'], Ubar: ['DoubleBar', 'Bottom'], underbar: ['Bar', 'Bottom'], overbar: ['Bar', 'Top']
  };
  var ACCENT_CHARS = { // single character accents -> character decorations (Top)
    hat: 'ˆ', check: 'ˇ', tilde: '˜', acute: '´', grave: '`', dot: '˙', ddot: '¨', dddot: '⃛', ddddot: '⃜',
    breve: '˘', bar: '¯', vec: '→', mathring: '˚', ring: '˚', hvec: '⇀', lhvec: '↼'
  };
  var COMBINING_TO_ACCENT = { '̂': 'hat', '̌': 'check', '̃': 'tilde', '́': 'acute', '̀': 'grave', '̇': 'dot', '̈': 'ddot', '⃛': 'dddot', '̆': 'breve', '̄': 'bar', '̅': 'bar', '⃗': 'vec', '̊': 'mathring', '⃑': 'hvec', '⃐': 'lhvec', '⃡': 'tvec', '⃖': 'lvec', '̿': 'Bar' };
  var SPACES = { nbsp: ' ', ',': ' ', ':': ' ', ';': ' ', ' ': ' ', quad: '  ', qquad: '    ', enspace: ' ', thinspace: ' ', medspace: ' ', thickspace: ' ', '!': '', negthinspace: '', ';!': '' };
  var IGNORED = ['displaystyle', 'textstyle', 'scriptstyle', 'scriptscriptstyle', 'limits', 'nolimits', 'left', 'right', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr', 'biggl', 'biggr', 'Biggl', 'Biggr', 'nonumber', 'notag', 'label', 'tag', 'hfill', 'kern', 'mkern', 'mathstrut', 'strut', 'vphantom', 'phantom', 'hphantom', 'nulldelimiterspace', 'relax', 'allowbreak', 'nobreak', 'funcapply'];
  var ALPHABETS = {
    mathbb: { A: 0x1D538, a: 0x1D552, special: { C: 0x2102, H: 0x210D, N: 0x2115, P: 0x2119, Q: 0x211A, R: 0x211D, Z: 0x2124 }, digit: 0x1D7D8 },
    mathcal: { A: 0x1D49C, a: 0x1D4B6, special: { B: 0x212C, E: 0x2130, F: 0x2131, H: 0x210B, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211B, e: 0x212F, g: 0x210A, o: 0x2134 } },
    mathscr: { A: 0x1D49C, a: 0x1D4B6, special: { B: 0x212C, E: 0x2130, F: 0x2131, H: 0x210B, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211B, e: 0x212F, g: 0x210A, o: 0x2134 } },
    mathfrak: { A: 0x1D504, a: 0x1D51E, special: { C: 0x212D, H: 0x210C, I: 0x2111, R: 0x211C, Z: 0x2128 } }
  };
  function mapAlphabet(kind, ch) {
    var a = ALPHABETS[kind];
    if (!a) return ch;
    if (a.special && a.special[ch]) return String.fromCodePoint(a.special[ch]);
    var c = ch.charCodeAt(0);
    if (c >= 65 && c <= 90) return String.fromCodePoint(a.A + c - 65);
    if (c >= 97 && c <= 122) return String.fromCodePoint(a.a + c - 97);
    if (a.digit && c >= 48 && c <= 57) return String.fromCodePoint(a.digit + c - 48);
    return ch;
  }
  var EXTRA_SYMBOLS = {
    le: '≤', ge: '≥', ne: '≠', neq: '≠', to: '→', gets: '←', implies: '⇒', iff: '⇔', impliedby: '⇐',
    cdot: '·', cdotp: '·', times: '×', div: '÷', pm: '±', mp: '∓', infty: '∞', partial: '∂',
    ldots: '…', dots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', mid: '|', vert: '|', Vert: '‖', degree: '°', circ: '∘',
    lbrace: '{', rbrace: '}', backslash: '\\', '%': '%', '#': '#', '$': '$', '&': '&', '_': '_', '{': '{', '}': '}', '|': '‖',
    prime: '′', angle: '∠', triangle: '△', parallel: '∥', perp: '⊥', varnothing: '∅', emptyset: '∅', nabla: '∇',
    rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', Leftarrow: '⇐', leftrightarrow: '↔', Leftrightarrow: '⇔',
    longrightarrow: '⟶', longleftarrow: '⟵', Longrightarrow: '⟹', Longleftrightarrow: '⟺', mapsto: '↦', approx: '≈',
    equiv: '≡', sim: '∼', simeq: '≃', cong: '≅', propto: '∝', in: '∈', notin: '∉', ni: '∋', subset: '⊂',
    supset: '⊃', subseteq: '⊆', supseteq: '⊇', cup: '∪', cap: '∩', setminus: '∖', forall: '∀', exists: '∃',
    nexists: '∄', neg: '¬', lnot: '¬', land: '∧', lor: '∨', wedge: '∧', vee: '∨', therefore: '∴', because: '∵',
    ell: 'ℓ', hbar: 'ℏ', aleph: 'ℵ', Re: 'ℜ', Im: 'ℑ', wp: '℘', star: '⋆', ast: '∗', bullet: '∙',
    langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', colon: ':', vartriangle: '△',
    ll: '≪', gg: '≫', leq: '≤', geq: '≥', leqslant: '⩽', geqslant: '⩾', nleq: '≰', ngeq: '≱', perthousand: '‰'
  };
  function symbolFor(cmd) {
    if (EXTRA_SYMBOLS[cmd] != null) return EXTRA_SYMBOLS[cmd];
    var map = KME.Latex2Unicode || {};
    var v = map['\\' + cmd];
    return v != null ? v : null;
  }

  // ------------------------------------------------------------------ parser -> intermediate tree
  // Item kinds: {k:'ch', v, f:{italic,bold,font}, mode}, {k:'s', type, data, slots:[[items]...], rows?}
  function Parser(src) {
    this.toks = tokenize(src);
    this.i = 0;
    // ONLYOFFICE/Word LaTeX marks italic letters with U+1D4xx; plain letters are then upright
    this.office = this.toks.some(function (t) { return t.styled; });
    this.fmtStack = [{ bold: false, italic: null, mode: 'Math', alphabet: null }];
  }
  Parser.prototype.peek = function (o) { return this.toks[this.i + (o || 0)]; };
  Parser.prototype.next = function () { return this.toks[this.i++]; };
  Parser.prototype.skipWs = function () { while (this.peek() && this.peek().t === 'ws') this.i++; };
  Parser.prototype.fmt = function () { return this.fmtStack[this.fmtStack.length - 1]; };
  Parser.prototype.withFmt = function (patch, fn) {
    var f = Object.assign({}, this.fmt(), patch);
    this.fmtStack.push(f);
    try { return fn(); } finally { this.fmtStack.pop(); }
  };
  Parser.prototype.chars = function (text, opts) {
    var out = [], f = this.fmt();
    Array.from(text).forEach(function (ch) {
      var c = f.alphabet ? mapAlphabet(f.alphabet, ch) : ch;
      out.push({ k: 'ch', v: c, bold: f.bold, italic: opts && opts.italic != null ? opts.italic : f.italic, mode: (opts && opts.mode) || f.mode, upright: opts && opts.upright });
    });
    return out;
  };
  /** parse a {group} or single token argument */
  Parser.prototype.arg = function () {
    this.skipWs();
    var t = this.peek();
    if (!t) return [];
    if (t.t === '{') { this.next(); var r = this.list('}'); return r; }
    return this.atom() || [];
  };
  Parser.prototype.optArg = function () {
    this.skipWs();
    if (this.peek() && this.peek().t === '[') {
      this.next();
      return this.list(']');
    }
    return null;
  };
  /** raw text of a {group} (for \text, \operatorname, \begin) */
  Parser.prototype.rawArg = function () {
    this.skipWs();
    var t = this.peek();
    if (!t) return '';
    if (t.t !== '{') { this.next(); return t.v || ''; }
    this.next();
    var depth = 1, s = '';
    while (this.peek()) {
      var x = this.next();
      if (x.t === '{') { depth++; s += '{'; continue; }
      if (x.t === '}') { depth--; if (!depth) break; s += '}'; continue; }
      if (x.t === 'ws') { s += ' '; continue; }
      if (x.t === 'cmd') {
        var sym = symbolFor(x.v);
        if (x.v.length === 1 && !/[A-Za-z]/.test(x.v)) s += (x.v === ' ' ? ' ' : x.v);
        else s += sym != null ? sym : '\\' + x.v;
        continue;
      }
      s += x.v != null ? x.v : x.t;
    }
    return s;
  };
  /** parse until a closing token (or end); handles rows (\\) and cells (&) when inRows */
  Parser.prototype.list = function (close, inRows) {
    var items = [], rows = [], cells = [];
    while (this.peek()) {
      var t = this.peek();
      if (close && t.t === close) { this.next(); break; }
      if (close === 'end' && t.t === 'cmd' && t.v === 'end') break;
      if (close === 'right' && t.t === 'cmd' && (t.v === 'right' || t.v === 'middle')) break;
      if (t.t === '}' && close !== '}') { this.next(); continue; }
      if (inRows && t.t === 'cmd' && (t.v === '\\' || t.v === 'cr' || t.v === 'newline')) {
        this.next(); this.optArg(); cells.push(items); rows.push(cells); cells = []; items = []; continue;
      }
      if (inRows && t.t === '&') { this.next(); cells.push(items); items = []; continue; }
      if (!inRows && t.t === 'cmd' && t.v === '\\') { this.next(); items.push({ k: 'nl' }); continue; }
      if (t.t === '&') { this.next(); continue; }
      var a = this.atomWithScripts(items);
      if (a) items = items.concat(a);
    }
    if (inRows) { cells.push(items); rows.push(cells); return rows; }
    return this.postProcess(items);
  };
  /** n-ary operators take the following expression as their main argument */
  Parser.prototype.postProcess = function (items) {
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.k === 's' && it.type === 'SignComposite' && it.pendingMain) {
        var main = [], j = i + 1, isInt = /Integral/.test(it.data[1]);
        if (items[j] && items[j].k === 'grp') { main = items[j].items; j++; }
        else {
          while (j < items.length) {
            var x = items[j];
            if (x.k === 'nl') break;
            if (x.k === 'ch' && /[=<>≤≥≠≈≡⇒⇔→,;]/.test(x.v) && x.mode !== 'Text') break;
            if (!isInt && x.k === 'ch' && /[+−\-]/.test(x.v) && main.length) break;
            main.push(x); j++;
          }
        }
        it.slots[it.mainSlot] = this.postProcess(flattenGroups(main));
        delete it.pendingMain;
        out.push(it);
        i = j - 1;
        continue;
      }
      out.push(it);
    }
    return mergeTextSpaces(flattenGroups(out));
  };
  /** a non-breaking space between two text-mode words belongs to the text */
  function mergeTextSpaces(items) {
    for (var i = 1; i < items.length - 1; i++) {
      var a = items[i - 1], b = items[i], c = items[i + 1];
      if (b.k === 'ch' && b.v === '\u00A0' && a.k === 'ch' && a.mode === 'Text' && c.k === 'ch' && c.mode === 'Text') { b.v = ' '; b.mode = 'Text'; }
    }
    return items;
  }
  function flattenGroups(items) {
    var out = [];
    items.forEach(function (it) { if (it.k === 'grp') out = out.concat(it.items); else out.push(it); });
    return out;
  }
  /** an atom followed by any number of ^ _ ' scripts */
  Parser.prototype.atomWithScripts = function (prev) {
    var base = this.atom();
    if (base == null) return null;
    var sub = null, sup = null, primes = 0;
    while (true) {
      var save = this.i;
      this.skipWs();
      var t = this.peek();
      if (t && t.t === "'") { this.next(); primes++; continue; }
      if (t && t.t === '^' && sup == null) { this.next(); sup = this.scriptArg(); continue; }
      if (t && t.t === '_' && sub == null) { this.next(); sub = this.scriptArg(); continue; }
      if (t && t.t === 'cmd' && (t.v === 'limits' || t.v === 'nolimits')) { this.next(); this.limitsMode = t.v; continue; }
      if (t && t.t === 'cmd' && (t.v === 'below' || t.v === 'above')) {
        // Office LaTeX: base\below{x} / base\above{x}
        this.next();
        var lim = this.arg();
        var arrowMap = { '\u2192': 'RightArrow', '\u2190': 'LeftArrow', '\u2194': 'DoubleArrow', '\u21C4': 'RightLeftArrow', '\u21CC': 'RightLeftHarpoon' };
        if (base.length === 1 && base[0].k === 'ch' && arrowMap[base[0].v]) {
          base = [{ k: 's', type: 'Arrow', data: [arrowMap[base[0].v], t.v === 'below' ? 'Bottom' : 'Top'], slots: [lim] }];
          continue;
        }
        base = [{ k: 's', type: 'Composite', data: t.v === 'below' ? 'Bottom' : 'Top', slots: [this.postProcess(base), lim] }];
        continue;
      }
      this.i = save;
      break;
    }
    if (sub && !sub.length) sub = null;
    if (sup && !sup.length) sup = null;
    if (primes) sup = (sup || []).concat(this.chars('′″‴'.charAt(Math.min(primes, 3) - 1) || '′', { italic: false }));
    // scripts on an n-ary operator become its limits
    if (base.length === 1 && base[0].k === 's' && base[0].type === 'SignComposite' && base[0].pendingMain) {
      var n = base[0], isInt = /Integral/.test(n.data[1]), lm = this.limitsMode; this.limitsMode = null;
      var under = lm === 'limits' || (!isInt && lm !== 'nolimits' && this.displayLimits !== false);
      var pos = sub && sup ? (under ? 'BottomAndTop' : 'SubAndSuper') : sub ? (under ? 'Bottom' : 'Sub') : sup ? (under ? 'BottomAndTop' : 'SubAndSuper') : 'None';
      n.data = [pos, n.data[1]];
      // slot order of SignComposite: [bottom, top, main] (only existing ones)
      if (pos === 'None') { n.slots = [[]]; n.mainSlot = 0; }
      else if (pos === 'Bottom' || pos === 'Sub') { n.slots = [sub || [], []]; n.mainSlot = 1; }
      else { n.slots = [sub || [], sup || [], []]; n.mainSlot = 2; }
      return base;
    }
    // limit-like functions (\lim_{x\to 0}) -> Composite Bottom like MathType
    if (sub && !sup && base.length && base.isLimitFunc && this.limitsMode !== 'nolimits') {
      this.limitsMode = null;
      return [{ k: 's', type: 'Composite', data: 'Bottom', slots: [base, sub] }];
    }
    this.limitsMode = null;
    var emptyBase = base.length === 0 || (base.length === 1 && base[0].k === 'grp' && !base[0].items.length);
    if ((sub || sup) && emptyBase) { // {}_n^k C  or Office  _n^k C  -> scripts on the left of the next item
      if (sub && sup) return [{ k: 's', type: 'SubAndSuper', data: 'Left', slots: [sup, sub] }];
      return [{ k: 's', type: sup ? 'Super' : 'Sub', data: 'Left', slots: [sup || sub] }];
    }
    if (sub || sup) {
      var res = base.slice();
      if (sub && sup) res.push({ k: 's', type: 'SubAndSuper', data: 'Right', slots: [sup, sub] });
      else if (sup) res.push({ k: 's', type: 'Super', data: 'Right', slots: [sup] });
      else res.push({ k: 's', type: 'Sub', data: 'Right', slots: [sub] });
      if (base.length > 1 && !base.isGroup) {
        // only the last element of a multi-char atom is the base: x^2 in "ab^2" -> fine as-is
      }
      return res;
    }
    return base;
  };
  Parser.prototype.scriptArg = function () {
    this.skipWs();
    var t = this.peek();
    if (t && t.t === '{') { this.next(); return this.list('}'); }
    if (t && t.t === 'ch') { this.next(); return this.chars(t.v, defaultItalic(t.v, this.fmt())); }
    return this.atom() || [];
  };
  function defaultItalic(ch, f) {
    if (f.mode === 'Text') return { italic: false, mode: 'Text' };
    if (f.italic != null) return { italic: f.italic };
    return { italic: /[A-Za-z]/.test(ch) };
  }
  Parser.prototype.atom = function () {
    var t = this.next(), self = this;
    if (!t) return null;
    if (t.t === 'ws') return this.fmt().mode === 'Text' ? this.chars(' ', { italic: false }) : [];
    if (t.t === '{') { var g = this.list('}'); var grp = [{ k: 'grp', items: g }]; grp.isGroup = true; return g.length ? grp : [{ k: 'grp', items: [] }]; }
    if (t.t === '}') return [];
    if (t.t === '[' || t.t === ']') return this.chars(t.t, { italic: false });
    if (t.t === '^' || t.t === '_') { this.i--; return []; } // script without base (prescript)
    if (t.t === 'ch' && t.styled) {
      return this.chars(t.v, { italic: t.italic }).map(function (c) { c.bold = c.bold || t.bold; return c; });
    }
    if (t.t === 'ch' && this.office && /\p{L}/u.test(t.v) && !/[\u0370-\u03FF]/.test(t.v) && this.fmt().mode !== 'Text') {
      // a run of upright letters: function name, or text (Vietnamese words)
      var w = t.v;
      while (this.peek() && this.peek().t === 'ch' && !this.peek().styled && /\p{L}/u.test(this.peek().v) && !/[\u0370-\u03FF]/.test(this.peek().v)) w += this.next().v;
      if (FUNCS.indexOf(w) >= 0) return this.funcName(w);
      if (w.length === 1) return this.chars(w, { italic: false });
      return this.chars(w, { italic: false, mode: 'Text' });
    }
    if (t.t === 'ch') {
      if (NARY_CHARS[t.v]) return this.nary(NARY_CHARS[t.v]);
      if (COMBINING_TO_ACCENT[t.v]) return [{ k: 'acc', v: COMBINING_TO_ACCENT[t.v] }];
      if (/[0-9]/.test(t.v)) {
        var s = t.v;
        while (this.peek() && this.peek().t === 'ch' && /[0-9.,]/.test(this.peek().v) && !(this.peek().v === ',' && !/[0-9]/.test((this.peek(1) || {}).v || ''))) s += this.next().v;
        return this.chars(s, { italic: false });
      }
      if (t.v === '-') return this.chars('−', { italic: false });
      return this.chars(t.v, defaultItalic(t.v, this.fmt()));
    }
    if (t.t === 'cmd') return this.command(t);
    void self;
    return [];
  };
  Parser.prototype.nary = function (name) {
    var info = NARY[name];
    return [{ k: 's', type: 'SignComposite', data: ['None', info[0]], slots: [[]], mainSlot: 0, pendingMain: true }];
  };
  Parser.prototype.funcName = function (name) {
    var r = this.chars(name, { italic: false, upright: true });
    if (LIMIT_FUNCS.indexOf(name) >= 0) r.isLimitFunc = true;
    // Office LaTeX writes the argument of a function in braces: \sin{x}
    return r;
  };
  Parser.prototype.command = function (t) {
    var c = t.v, self = this, a, b, opt;
    if (c === '\\') return [{ k: 'nl' }];
    if (SPACES[c] != null) return SPACES[c] ? this.chars(SPACES[c].replace(/ /g, ' '), { italic: false }) : [];
    if (IGNORED.indexOf(c) >= 0) {
      if (c === 'left') return this.leftRight();
      if (c === 'vphantom' || c === 'phantom' || c === 'hphantom' || c === 'label' || c === 'tag') { this.arg(); return []; }
      if (c === 'kern' || c === 'mkern') { while (this.peek() && (this.peek().t === 'ch' || this.peek().t === 'cmd' && /^(em|ex|mu)$/.test(this.peek().v))) { this.next(); if (/[a-z]/.test((this.toks[this.i - 1].v || '').slice(-1))) break; } return []; }
      if (/^(big|Big|bigg|Bigg)[lr]?$/.test(c)) { var d = this.next(); return this.chars(delimChar(d), { italic: false }); }
      if (c === 'limits' || c === 'nolimits') { this.limitsMode = c; return []; }
      if (c === 'displaystyle') { this.displayLimits = true; return []; }
      return [];
    }
    if (NARY[c]) return this.nary(c);
    if (FUNCS.indexOf(c) >= 0) return this.funcName(c);
    switch (c) {
      case 'frac': case 'dfrac': case 'cfrac': a = this.arg(); b = this.arg(); return [S('Division', 'DivRegular', [a, b])];
      case 'tfrac': a = this.arg(); b = this.arg(); return [S('Division', 'DivRegularSmall', [a, b])];
      case 'sfrac': case 'nicefrac': a = this.arg(); b = this.arg(); return [S('Division', 'DivSlanted', [a, b])];
      case 'binom': case 'dbinom': case 'tbinom': a = this.arg(); b = this.arg();
        return [S('LeftRightBracket', ['LeftRound', 'RightRound'], [[S('Division', 'DivNoBar', [a, b])]])];
      case 'over': case 'atop': case 'choose': return [{ k: 'infix', v: c }];
      case 'sqrt': opt = this.optArg(); a = this.arg(); return opt && opt.length ? [S('nRoot', null, [opt, a])] : [S('SquareRoot', null, [a])];
      case 'root': // Office LaTeX: \root{n}\of{x}
        a = this.arg(); this.skipWs(); if (this.peek() && this.peek().t === 'cmd' && this.peek().v === 'of') this.next(); b = this.arg();
        return [S('nRoot', null, [a, b])];
      case 'text': case 'textrm': case 'mbox': case 'textnormal': case 'hbox': case 'textup': case 'textit': case 'textbf': case 'fbox':
        if (c === 'fbox') return [S('Box', 'All', [this.chars(this.rawArg(), { mode: 'Text', italic: false })])];
        return this.withFmt({ mode: 'Text', italic: c === 'textit', bold: c === 'textbf' || this.fmt().bold }, function () { return self.chars(self.rawArg(), { mode: 'Text', italic: c === 'textit' }); });
      case 'operatorname': return this.funcName(this.rawArg().replace(/\s/g, ''));
      case 'mathrm': case 'rm': case 'mathup': case 'mathnormal':
        if (c === 'rm') { this.fmt().italic = false; return []; }
        return this.withFmt({ italic: false }, function () { return self.arg(); });
      case 'mathit': case 'it': return this.withFmt({ italic: true }, function () { return self.arg(); });
      case 'mathbf': case 'bf': case 'textbf': case 'bm': case 'boldsymbol': case 'pmb':
        return this.withFmt({ bold: true, italic: (c === 'boldsymbol' || c === 'bm') ? null : false }, function () { return self.arg(); });
      case 'mathbb': case 'mathcal': case 'mathscr': case 'mathfrak': case 'Bbb':
        return this.withFmt({ alphabet: c === 'Bbb' ? 'mathbb' : c, italic: false }, function () { return self.arg(); });
      case 'mathsf': case 'mathtt': return this.withFmt({ italic: false }, function () { return self.arg(); });
      case 'overbrace': case 'underbrace': case 'overbracket': case 'underbracket': {
        a = this.arg(); this.skipWs();
        var lab = [], top = c.indexOf('over') === 0, nt = this.peek();
        if (nt && (nt.t === (top ? '^' : '_'))) { this.next(); lab = this.scriptArg(); }
        else if (nt && nt.t === 'cmd' && (nt.v === 'above' || nt.v === 'below')) { this.next(); lab = this.arg(); }
        var st = (top ? 'Top' : 'Bottom') + (/brace/.test(c) ? 'Curly' : 'Square');
        return [S(top ? 'TopBracket' : 'BottomBracket', st, top ? [lab, a] : [a, lab])];
      }
      case 'boxed': case 'rect': case 'framebox': return [S('Box', 'All', [this.arg()])];
      case 'overset': case 'stackrel': a = this.arg(); b = this.arg(); return [S('Composite', 'Top', [b, a])];
      case 'underset': a = this.arg(); b = this.arg(); return [S('Composite', 'Bottom', [b, a])];
      case 'xrightarrow': case 'xleftarrow': case 'xleftrightarrow': case 'xRightarrow': case 'xrightleftharpoons': {
        opt = this.optArg(); a = this.arg();
        var at = { xrightarrow: 'RightArrow', xleftarrow: 'LeftArrow', xleftrightarrow: 'DoubleArrow', xRightarrow: 'RightArrow', xrightleftharpoons: 'RightLeftHarpoon' }[c];
        if (opt && opt.length && a.length) return [S('Arrow', [at, 'BottomAndTop'], [a, opt])];
        if (opt && opt.length) return [S('Arrow', [at, 'Bottom'], [opt])];
        return [S('Arrow', [at, 'Top'], [a])];
      }
      case 'begin': return this.environment(this.rawArg());
      case 'array': case 'eqarray': { // Office LaTeX: \array{a\\b}
        this.skipWs(); this.next();
        var rows = this.list('}', true);
        return [{ k: 'rows', rows: rows.map(function (r) { return [].concat.apply([], r); }) }];
      }
      case 'matrix': case 'pmatrix': case 'bmatrix': case 'vmatrix': case 'Vmatrix': case 'Bmatrix': {
        this.skipWs(); this.next();
        return this.matrixFrom(this.list('}', true), c);
      }
      case 'middle': { var d2 = this.next(); return this.chars(delimChar(d2), { italic: false }); }
      case 'not': { var nx = this.atom() || []; if (nx.length === 1 && nx[0].k === 'ch') nx[0].v = negate(nx[0].v); return nx; }
      case 'color': case 'textcolor': { var col = this.rawArg(); a = this.arg(); a.forEach(function (x) { if (x.k === 'ch') x.color = col; }); return a; }
      case 'mathop': case 'mathbin': case 'mathrel': case 'mathord': case 'mathopen': case 'mathclose': case 'mathpunct': case 'mathinner': return this.arg();
      case 'raise': case 'lower': case 'raisebox': while (this.peek() && this.peek().t === 'ch') this.next(); return [];
    }
    if (ACCENTS_STRUCT[c] || ACCENT_CHARS[c]) {
      a = this.arg();
      var single = a.length === 1 && a[0].k === 'ch';
      if (ACCENT_CHARS[c] && (single || !ACCENTS_STRUCT[c])) {
        if (a.length) { var last = a[a.length - 1]; if (last.k === 'ch') { last.decos = (last.decos || []).concat([{ type: 'Unicode', position: 'Top', unicode: ACCENT_CHARS[c] }]); } }
        return a;
      }
      var ds = ACCENTS_STRUCT[c];
      return [S('Decorated', ds, [a])];
    }
    var sym = symbolFor(c);
    if (sym != null) {
      if (NARY_CHARS[sym]) return this.nary(NARY_CHARS[sym]);
      var isLetter = /^\p{L}$/u.test(sym) && /[Ͱ-Ͽ]/.test(sym);
      var lower = /[α-ωϑϕϖϵ]/.test(sym);
      return this.chars(sym, { italic: this.fmt().italic != null ? this.fmt().italic : (isLetter && lower && !!(KME.LatexImport.options.italicGreek)) });
    }
    // unknown command: keep its name visibly
    return this.chars('\\' + c, { italic: false });
  };
  function S(type, data, slots) { return { k: 's', type: type, data: data, slots: slots }; }
  function negate(ch) { var m = { '=': '≠', '<': '≮', '>': '≯', '∈': '∉', '≤': '≰', '≥': '≱', '≡': '≢', '⊂': '⊄', '⊃': '⊅', '∼': '≁' }; return m[ch] || ch + '̸'; }
  function delimChar(d) {
    if (!d) return '';
    if (d.t === 'ch') return d.v;
    if (d.t === '[' || d.t === ']') return d.t;
    if (d.t === 'cmd') { var m = { '{': '{', '}': '}', '|': '‖', langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', vert: '|', Vert: '‖', lbrace: '{', rbrace: '}', lvert: '|', rvert: '|', mid: '|' }; return m[d.v] != null ? m[d.v] : ''; }
    return '';
  }
  function delimKey(d) {
    if (!d) return '.';
    if (d.t === 'ch') return d.v;
    if (d.t === '[' || d.t === ']') return d.t;
    if (d.t === 'cmd') return d.v === '{' || d.v === '}' || d.v === '|' ? '\\' + d.v : '\\' + d.v;
    return '.';
  }
  Parser.prototype.leftRight = function () {
    this.skipWs();
    var ld = delimKey(this.next());
    var inner = [], middle = null;
    var parts = [];
    while (true) {
      var content = this.list('right');
      parts.push(content);
      var t = this.peek();
      if (!t) break;
      this.next();
      if (t.v === 'middle') { this.skipWs(); middle = delimKey(this.next()); continue; }
      break; // \right
    }
    this.skipWs();
    var rd = delimKey(this.next());
    inner = parts[0];
    var lt = ld === '.' ? null : bracketType(ld, true), rt = rd === '.' ? null : bracketType(rd, false);
    if (parts.length === 2 && (ld === '\\langle' || ld === '⟨') && (rd === '\\rangle' || rd === '⟩') && middle) {
      return [S('DoubleArrowBarBracket', null, [parts[0], parts[1]])];
    }
    if (parts.length > 1) { // flatten extra \middle parts
      inner = parts[0];
      for (var k = 1; k < parts.length; k++) inner = inner.concat(this.chars(delimChar({ t: 'cmd', v: middle.replace(/^\\/, '') }) || middle, { italic: false }), parts[k]);
    }
    if (lt && rt) return [S('LeftRightBracket', [lt, rt], [inner])];
    if (lt) return [S('LeftBracket', lt, [inner])];
    if (rt) return [S('RightBracket', rt, [inner])];
    return inner;
  };
  Parser.prototype.matrixFrom = function (rows, kind) {
    // drop a trailing empty row (a\\b\\)
    if (rows.length > 1 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0].length === 0) rows.pop();
    var cols = Math.max.apply(null, rows.map(function (r) { return r.length; }));
    // ONLYOFFICE stores multi-line equations / cases as a one-column matrix: read them back as lines
    if (cols === 1 && (kind === 'matrix' || kind === 'array') && rows.length > 1) return [{ k: 'rows', rows: rows.map(function (r) { return r[0]; }) }];
    var cells = [];
    rows.forEach(function (r) { for (var j = 0; j < cols; j++) cells.push(r[j] || []); });
    var m = S('Matrix', [rows.length, cols], cells);
    var br = { pmatrix: ['LeftRound', 'RightRound'], bmatrix: ['LeftSquare', 'RightSquare'], Bmatrix: ['LeftCurly', 'RightCurly'], vmatrix: ['LeftBar', 'RightBar'], Vmatrix: ['LeftDoubleBar', 'RightDoubleBar'] }[kind];
    return br ? [S('LeftRightBracket', br, [[m]])] : [m];
  };
  Parser.prototype.environment = function (name) {
    var env = name.replace(/\*$/, ''), self = this;
    if (env === 'array' || env === 'tabular') this.rawArg(); // column spec
    var rows = this.list('end', true);
    if (this.peek() && this.peek().t === 'cmd' && this.peek().v === 'end') { this.next(); this.rawArg(); }
    switch (env) {
      case 'matrix': case 'pmatrix': case 'bmatrix': case 'Bmatrix': case 'vmatrix': case 'Vmatrix': case 'smallmatrix':
        return this.matrixFrom(rows, env);
      case 'array':
        if (rows.some(function (r) { return r.length > 1; })) return this.matrixFrom(rows, 'matrix');
        return [{ k: 'rows', rows: rows.map(function (r) { return [].concat.apply([], r); }) }];
      case 'cases': case 'dcases': case 'rcases': {
        var lines = rows.map(function (r) { return r.reduce(function (acc, c, i) { return i ? acc.concat(self.chars('  ', { italic: false }), c) : c; }, []); });
        var rc = { k: 'rows', rows: lines };
        return env === 'rcases' ? [S('RightBracket', 'RightCurly', [[rc]])] : [S('LeftBracket', 'LeftCurly', [[rc]])];
      }
      default: // aligned, align, gathered, split, equation, eqnarray, multline ...
        return [{ k: 'rows', rows: rows.map(function (r) { return [].concat.apply([], r); }), top: true }];
    }
  };

  // ------------------------------------------------------------------ infix \over / \atop
  function resolveInfix(items) {
    var idx = items.findIndex(function (x) { return x.k === 'infix'; });
    if (idx < 0) return items;
    var op = items[idx].v;
    var a = items.slice(0, idx), b = resolveInfix(items.slice(idx + 1));
    var t = op === 'over' ? 'DivRegular' : 'DivNoBar';
    var f = S('Division', t, [a, b]);
    return op === 'choose' ? [S('LeftRightBracket', ['LeftRound', 'RightRound'], [[f]])] : [f];
  }

  // ------------------------------------------------------------------ builder: items -> model
  function buildRowContainer(owner, rc, items) {
    items = resolveInfix(items);
    // split into lines on {k:'nl'} or a top-level rows block
    var lines = [[]];
    items.forEach(function (it) {
      if (it.k === 'nl') lines.push([]);
      else if (it.k === 'rows' && items.length === 1) { lines = it.rows.slice(); if (it.align) rc.hAlignment = it.align; }
      else lines[lines.length - 1].push(it);
    });
    rc.childEquations = [];
    lines.forEach(function (line) {
      var row = new KME.EquationRow(owner, rc);
      row.fontSize = rc.fontSize;
      rc.childEquations.push(row);
      fillRow(owner, row, resolveInfix(line));
    });
    if (!rc.childEquations.length) rc.childEquations.push(new KME.EquationRow(owner, rc));
    rc.activeChild = rc.childEquations[0];
    rc.childEquations[0].moveToStart();
  }
  function fillRow(owner, row, items) {
    var text = row.childEquations[row.childEquations.length - 1];
    text.moveToEnd();
    items.forEach(function (it) {
      if (it.k === 'grp') { fillRow(owner, row, resolveInfix(it.items)); text = row.childEquations[row.childEquations.length - 1]; return; }
      if (it.k === 'ch') {
        var f = KME.Fmt.make('STIXGeneral', it.mode === 'Text' ? !!it.italic : (it.italic == null ? /[A-Za-z]/.test(it.v) : it.italic), !!it.bold, false, it.color || null);
        text.insertFormatted(it.v, [f], [it.mode === 'Text' ? 'Text' : 'Math'], (it.decos || []).map(function (d) { return { type: d.type, index: 0, position: d.position, unicode: d.unicode }; }));
        return;
      }
      if (it.k === 'acc') { // combining accent following a character
        if (text.textLength) text.decorations.push({ type: 'Unicode', index: text.textLength - 1, position: 'Top', unicode: ACCENT_CHARS[it.v] || 'ˆ' });
        return;
      }
      if (it.k === 'rows') { // nested multi-line block inside a row -> rows of the enclosing slot are not possible, use a 1-column matrix
        var m = KME.createEquation(owner, row, 'Matrix', [it.rows.length, 1]);
        row.activeChild = text;
        row.insertStructure(m, true);
        it.rows.forEach(function (r, i) { buildRowContainer(owner, m.childEquations[i], r); });
        m.childEquations.forEach(function (c) { c.hAlignment = it.align || 'Left'; });
        text = row.childEquations[row.childEquations.length - 1];
        return;
      }
      if (it.k === 's') {
        var eq;
        if (it.type === 'Division' && it.data === 'DivNoBar') eq = new KME.Nodes.DivRegular(owner, row, 0, false);
        else eq = KME.createEquation(owner, row, it.type, it.data);
        if (!eq) return;
        row.activeChild = text;
        row.insertStructure(eq, true);
        var slots = eq.slots;
        var src = it.slots || [];
        // map parser slot order to the structure's slot order
        var order = slotOrder(it, eq);
        order.forEach(function (si, k) {
          var content = src[k] || [];
          if (si == null || !slots[si]) return;
          // a slot whose content is a single rows block becomes a multi-line slot (cases)
          if (content.length === 1 && content[0].k === 'rows') {
            buildRowContainer(owner, slots[si], [content[0]]);
          } else buildRowContainer(owner, slots[si], content);
        });
        eq.recalcAll ? eq.recalcAll() : eq.calculateSize();
        text = row.childEquations[row.childEquations.length - 1];
      }
    });
    row.calculateSize();
  }
  /** parser slot index k -> structure slot index */
  function slotOrder(it, eq) {
    switch (it.type) {
      case 'nRoot': return [0, 1]; // [index, radicand] == NRoot.slots [nth, inside]
      case 'SignComposite': return it.slots.map(function (_, i) { return i; });
      case 'Composite': { // parser: [main, limit]; eq.slots: [main, top?, bottom?]
        return [0, 1];
      }
      case 'TopBracket': return [0, 1]; // [label(top), main(bottom)] == [topEquation, bottomEquation]
      case 'BottomBracket': return [0, 1];
      case 'Arrow': return [0, 1];
      default: return it.slots.map(function (_, i) { return i; });
    }
  }

  /**
   * Parse LaTeX into an EquationRoot (replacing its content).
   * Accepts $...$, \[...\], \(...\) wrappers.
   */
  function parseInto(root, latex) {
    var src = String(latex || '').trim()
      .replace(/^\$\$([\s\S]*)\$\$$/, '$1').replace(/^\$([\s\S]*)\$$/, '$1')
      .replace(/^\\\[([\s\S]*)\\\]$/, '$1').replace(/^\\\(([\s\S]*)\\\)$/, '$1');
    var p = new Parser(src);
    var items = p.list(null);
    var c = new KME.RowContainer(root, null, 0.3);
    c.applySymbolGap = true;
    c.fontSize = root.baseFontSize;
    buildRowContainer(root, c, items);
    return c;
  }
  /** build an item list (from the LaTeX parser or another importer, e.g. MTEF) into a new RowContainer */
  function buildItems(root, items) {
    var c = new KME.RowContainer(root, null, 0.3);
    c.applySymbolGap = true;
    c.fontSize = root.baseFontSize;
    buildRowContainer(root, c, items);
    return c;
  }
  function loadItems(root, items) {
    root.pushUndo();
    var c = buildItems(root, items);
    root.container = c;
    root.anchor = null;
    root.layout();
    c.moveToEnd();
    root.layout();
    root.onChange();
  }
  function load(root, latex) {
    root.pushUndo();
    var c = parseInto(root, latex);
    root.container = c;
    root.anchor = null;
    root.layout();
    c.moveToEnd();
    root.layout();
    root.onChange();
  }

  KME.LatexImport = { tokenize: tokenize, parseInto: parseInto, load: load, buildItems: buildItems, loadItems: loadItems, options: { italicGreek: false } };
})(window.KME = window.KME || {});
