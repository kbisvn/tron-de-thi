/*
 * KBIS Math Editor — text metrics layer.
 * Port of Editor/Helper/FontFactory.cs, Editor/Helper/FormattedTextHelper.cs and
 * Editor/Models/FormattedTextExtended.cs (Jack251970/Math-Editor, MIT).
 * Avalonia FormattedText is replaced by Canvas2D measureText; property names keep
 * the original meaning so the ported layout code reads the same.
 */
(function (KME) {
  'use strict';

  // FontType enum (Editor/Models/Enums.cs) -> CSS family registered in engine.css
  var FontType = {
    SystemDefault: 'SystemDefault',
    STIXGeneral: 'STIXGeneral',
    STIXIntegralsD: 'STIXIntegralsD',
    STIXIntegralsSm: 'STIXIntegralsSm',
    STIXNonUnicode: 'STIXNonUnicode',
    STIXSizeThreeSym: 'STIXSizeThreeSym',
    STIXSizeTwoSym: 'STIXSizeTwoSym',
    STIXVariants: 'STIXVariants',
    STIXSizeFourSym: 'STIXSizeFourSym',
    STIXIntegralsUpSm: 'STIXIntegralsUpSm',
    STIXSizeOneSym: 'STIXSizeOneSym',
    STIXIntegralsUpD: 'STIXIntegralsUpD',
    STIXIntegralsUp: 'STIXIntegralsUp',
    STIXSizeFiveSym: 'STIXSizeFiveSym',
    Segoe: 'Segoe', Arial: 'Arial', TimesNewRoman: 'TimesNewRoman', CourierNew: 'CourierNew',
    Courier: 'Courier', Georgia: 'Georgia', Impact: 'Impact', LucidaSansUnicode: 'LucidaSansUnicode',
    Tahoma: 'Tahoma', Verdana: 'Verdana', Webdings: 'Webdings', Wingdings: 'Wingdings',
    MSSerif: 'MSSerif', MSSansSerif: 'MSSansSerif', ComicSansMS: 'ComicSansMS', ArialBlack: 'ArialBlack',
    LucidaConsole: 'LucidaConsole', PalatinoLinotype: 'PalatinoLinotype', TrebuchetMS: 'TrebuchetMS',
    Symbol: 'Symbol'
  };

  var CSS_FAMILY = {
    SystemDefault: '"KME STIXGeneral", "Cambria Math", "Times New Roman", serif',
    STIXGeneral: '"KME STIXGeneral"',
    STIXIntegralsD: '"KME STIXIntegralsD"',
    STIXIntegralsSm: '"KME STIXIntegralsSm"',
    STIXNonUnicode: '"KME STIXNonUnicode"',
    STIXSizeThreeSym: '"KME STIXSizeThreeSym"',
    STIXSizeTwoSym: '"KME STIXSizeTwoSym"',
    STIXVariants: '"KME STIXVariants"',
    STIXSizeFourSym: '"KME STIXSizeFourSym"',
    STIXIntegralsUpSm: '"KME STIXIntegralsUpSm"',
    STIXSizeOneSym: '"KME STIXSizeOneSym"',
    STIXIntegralsUpD: '"KME STIXIntegralsUpD"',
    STIXIntegralsUp: '"KME STIXIntegralsUp"',
    STIXSizeFiveSym: '"KME STIXSizeFiveSym"',
    Segoe: '"Segoe UI", "Noto Sans", sans-serif',
    Arial: 'Arial, "Liberation Sans", sans-serif',
    TimesNewRoman: '"Times New Roman", "Liberation Serif", serif',
    CourierNew: '"Courier New", "Liberation Mono", monospace',
    Courier: 'Courier, monospace',
    Georgia: 'Georgia, serif', Impact: 'Impact, sans-serif',
    LucidaSansUnicode: '"Lucida Sans Unicode", sans-serif', Tahoma: 'Tahoma, sans-serif',
    Verdana: 'Verdana, sans-serif', Webdings: 'Webdings', Wingdings: 'Wingdings',
    MSSerif: '"MS Serif", serif', MSSansSerif: '"MS Sans Serif", sans-serif',
    ComicSansMS: '"Comic Sans MS", cursive', ArialBlack: '"Arial Black", sans-serif',
    LucidaConsole: '"Lucida Console", monospace', PalatinoLinotype: '"Palatino Linotype", serif',
    TrebuchetMS: '"Trebuchet MS", sans-serif', Symbol: 'Symbol'
  };

  // Font families the engine needs before the first layout (document.fonts.load)
  var REQUIRED_FONTS = ['STIXGeneral', 'STIXSizeOneSym', 'STIXSizeTwoSym', 'STIXSizeThreeSym',
    'STIXSizeFourSym', 'STIXIntegralsUp', 'STIXNonUnicode', 'STIXVariants'];

  var measureCanvas = null;
  function ctx2d() {
    if (!measureCanvas) {
      measureCanvas = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(8, 8) : document.createElement('canvas');
    }
    return measureCanvas.getContext('2d');
  }

  function cssFont(fontType, size, italic, bold) {
    return (italic ? 'italic ' : 'normal ') + (bold ? 'bold ' : 'normal ') + size.toFixed(3) + 'px ' +
      (CSS_FAMILY[fontType] || CSS_FAMILY.STIXGeneral);
  }

  function isWhiteSpace(ch) { return /\s/.test(ch); }

  var cache = new Map();
  var CACHE_LIMIT = 20000;

  /**
   * Equivalent of FormattedTextExtended: a run of text with one or more formats.
   * Properties use the WPF/Avalonia meaning:
   *   width            (WidthIncludingTrailingWhitespace)
   *   height           line box height (ascent + descent of the font)
   *   baseline         distance from line-box top to baseline
   *   extent           ink height
   *   overhangLeading  distance from origin to left ink edge (positive = ink starts right of origin)
   *   overhangTrailing advance minus ink right edge
   *   overhangAfter    ink bottom minus line-box bottom
   */
  function FTE(text, runs) {
    this.text = text;
    this.runs = runs; // [{text, font, color, underline}]
    var c = ctx2d();
    var x = 0, inkL = Infinity, inkR = -Infinity, asc = 0, desc = 0, fAsc = 0, fDesc = 0;
    for (var i = 0; i < runs.length; i++) {
      var r = runs[i];
      c.font = r.font;
      var m = c.measureText(r.text);
      r.x = x;
      r.m = m;
      var l = x - m.actualBoundingBoxLeft, rr = x + m.actualBoundingBoxRight;
      if (r.text.trim().length > 0) {
        if (l < inkL) inkL = l;
        if (rr > inkR) inkR = rr;
        asc = Math.max(asc, m.actualBoundingBoxAscent);
        desc = Math.max(desc, m.actualBoundingBoxDescent);
      }
      fAsc = Math.max(fAsc, m.fontBoundingBoxAscent || m.actualBoundingBoxAscent);
      fDesc = Math.max(fDesc, m.fontBoundingBoxDescent || m.actualBoundingBoxDescent);
      x += m.width;
    }
    this.width = x;
    this.baseline = fAsc;
    this.height = fAsc + fDesc;
    if (inkL === Infinity) { inkL = 0; inkR = 0; }
    this.inkAscent = asc;
    this.inkDescent = desc;
    this.extent = asc + desc;
    this.overhangLeading = inkL;
    this.overhangTrailing = x - inkR;
    this.overhangAfter = (fAsc + desc) - this.height;
  }

  FTE.prototype.getFullWidth = function () {
    var t = this.text;
    if (t.length === 0) return 0;
    var first = isWhiteSpace(t[0]), last = isWhiteSpace(t[t.length - 1]);
    if (first && last) return this.width;
    if (first) return this.width - this.overhangTrailing;
    if (last) return this.width - this.overhangLeading;
    return this.width - this.overhangLeading - this.overhangTrailing;
  };
  FTE.prototype.descent = function () { return this.height - this.baseline + this.overhangAfter; };
  FTE.prototype.topExtra = function () { return this.height - this.extent + this.overhangAfter; };
  FTE.prototype.getRight = function () {
    var t = this.text;
    if (t.length === 0) return 0;
    return isWhiteSpace(t[t.length - 1]) ? this.width : this.width - this.overhangTrailing;
  };

  /** Paint the run with its line-box top-left corner at (x, y). */
  FTE.prototype.draw = function (dc, x, y, forceBlack) {
    for (var i = 0; i < this.runs.length; i++) {
      var r = this.runs[i];
      dc.font = r.font;
      dc.fillStyle = forceBlack ? '#000' : (r.color || KME.Theme.text);
      dc.textBaseline = 'alphabetic';
      dc.fillText(r.text, x + r.x, y + this.baseline);
      if (r.underline) {
        var uy = y + this.baseline + Math.max(1, this.height * 0.08);
        dc.fillRect(x + r.x, uy, r.m.width, Math.max(1, this.height * 0.04));
      }
    }
  };
  // FormattedTextHelper.cs equivalents
  FTE.prototype.drawTextLeftAligned = function (dc, x, y, fb) {
    if (!this.text.length) return;
    this.draw(dc, isWhiteSpace(this.text[0]) ? x : x - this.overhangLeading, y, fb);
  };
  FTE.prototype.drawTextTopLeftAligned = function (dc, x, y, fb) {
    var topExtra = this.height + this.overhangAfter - this.extent;
    var padding = (this.text.length > 0 && !isWhiteSpace(this.text[0])) ? this.overhangLeading : 0;
    this.draw(dc, x - padding, y - topExtra, fb);
  };
  FTE.prototype.drawTextCenterAligned = function (dc, cx, y, fb) {
    if (!this.text.length) return;
    this.draw(dc, cx - this.getFullWidth() / 2 - this.overhangLeading, y, fb);
  };
  FTE.prototype.drawTextRightAligned = function (dc, rx, y, fb) {
    this.draw(dc, rx - this.getFullWidth(), y, fb);
  };
  FTE.prototype.drawTextTopRightAligned = function (dc, rx, y, fb) {
    var topExtra = this.baseline - this.extent + this.descent();
    this.draw(dc, rx - this.getFullWidth() - this.overhangLeading, y - topExtra, fb);
  };
  FTE.prototype.drawTextBottomLeftAligned = function (dc, x, by, fb) {
    var topExtra = this.baseline - this.extent + this.descent();
    this.draw(dc, x - this.overhangLeading, by - topExtra - this.extent, fb);
  };
  FTE.prototype.drawTextBottomCenterAligned = function (dc, cx, by, fb) {
    var topExtra = this.baseline - this.extent + this.descent();
    this.draw(dc, cx - this.overhangLeading - this.getFullWidth() / 2, by - topExtra - this.extent, fb);
  };
  FTE.prototype.drawTextTopCenterAligned = function (dc, cx, y, fb) {
    var topExtra = this.baseline - this.extent + this.descent();
    this.draw(dc, cx - this.overhangLeading - this.getFullWidth() / 2, y - topExtra, fb);
  };
  FTE.prototype.drawTextBottomRightAligned = function (dc, rx, by, fb) {
    var topExtra = this.baseline - this.extent + this.descent();
    this.draw(dc, rx - this.getFullWidth() - this.overhangLeading, by - topExtra - this.extent, fb);
  };
  /** Ink bounds (like BuildGeometry().Bounds) when drawn with origin at (x, y) line-box top-left. */
  FTE.prototype.inkBounds = function (x, y) {
    return {
      left: x + this.overhangLeading, right: x + this.width - this.overhangTrailing,
      top: y + this.baseline - this.inkAscent, bottom: y + this.baseline + this.inkDescent
    };
  };

  /** FontFactory.GetFormattedTextExtended(text, fontType, size, italic, bold) */
  function getFTE(text, fontType, fontSize, italic, bold, color, underline) {
    var font = cssFont(fontType || 'STIXGeneral', fontSize, !!italic, !!bold);
    var key = text + '\u0001' + font + '\u0001' + (color || '') + (underline ? 'u' : '');
    var v = cache.get(key);
    if (!v) {
      if (cache.size > CACHE_LIMIT) cache.clear();
      v = new FTE(text, [{ text: text, font: font, color: color, underline: !!underline }]);
      cache.set(key, v);
    }
    return v;
  }

  /** Multi-format run (TextManager.GetFormattedTextExtended(text, formats[])) */
  function getFTEFormats(text, formats, fontSize) {
    var runs = [];
    var keyParts = [text];
    for (var i = 0; i < text.length; i++) {
      var f = formats[i];
      var font = cssFont(f.font || 'STIXGeneral', fontSize, !!f.italic, !!f.bold);
      var last = runs[runs.length - 1];
      if (last && last.font === font && last.underline === !!f.underline && last.color === f.color) {
        last.text += text[i];
      } else {
        runs.push({ text: text[i], font: font, underline: !!f.underline, color: f.color });
      }
    }
    for (var j = 0; j < runs.length; j++) keyParts.push(runs[j].font, runs[j].text.length, runs[j].underline ? 1 : 0, runs[j].color || '');
    var key = keyParts.join('\u0001');
    var v = cache.get(key);
    if (!v) {
      if (cache.size > CACHE_LIMIT) cache.clear();
      v = new FTE(text, runs);
      cache.set(key, v);
    }
    return v;
  }

  function loadFonts() {
    if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
    var p = [];
    REQUIRED_FONTS.forEach(function (f) {
      p.push(document.fonts.load('20px "KME ' + f + '"', '∫(a)'));
    });
    p.push(document.fonts.load('italic 20px "KME STIXGeneral"', 'x'));
    p.push(document.fonts.load('bold 20px "KME STIXGeneral"', 'x'));
    p.push(document.fonts.load('italic bold 20px "KME STIXGeneral"', 'x'));
    return Promise.all(p).then(function () { cache.clear(); });
  }

  KME.FontType = FontType;
  KME.Metrics = {
    FTE: FTE, getFTE: getFTE, getFTEFormats: getFTEFormats, cssFont: cssFont,
    loadFonts: loadFonts, isWhiteSpace: isWhiteSpace, clearCache: function () { cache.clear(); }
  };
})(window.KME = window.KME || {});
