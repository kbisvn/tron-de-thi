/*
 * KBIS Math Editor — model -> LaTeX.
 * dialect 'original': 1:1 port of Editor/Helper/LatexConverter.cs + each ToLatex()
 *                      (Jack251970/Math-Editor, MIT), used for "Copy as LaTeX".
 * dialect 'standard': plain amsmath LaTeX that ONLYOFFICE's LaTeX parser and
 *                      most tools understand (used for insertion fallback / export).
 */
(function (KME) {
  'use strict';

  // ---------- symbol mapping (LatexConverter.LoadPredefinedLatexUnicodeMapping) ----------
  var CHAR2LATEX = null;
  var PREDEFINED = {
    '{': '\\{ ', '}': '\\} ',
    '\u2211': '\\sum', '\u220F': '\\prod', '\u2210': '\\coprod', '\u22C2': '\\bigcap', '\u22C3': '\\bigcup',
    '\u222B': '\\int', '\u222C': '\\iint', '\u222D': '\\iiint', '\u222E': '\\oint',
    '\u222F': '\\mathop{{\\int\\!\\!\\!\\!\\!\\int}\\mkern-21mu \\bigcirc}',
    '\u2230': '\\mathop{{\\int\\!\\!\\!\\!\\!\\int\\!\\!\\!\\!\\!\\int}\\mkern-31.2mu \\bigodot}',
    '\u2232': '\\mathop{\\int\\mkern-20.8mu \\circlearrowleft}',
    '\u2233': '\\mathop{\\int\\mkern-20.8mu \\circlearrowright}',
    '-': '{\\rm{ - }}'
  };
  // standard-dialect preferences (more common command names)
  var STANDARD = {
    '\u00B7': '\\cdot', '\u22C5': '\\cdot', '\u2192': '\\rightarrow', '\u2190': '\\leftarrow', '\u2194': '\\leftrightarrow',
    '\u21D2': '\\Rightarrow', '\u21D0': '\\Leftarrow', '\u21D4': '\\Leftrightarrow', '\u2264': '\\le', '\u2265': '\\ge',
    '\u2260': '\\ne', '\u2212': '-', '\u2032': "'", '\u2033': "''", '\u2034': "'''",
    '\u2115': '\\mathbb{N}', '\u2124': '\\mathbb{Z}', '\u211A': '\\mathbb{Q}', '\u211D': '\\mathbb{R}', '\u2102': '\\mathbb{C}',
    '\u222F': '\\oiint', '\u2230': '\\oiiint', '\u2232': '\\varointclockwise', '\u2233': '\\ointctrclockwise',
    '\u2205': '\\varnothing', '\u2026': '\\ldots', '\u22EF': '\\cdots', '\u00A0': '~', '\u2061': '',
    '\u2220': '\\angle', '\u25B3': '\\triangle', '\u2206': '\\Delta', '\u00B0': '^{\\circ}', '\u2225': '\\parallel', '\u22A5': '\\perp'
  };
  function buildMap() {
    if (CHAR2LATEX) return CHAR2LATEX;
    CHAR2LATEX = Object.create(null);
    Object.keys(PREDEFINED).forEach(function (k) { CHAR2LATEX[k] = PREDEFINED[k]; });
    var src = KME.Latex2Unicode || {};
    Object.keys(src).forEach(function (cmd) {
      var v = src[cmd];
      if (v.length === 1 && !(v in CHAR2LATEX)) CHAR2LATEX[v] = cmd;
    });
    return CHAR2LATEX;
  }
  function isLetterCmd(s) { return /^\\[A-Za-z]+$/.test(s); }

  function symbol(ch, convertWrapper, dialect) {
    var map = buildMap();
    if (ch === '{') return convertWrapper ? '\\{ ' : '{';
    if (ch === '}') return convertWrapper ? '\\} ' : '}';
    if (dialect === 'standard') {
      if (ch in STANDARD) return STANDARD[ch];
      if (ch === '-') return '-';
      if (ch === ' ') return '\\,';
      if (/[#$%&_]/.test(ch)) return '\\' + ch;
      if (ch === '\\') return '\\backslash ';
      if (ch === '^') return '\\hat{}';
      if (ch === '~') return '\\sim ';
    }
    var r = map[ch];
    return r != null ? r : ch;
  }
  /** join converted symbols, adding a space after letter commands when needed */
  function joinSym(parts) {
    var out = '';
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (out.length && /\\[A-Za-z]+$/.test(out) && /^[A-Za-z]/.test(p)) out += ' ';
      out += p;
    }
    return out;
  }
  // LatexConverter.ConvertToLatexSymbol(sb, start, count, convertWrapper)
  function convertRange(text, start, count, convertWrapper, dialect) {
    if (count <= 0) return null;
    var parts = [];
    for (var i = start; i < start + count; i++) parts.push(symbol(text[i], convertWrapper, dialect));
    var s = joinSym(parts);
    return count === 1 ? s : '{' + s + '}';
  }
  function wrap(s) { return '{' + (s == null ? '' : s) + '}'; }
  function nz(s) { return s == null ? '' : s; }

  // ---------- text runs (standard dialect) ----------
  function textStandard(t) {
    var s = t.text, out = [], i = 0;
    while (i < s.length) {
      var mode = t.modes[i];
      if (mode === 'Text') {
        var j = i; while (j < s.length && t.modes[j] === 'Text') j++;
        out.push('\\text{' + s.slice(i, j).replace(/([{}\\#$%&_^~])/g, '\\$1') + '}');
        i = j; continue;
      }
      // upright letter run that is a known function name -> \sin
      if (/[A-Za-z]/.test(s[i]) && !t.formats[i].italic) {
        var k = i; while (k < s.length && /[A-Za-z]/.test(s[k]) && !t.formats[k].italic && t.modes[k] !== 'Text') k++;
        var word = s.slice(i, k);
        if (k - i > 1 && KME.FunctionNames.list.indexOf(word) >= 0) {
          var known = ['arccos', 'arcsin', 'arctan', 'arg', 'cos', 'cosh', 'cot', 'coth', 'csc', 'deg', 'det', 'dim', 'exp', 'gcd', 'hom', 'inf', 'ker', 'lg', 'lim', 'ln', 'log', 'max', 'min', 'Pr', 'sec', 'sin', 'sinh', 'sup', 'tan', 'tanh'];
          out.push(known.indexOf(word) >= 0 ? '\\' + word + ' ' : '\\operatorname{' + word + '}');
          while (k < s.length && s[k] === ' ' && t.modes[k] !== 'Text') k++;
        } else out.push(k - i > 1 ? '\\mathrm{' + word + '}' : '\\mathrm{' + word + '}');
        i = k; continue;
      }
      var f = t.formats[i], ch = s[i], sym = symbol(ch, true, 'standard');
      var greekUp = /[\u03B1-\u03C9]/.test(ch) && f.italic;
      if (f.bold) sym = (/[A-Za-z0-9]/.test(ch) ? (f.italic ? '\\boldsymbol{' : '\\mathbf{') : '\\boldsymbol{') + sym + '}';
      void greekUp;
      out.push(sym);
      // character decorations
      var decos = t.decorations.filter(function (d) { return d.index === i; });
      if (decos.length) out[out.length - 1] = decorateLatex(out[out.length - 1], decos);
      i++;
    }
    return joinSym(out);
  }
  var ACCENT_CMD = {
    '\u0307': '\\dot', '\u0308': '\\ddot', '\u20DB': '\\dddot', '\u0302': '\\hat', '\u0303': '\\tilde', '\u0304': '\\bar', '\u0305': '\\bar',
    '\u0306': '\\breve', '\u030C': '\\check', '\u0301': '\\acute', '\u0300': '\\grave', '\u20D7': '\\vec', '\u20D6': '\\overleftarrow',
    '\u20E1': '\\overleftrightarrow', '\u030A': '\\mathring', '\u02D9': '\\dot', '\u00A8': '\\ddot', '\u02C6': '\\hat', '\u02DC': '\\tilde',
    '\u00AF': '\\bar', '\u02D8': '\\breve', '\u02C7': '\\check', '\u2192': '\\vec', '\u2190': '\\overleftarrow', '\u2194': '\\overleftrightarrow',
    '\u02DA': '\\mathring', '\u00B4': '\\acute', '`': '\\grave'
  };
  function decorateLatex(base, decos) {
    var s = base;
    decos.forEach(function (d) {
      if (d.position === 'Top') s = (ACCENT_CMD[d.unicode] || '\\overset{' + d.unicode + '}') + '{' + s + '}';
      else if (d.position === 'Bottom') s = '\\underset{' + symbol(d.unicode, true, 'standard') + '}{' + s + '}';
      else if (d.position === 'TopRight') s = s + '^{' + Array.from(d.unicode).map(function (c) { return symbol(c, true, 'standard'); }).join('') + '}';
      else if (d.position === 'TopLeft') s = '{}^{' + d.unicode + '}' + s;
      else if (d.position === 'Over') s = (d.type === 'Cross' ? '\\xcancel' : d.type === 'LeftCross' ? '\\bcancel' : d.type === 'RightCross' ? '\\cancel' : '\\sout') + '{' + s + '}';
    });
    return s;
  }

  // ---------- nodes ----------
  function rc(n, o) { return node(n, o); }
  function node(n, o) {
    if (!n) return null;
    var std = o.dialect === 'standard', T = n.constructor.typeName;
    switch (T) {
      case 'TextEquation':
        if (!n.text.length) return null;
        return std ? textStandard(n) : convertRange(n.text, 0, n.text.length, true, 'original');
      case 'EquationRow': {
        var s = ''; n.childEquations.forEach(function (c) { var x = node(c, o); if (x) s += (std && s && /\\[A-Za-z]+$/.test(s) && /^[A-Za-z]/.test(x) ? ' ' : '') + x; });
        return n.childEquations.length ? s : null;
      }
      case 'RowContainer': {
        var rows = n.childEquations.map(function (r) { return node(r, o) || ''; });
        if (rows.length === 1) return rows[0];
        if (std) return '\\begin{array}{l}' + rows.join('\\\\') + '\\end{array}';
        var e = '\\begin{array}{l}\n';
        rows.forEach(function (r, i) { e += Array.from(r).map(function (c) { return symbol(c, false, 'original'); }).join('') + (i < rows.length - 1 ? '\\\\' : '') + '\n'; });
        return e + '\\end{array}';
      }
      case 'DivRegular': case 'DivHorizontal': case 'DivSlanted': case 'DivMath': case 'DivTriangle':
        return division(n, o);
      case 'SquareRoot': return '\\sqrt' + (std ? '' : ' ') + wrap(rc(n.insideEquation, o));
      case 'NRoot': return '\\sqrt[' + nz(rc(n.nthRootEquation, o)) + ']' + wrap(rc(n.insideEquation, o));
      case 'LeftRightBracket': return leftRight(n.bracketSign.signType, n.bracketSign2.signType, rc(n.insideEq, o), std);
      case 'LeftBracket': case 'RightBracket': return leftOrRight(n.bracketSign.signType, rc(n.insideEq, o), std);
      case 'DoubleArrowBarBracket':
        if (std) return '\\left\\langle ' + nz(rc(n.leftEquation, o)) + '\\middle|' + nz(rc(n.rightEquation, o)) + '\\right\\rangle ';
        var l = rc(n.leftEquation, o), r = rc(n.rightEquation, o);
        return '\\left\\langle ' + wrap(l) + '\n \\mathrel{\\left | {\\vphantom {' + nz(l) + ' ' + nz(r) + '}}\n\\right. \\kern-\\nulldelimiterspace}\n ' + wrap(r) + ' \\right\\rangle ';
      case 'Sub': return (n.position === 'Left' ? '{}_' : '_') + scriptArg(rc(n.rowContainer, o), std);
      case 'Super': return (n.position === 'Left' ? '{}^' : '^') + scriptArg(rc(n.rowContainer, o), std);
      case 'SubAndSuper': return (n.position === 'Left' ? '{}_' : '_') + scriptArg(rc(n.subEquation, o), std) + '^' + scriptArg(rc(n.superEquation, o), std);
      case 'SignComposite': return sign(n, o);
      case 'Composite': return composite(n, o);
      case 'Decorated': return decorated(n, o);
      case 'Arrow': return arrow(n, o);
      case 'HorizontalBracket': {
        var top = rc(n.topEquation, o), bot = rc(n.bottomEquation, o), t = n.bracketSign.signType;
        if (t === 'TopCurly') return '\\overbrace ' + (std ? wrap(bot) : nz(bot)) + '^' + (std ? wrap(top) : nz(top));
        if (t === 'BottomCurly') return '\\underbrace ' + (std ? wrap(top) : nz(top)) + '_' + (std ? wrap(bot) : nz(bot));
        if (!std) return null;
        if (t === 'TopSquare') return '\\overset{' + nz(top) + '}{\\overline{' + nz(bot) + '}}';
        return '\\underset{' + nz(bot) + '}{\\underline{' + nz(top) + '}}';
      }
      case 'Box': return box(n.boxType, rc(n.insideEq, o), std);
      case 'MatrixEquation': {
        var cells = n.childEquations.map(function (c) { return rc(c, o) || ''; });
        var out = std ? '\\begin{matrix}' : '\\begin{array}{*{20}{c}}\n';
        for (var i = 0; i < n.rows; i++) {
          for (var j = 0; j < n.columns; j++) { out += cells[i * n.columns + j]; if (j < n.columns - 1) out += '&'; }
          if (i < n.rows - 1) out += '\\\\';
          if (!std) out += '\n';
        }
        return out + (std ? '\\end{matrix}' : '\\end{array}');
      }
    }
    return null;
  }
  function scriptArg(s, std) {
    if (!std) return nz(s);
    s = nz(s);
    return (s.length === 1 && /[A-Za-z0-9]/.test(s)) ? s : '{' + s + '}';
  }
  function division(n, o) {
    var std = o.dialect === 'standard', type = n.divType;
    var a = n.topEquation ? rc(n.topEquation, o) : rc(n.insideEquation, o);
    var b = n.bottomEquation ? rc(n.bottomEquation, o) : (n.outerEquation ? rc(n.outerEquation, o) : null);
    if (std) {
      switch (type) {
        case 'DivRegular': case 'DivDoubleBar': case 'DivTripleBar': return '\\frac' + wrap(a) + wrap(b);
        case 'DivRegularSmall': return '\\tfrac' + wrap(a) + wrap(b);
        case 'DivNoBar': return '{' + nz(a) + ' \\atop ' + nz(b) + '}';
        case 'DivSlanted': case 'DivSlantedSmall': return '{}^{' + nz(a) + '}/_{' + nz(b) + '}';
        case 'DivHoriz': case 'DivHorizSmall': return wrap(a) + '/' + wrap(b);
        case 'DivMath': return '\\left)\\overline{' + nz(a) + '}\\right.';
        case 'DivMathWithTop': return '\\overset{' + nz(rc(n.outerEquation, o)) + '}{\\left)\\overline{' + nz(rc(n.insideEquation, o)) + '}\\right.}';
        case 'DivMathInverted': return '\\left)\\underline{' + nz(a) + '}\\right.';
        case 'DivInvertedWithBottom': return '\\underset{' + nz(rc(n.outerEquation, o)) + '}{\\left)\\underline{' + nz(rc(n.insideEquation, o)) + '}\\right.}';
        default: return '\\left|\\underline{' + nz(a) + '}\\right.';
      }
    }
    switch (type) {
      case 'DivMath': return '\\[\\left){\\vphantom{1' + nz(a) + '}}\\right.\n\\!\\!\\!\\!\\overline{\\,\\,\\,\\vphantom 1' + wrap(a) + ' }\\]';
      case 'DivMathWithTop': {
        var ins = rc(n.insideEquation, o), out = rc(n.outerEquation, o);
        return '\\mathop{\\left){\\vphantom{1' + nz(ins) + '}}\\right.\n\\!\\!\\!\\!\\overline{\\,\\,\\,\\vphantom 1' + wrap(ins) + '}}\n\\limits^{\\displaystyle\\hfill\\,\\,\\, ' + nz(out) + '}';
      }
      case 'DivRegular': return '\\frac' + wrap(a) + wrap(b);
      case 'DivRegularSmall': return '{\\textstyle{' + nz(a) + ' \\over ' + nz(b) + '}}';
      case 'DivSlanted': return '{\\raise0.7ex\\hbox{$' + nz(a) + '$} \\!\\mathord{\\left/\n {\\vphantom {' + nz(a) + ' ' + nz(b) + '}}\\right.\\kern-\\nulldelimiterspace}\n\\!\\lower0.7ex\\hbox{$' + nz(b) + '$}}';
      case 'DivSlantedSmall': return '{\\raise0.5ex\\hbox{$\\scriptstyle ' + nz(a) + '\\kern-0.1em/\\kern-0.15em\n\\lower0.25ex\\hbox{$\\scriptstyle ' + nz(b) + '$}}';
      case 'DivHoriz': return '{' + nz(a) + ' \\mathord{\\left/\n {\\vphantom {' + nz(a) + ' ' + nz(b) + '}} \\right.\n \\kern-\\nulldelimiterspace} ' + nz(b) + '}';
      default: return null; // DoubleBar, TripleBar, HorizSmall, Inverted, Triangle: not translatable in the original
    }
  }
  var BR_STD = {
    LeftRound: '(', RightRound: ')', LeftSquare: '[', RightSquare: ']', LeftCurly: '\\{', RightCurly: '\\}',
    LeftAngle: '\\langle ', RightAngle: '\\rangle ', LeftBar: '|', RightBar: '|', LeftDoubleBar: '\\|', RightDoubleBar: '\\|',
    LeftFloor: '\\lfloor ', RightFloor: '\\rfloor ', LeftCeiling: '\\lceil ', RightCeiling: '\\rceil ', LeftSquareBar: '[\\![', RightSquareBar: ']\\!]'
  };
  function leftRight(l, r, inside, std) {
    if (std) {
      if (l === 'LeftSquareBar' && r === 'RightSquareBar') return '\\left[\\kern-0.15em\\left[ ' + nz(inside) + ' \\right]\\kern-0.15em\\right]';
      return '\\left' + BR_STD[l] + nz(inside) + '\\right' + BR_STD[r];
    }
    var W = ' ', i = nz(inside);
    var pairs = {
      'LeftRound|RightRound': '\\left(' + W + i + W + '\\right)',
      'LeftSquare|RightSquare': '\\left[' + W + i + W + '\\right]',
      'LeftCurly|RightCurly': '\\left\\{' + W + i + W + '\\right\\}',
      'LeftAngle|RightAngle': '\\left\\langle' + W + i + W + '\\right\\rangle' + W,
      'LeftBar|RightBar': '\\left|' + W + i + W + '\\right|',
      'LeftDoubleBar|RightDoubleBar': '\\left\\|' + W + i + W + '\\right\\|',
      'LeftFloor|RightFloor': '\\left\\lfloor' + W + i + W + '\\right\\rfloor' + W,
      'LeftCeiling|RightCeiling': '\\left\\lceil' + W + i + W + '\\right\\rceil' + W,
      'LeftSquare|RightRound': '\\left[' + W + i + W + '\\right)',
      'LeftRound|RightSquare': '\\left(' + W + i + W + '\\right]',
      'LeftBar|RightAngle': '\\left|' + W + i + W + '\\right\\rangle' + W,
      'LeftAngle|RightBar': '\\left\\langle' + W + i + W + '\\right|',
      'LeftSquare|LeftSquare': '\\left[' + W + i + W + '\\right[',
      'RightSquare|RightSquare': '\\left]' + W + i + W + '\\right]',
      'RightSquare|LeftSquare': '\\left]' + W + i + W + '\\right[',
      'LeftSquareBar|RightSquareBar': '\\left[\\kern-0.15em\\left[ ' + i + ' \n \\right]\\kern-0.15em\\right]'
    };
    return pairs[l + '|' + r] || ('\\left' + BR_STD[l] + i + '\\right' + BR_STD[r]);
  }
  function leftOrRight(t, inside, std) {
    var i = nz(inside), isLeft = /^Left/.test(t);
    if (t === 'LeftSquareBar') return '\\left[\\kern-0.15em\\left[ ' + i + ' \n \\right.';
    if (t === 'RightSquareBar') return '\\left. ' + i + ' \n \\right]\\kern-0.15em\\right]';
    var b = BR_STD[t];
    if (std) return isLeft ? '\\left' + b + i + '\\right.' : '\\left.' + i + '\\right' + b;
    return isLeft ? '\\left' + b + ' ' + i + ' \\right.' : '\\left. ' + i + ' \\right' + b;
  }
  function sign(n, o) {
    var std = o.dialect === 'standard', ch = KME.SIGN_CHARS[n.symbol];
    var s = std ? ({ '\u222F': '\\oiint', '\u2230': '\\oiiint', '\u2232': '\\varointclockwise', '\u2233': '\\ointctrclockwise' }[ch] || PREDEFINED[ch]) : PREDEFINED[ch];
    var main = rc(n.mainEquation, o), top = n.topEquation ? rc(n.topEquation, o) : null, bot = n.bottomEquation ? rc(n.bottomEquation, o) : null;
    var isInt = /Integral/.test(n.symbol);
    if (std) {
      var lim = (n.position === 'Bottom' || n.position === 'BottomAndTop') ? (isInt ? '\\limits' : '') : ((n.position === 'Sub' || n.position === 'SubAndSuper') && !isInt ? '\\nolimits' : '');
      var r = s + lim;
      if (bot != null || n.bottomEquation) r += '_' + wrap(bot);
      if (n.topEquation) r += '^' + wrap(top);
      return r + ' ' + nz(main);
    }
    switch (n.position) {
      case 'None': return s + ' ' + wrap(main);
      case 'Bottom': return s + '\\limits_' + wrap(bot) + ' ' + wrap(main);
      case 'BottomAndTop': return s + '\\limits_' + wrap(bot) + '^' + wrap(top) + ' ' + wrap(main);
      case 'Sub': return s + '\\nolimits_' + wrap(bot) + ' ' + wrap(main);
      default: return s + '\\nolimits_' + wrap(bot) + '^' + wrap(top) + ' ' + wrap(main);
    }
  }
  function composite(n, o) {
    var std = o.dialect === 'standard';
    var m = rc(n.mainRowContainer, o), t = n.topRow ? rc(n.topRow, o) : null, b = n.bottomRow ? rc(n.bottomRow, o) : null;
    if (std) {
      var mm = nz(m).trim();
      if (/^\\(lim|max|min|sup|inf|det|gcd|Pr)$/.test(mm) && (n.position === 'Bottom' || n.position === 'Sub')) return mm + '_{' + nz(b) + '}';
      switch (n.position) {
        case 'Bottom': return '\\underset{' + nz(b) + '}{' + nz(m) + '}';
        case 'Top': return '\\overset{' + nz(t) + '}{' + nz(m) + '}';
        case 'BottomAndTop': return '\\overset{' + nz(t) + '}{\\underset{' + nz(b) + '}{' + nz(m) + '}}';
        case 'Sub': return '{' + nz(m) + '}_' + wrap(b);
        case 'Super': return '{' + nz(m) + '}^' + wrap(t);
        default: return '{' + nz(m) + '}_' + wrap(b) + '^' + wrap(t);
      }
    }
    var head = '\\mathop ' + nz(m);
    switch (n.position) {
      case 'Bottom': return head + '\\limits_' + nz(b);
      case 'Top': return head + '\\limits^' + nz(t);
      case 'BottomAndTop': return head + '\\limits_' + nz(b) + '^' + nz(t);
      case 'Sub': return head + '\\nolimits_' + nz(b);
      case 'Super': return head + '\\nolimits^' + nz(t);
      default: return head + '\\nolimits_' + nz(b) + '^' + nz(t);
    }
  }
  function decorated(n, o) {
    var std = o.dialect === 'standard', i = rc(n.rowContainer, o), t = n.decorationType, top = n.decorationPosition === 'Top';
    var W = std ? '' : ' ', a = std ? wrap(i) : nz(i);
    switch (t) {
      case 'Tilde': return '\\widetilde' + W + a;
      case 'Hat': return '\\widehat' + W + a;
      case 'Bar': return (top ? '\\overline' : '\\underline') + W + a;
      case 'DoubleBar': return top ? '\\overline{\\overline' + W + nz(i) + '}' : '\\underline{\\underline' + W + nz(i) + '}';
      case 'RightArrow': return (top ? '\\overrightarrow' : '\\underrightarrow') + W + a;
      case 'LeftArrow': return (top ? '\\overleftarrow' : '\\underleftarrow') + W + a;
      case 'DoubleArrow': return (top ? '\\overleftrightarrow' : '\\underleftrightarrow') + W + a;
      case 'Cross': return '\\xcancel' + wrap(i);
      case 'RightCross': return '\\cancel' + wrap(i);
      case 'LeftCross': return '\\bcancel' + wrap(i);
      case 'Parenthesis': return std ? '\\overparen' + wrap(i) : null;
      case 'Tortoise': return std ? '\\overgroup' + wrap(i) : null;
      case 'StrikeThrough': return std ? '\\sout' + wrap(i) : null;
      case 'RightHarpoonUpBarb': return std ? (top ? '\\overrightharpoon' : '\\underrightharpoon') + wrap(i) : null;
      case 'LeftHarpoonUpBarb': return std ? (top ? '\\overleftharpoon' : '\\underleftharpoon') + wrap(i) : null;
      default: return std ? wrap(i) : null;
    }
  }
  function arrow(n, o) {
    var std = o.dialect === 'standard', t = n.arrowType, p = n.equationPosition;
    var r1 = rc(n.rowContainer1, o), r2 = n.rowContainer2 ? rc(n.rowContainer2, o) : null;
    if (t === 'LeftArrow' || t === 'RightArrow') {
      var cmd = t === 'LeftArrow' ? '\\xleftarrow' : '\\xrightarrow';
      if (p === 'Top') return cmd + wrapIf(r1, std);
      if (p === 'Bottom') return cmd + '[' + nz(r1) + ']{}';
      return cmd + '[' + nz(r2) + ']' + wrapIf(r1, std);
    }
    var sym = t === 'DoubleArrow' ? '\\longleftrightarrow' : (t === 'RightLeftArrow' ? '\\leftrightarrows' : (std ? (/Harpoon/.test(t) ? '\\rightleftharpoons' : '\\rightleftarrows') : null));
    if (!sym) return null;
    if (p === 'Top') return '\\overset ' + (std ? wrap(r1) : nz(r1)) + ' ' + sym;
    if (p === 'Bottom') return '\\underset ' + (std ? wrap(r1) : nz(r1)) + ' ' + sym;
    return '\\underset' + (std ? wrap(r2) : nz(r2)) + '{\\overset' + (std ? wrap(r1) : nz(r1)) + ' {' + (t === 'DoubleArrow' || !std ? '\\longleftrightarrow' : sym) + '}}';
  }
  function wrapIf(s, std) { return std ? wrap(s) : nz(s); }
  function box(t, i, std) {
    switch (t) {
      case 'All': return '\\boxed' + wrap(i);
      case 'LeftTop': return '\\left| \\!{\\overline {\\, ' + wrap(i) + ' \\,}} \\right.';
      case 'RightTop': return '\\left. {\\overline {\\, ' + wrap(i) + ' \\,}}\\! \\right|';
      case 'LeftBottom': return '\\left| \\!{\\underline {\\, ' + wrap(i) + ' \\,}} \\right.';
      default: return '\\left. {\\underline {\\, ' + wrap(i) + ' \\,}}\\! \\right|';
    }
  }

  /**
   * root: EquationRoot or RowContainer; opt: {dialect, style: 'Raw'|'Inline'|'Display'|'Numbered'}
   */
  function toLatex(root, opt) {
    opt = opt || {};
    var o = { dialect: opt.dialect || 'standard' };
    var c = root.container || root;
    var s;
    if (o.dialect === 'original') {
      var rows = c.childEquations.map(function (r) { return node(r, o) || ''; });
      if (rows.length === 1) s = rows[0];
      else {
        s = '\\begin{array}{l}\n';
        rows.forEach(function (r, i) { s += Array.from(r).map(function (ch) { return symbol(ch, false, 'original'); }).join('') + (i < rows.length - 1 ? '\\\\' : '') + '\n'; });
        s += '\\end{array}';
      }
    } else {
      var rs = c.childEquations.map(function (r) { return node(r, o) || ''; });
      s = rs.length === 1 ? rs[0] : '\\begin{aligned}' + rs.map(function (x) { return '&' + x; }).join('\\\\') + '\\end{aligned}';
      s = s.replace(/\s+$/, '');
    }
    switch (opt.style) {
      case 'Inline': return '$' + s + '$';
      case 'Display': return '\\[' + s + '\\]';
      case 'Numbered': return '\\begin{equation}\n' + s + '\n\\end{equation}';
      default: return s;
    }
  }
  /** LaTeX of each line separately (one OMML equation per line when inserting) */
  function linesToLatex(root, opt) {
    var c = root.container || root, o = { dialect: (opt && opt.dialect) || 'standard' };
    return c.childEquations.map(function (r) { return (node(r, o) || '').replace(/\s+$/, ''); });
  }

  KME.LatexExport = { toLatex: toLatex, linesToLatex: linesToLatex, symbol: symbol, node: node };
})(window.KME = window.KME || {});
