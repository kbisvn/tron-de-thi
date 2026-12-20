/*
 * KBIS Math Editor — TextEquation (a run of characters inside an EquationRow).
 * Port of Editor/Equations/TextEquation.cs, Text/TextManager.cs, Helper/FunctionNames.cs
 * (Jack251970/Math-Editor, MIT). Undo is handled by EquationRoot snapshots, so the
 * per-action undo classes of the original are not needed here.
 */
(function (KME) {
  'use strict';
  var M = KME.Metrics;

  // ---- TextFormat (TextManager) : interned format objects ----
  var fmtCache = {};
  function fmt(font, italic, bold, underline, color) {
    var k = (font || 'STIXGeneral') + '|' + (italic ? 1 : 0) + (bold ? 1 : 0) + (underline ? 1 : 0) + '|' + (color || '');
    var f = fmtCache[k];
    if (!f) {
      f = Object.freeze({ font: font || 'STIXGeneral', italic: !!italic, bold: !!bold, underline: !!underline, color: color || null });
      fmtCache[k] = f;
    }
    return f;
  }
  function withStyle(f, italic) { return fmt(f.font, italic, f.bold, f.underline, f.color); }
  function withBold(f, bold) { return fmt(f.font, f.italic, bold, f.underline, f.color); }
  function withUnderline(f, u) { return fmt(f.font, f.italic, f.bold, u, f.color); }
  function withFont(f, font) { return fmt(font, f.italic, f.bold, f.underline, f.color); }
  function withColor(f, c) { return fmt(f.font, f.italic, f.bold, f.underline, c); }
  KME.Fmt = { make: fmt, withStyle: withStyle, withBold: withBold, withUnderline: withUnderline, withFont: withFont, withColor: withColor };

  // ---- FunctionNames.cs ----
  var FUNCTION_NAMES = ['arccos', 'arcsin', 'arctan', 'arg', 'cos', 'cosh', 'cot', 'coth',
    'cov', 'csc', 'curl', 'deg', 'det', 'dim', 'div', 'erf', 'exp', 'gcd', 'glb', 'grad', 'hom', 'lm',
    'inf', 'int', 'ker', 'lg', 'lim', 'ln', 'log', 'lub', 'max',
    'min', 'mod', 'Pr', 'Re', 'rot', 'sec', 'sgn', 'sin', 'sinh', 'sup', 'tan', 'tanh', 'var',
    // KBIS additions common in Vietnamese textbooks
    'tg', 'cotg', 'arctg', 'arccotg'];
  var trie = { c: {} };
  FUNCTION_NAMES.forEach(function (w) {
    var n = trie;
    for (var i = w.length - 1; i >= 0; i--) { n = n.c[w[i]] = n.c[w[i]] || { c: {} }; }
    n.word = w;
  });
  function checkForFunctionName(text) {
    var n = trie;
    for (var i = text.length - 1; i >= 0; i--) {
      n = n.c[text[i]];
      if (!n) return null;
      if (n.word) return n.word;
    }
    return null;
  }
  KME.FunctionNames = { list: FUNCTION_NAMES, check: checkForFunctionName };

  var SYMBOLS = new Set(['+', '−', '-', '=', '>', '<',
    '←', '↑', '→', '↓', '↔', '↕', '↖',
    '↗', '↘', '↙', '↚', '↛', '↜', '↝',
    '↞', '↟', '↠', '↡', '↢', '↣', '↤',
    '↥', '↦', '↧', '↨', '↩', '↪', '↫',
    '↬', '↭', '↮', '↯', '↰', '↱', '↲',
    '↳', '↴', '↵', '↶', '↷', '↸', '↹',
    '↺', '↻', '↼', '↽', '↾', '↿', '⇀',
    '⇁', '⇂', '⇃', '⇄', '⇅', '⇆', '⇇',
    '⇈', '⇉', '⇊', '⇋', '⇌', '⇍', '⇎',
    '⇏', '⇐', '⇑', '⇒', '⇓', '⇔', '⇕',
    '⇖', '⇗', '⇘', '⇙', '⇚', '⇛', '⇜',
    '×', '·', '÷', '±',
    '∀', '∈', '∉', '∋', '∌',
    '∗', '∧', '∨',
    '∩', '∪', '∴', '∵', '∷', '∸', '≤',
    '≥', '≮', '≯', '≠', '≈', '≡', '≅', '∝', '∓',
    '⊂', '⊃', '⊆', '⊇', '⇒', '⇔', '→',
    '◠', '◡']);
  KME.SYMBOLS = SYMBOLS;

  function isLatinLetter(ch) { var c = ch.charCodeAt(0); return (c >= 65 && c <= 90) || (c >= 97 && c <= 122); }
  function isGreekLetter(ch) { var c = ch.charCodeAt(0); return (c >= 0x3B1 && c <= 0x3C9) || c === 0x3D1 || c === 0x3D5 || c === 0x3D6 || c === 0x3F5; }

  class TextEquation extends KME.EquationBase {
    constructor(owner, parent) {
      super(owner, parent);
      this.textData = '';
      this.formats = [];
      this.modes = [];
      this.decorations = []; // {type, index, position, unicode}
      this.caretIndex = 0;
      this._refY = 0;
      this.topExtra = 0;
      this.calculateSize();
    }
    get text() { return this.textData; }
    get textLength() { return this.textData.length; }
    get symSpace() { return this.fontSize * 0.22; }
    get refY() { return this._refY; }

    inputFormat() {
      var o = this.owner || {};
      return fmt(o.textFontType || 'STIXGeneral', !!o.inputItalic, !!o.inputBold, !!o.inputUnderline, o.inputColor || null);
    }
    get editorMode() { return (this.owner && this.owner.textEditorMode) || 'Math'; }

    setCaretIndex(i) {
      this.caretIndex = Math.max(0, Math.min(i, this.textData.length));
      if (this.formats.length > 0 && this.owner && this.owner.syncInputFormat) {
        var k = this.caretIndex > 0 ? this.caretIndex - 1 : 0;
        this.owner.syncInputFormat(this.formats[k], this.modes[k]);
      }
    }
    moveToStart() { this.setCaretIndex(0); }
    moveToEnd() { this.setCaretIndex(this.textData.length); }

    // ---------- editing ----------
    consumeText(text) {
      if (!text) return;
      var input = '';
      for (var i = 0; i < text.length; i++) {
        var ch = text[i];
        if (ch < ' ' && ch !== '\t') continue;
        input += (ch === '-' && this.editorMode === 'Math') ? '−' : ch;
      }
      if (!input.length) return;
      var ci = this.caretIndex;
      this.decorations.forEach(function (d) { if (d.index >= ci) d.index += input.length; });
      var base = this.inputFormat();
      var italic = base.italic;
      this.textData = this.textData.slice(0, ci) + input + this.textData.slice(ci);
      var mode = this.editorMode;
      var name = checkForFunctionName(this.textData.slice(0, ci + input.length));
      if (name && mode === 'Math' && ci - (name.length - input.length) >= 0) {
        for (var j = ci - (name.length - input.length); j < ci; j++) {
          this.formats[j] = withStyle(this.formats[j], false);
          this.modes[j] = 'Math';
        }
        italic = false;
      } else if (input.length === 1 && mode === 'Math') {
        italic = isLatinLetter(input[0]) || /\s/.test(input[0]) || (this.owner && this.owner.italicGreek && isGreekLetter(input[0]));
      } else if (mode === 'Math') {
        italic = false;
      }
      var f = withStyle(base, mode === 'Text' ? base.italic : italic);
      for (var k = 0; k < input.length; k++) {
        this.formats.splice(ci + k, 0, f);
        this.modes.splice(ci + k, 0, mode);
      }
      this.setCaretIndex(ci + input.length);
      this.calculateSize();
    }
    /** Insert pre-formatted characters (paste / converters) */
    insertFormatted(text, formats, modes, decorations) {
      var ci = this.caretIndex;
      this.decorations.forEach(function (d) { if (d.index >= ci) d.index += text.length; });
      this.textData = this.textData.slice(0, ci) + text + this.textData.slice(ci);
      Array.prototype.splice.apply(this.formats, [ci, 0].concat(formats));
      Array.prototype.splice.apply(this.modes, [ci, 0].concat(modes));
      var self = this;
      (decorations || []).forEach(function (d) {
        self.decorations.push({ type: d.type, index: d.index + ci, position: d.position, unicode: d.unicode });
      });
      this.setCaretIndex(ci + text.length);
      this.calculateSize();
    }
    removeRange(start, count) {
      if (count <= 0) return;
      this.decorations = this.decorations.filter(function (d) { return d.index < start || d.index >= start + count; });
      this.decorations.forEach(function (d) { if (d.index >= start + count) d.index -= count; });
      this.textData = this.textData.slice(0, start) + this.textData.slice(start + count);
      this.formats.splice(start, count);
      this.modes.splice(start, count);
      if (this.caretIndex > start + count) this.caretIndex -= count;
      else if (this.caretIndex > start) this.caretIndex = start;
      this.calculateSize();
    }
    /** slice a fragment {text, formats, modes, decorations} */
    sliceData(start, end) {
      return {
        text: this.textData.slice(start, end),
        formats: this.formats.slice(start, end),
        modes: this.modes.slice(start, end),
        decorations: this.decorations.filter(function (d) { return d.index >= start && d.index < end; })
          .map(function (d) { return { type: d.type, index: d.index - start, position: d.position, unicode: d.unicode }; })
      };
    }
    consumeKey(key) {
      var K = KME.Key, ci = this.caretIndex, self = this, cdi;
      switch (key) {
        case K.Home: this.setCaretIndex(0); return true;
        case K.End: this.setCaretIndex(this.textData.length); return true;
        case K.Delete:
          if (this.textData.length > 0 && ci < this.textData.length) {
            cdi = this.lastDecorationAt(ci);
            if (cdi) this.decorations.splice(this.decorations.indexOf(cdi), 1);
            else this.removeRange(ci, 1);
            this.calculateSize();
            return true;
          }
          return false;
        case K.Back:
          if (ci > 0) {
            cdi = this.lastDecorationAt(ci - 1);
            if (cdi) this.decorations.splice(this.decorations.indexOf(cdi), 1);
            else { this.removeRange(ci - 1, 1); this.setCaretIndex(ci - 1); }
            this.calculateSize();
            return true;
          }
          return false;
        case K.Right:
          if (ci < this.textData.length) { this.setCaretIndex(ci + 1); return true; }
          return false;
        case K.Left:
          if (ci > 0) { this.setCaretIndex(ci - 1); return true; }
          return false;
      }
      void self;
      return false;
    }
    lastDecorationAt(i) {
      var r = null;
      this.decorations.forEach(function (d) { if (d.index === i) r = d; });
      return r;
    }
    addDecoration(type, position, sign) {
      var ci = this.caretIndex;
      if (ci <= 0) return;
      if (type === 'None') {
        this.decorations = this.decorations.filter(function (d) { return d.index !== ci - 1; });
      } else if (!/\s/.test(this.textData[ci - 1])) {
        this.decorations.push({ type: type, position: position, unicode: sign || '', index: ci - 1 });
      }
      this.calculateSize();
    }
    split(newParent) {
      var t = new TextEquation(this.owner, newParent);
      var ci = this.caretIndex;
      t.textData = this.textData.slice(ci);
      t.formats = this.formats.slice(ci);
      t.modes = this.modes.slice(ci);
      t.decorations = this.decorations.filter(function (d) { return d.index >= ci; })
        .map(function (d) { return { type: d.type, index: d.index - ci, position: d.position, unicode: d.unicode }; });
      this.decorations = this.decorations.filter(function (d) { return d.index < ci; });
      this.textData = this.textData.slice(0, ci);
      this.formats.length = ci; this.modes.length = ci;
      t.fontSize = this.fontSize;
      this.setCaretIndex(this.textData.length);
      this.calculateSize(); t.calculateSize();
      return t;
    }
    merge(second) {
      var len = this.textData.length;
      this.setCaretIndex(len);
      var self = this;
      second.decorations.forEach(function (d) { self.decorations.push({ type: d.type, index: d.index + len, position: d.position, unicode: d.unicode }); });
      this.textData += second.textData;
      this.formats = this.formats.concat(second.formats);
      this.modes = this.modes.concat(second.modes);
      this.calculateSize();
    }
    truncate(keep) {
      if (keep === undefined) keep = this.caretIndex;
      this.decorations = this.decorations.filter(function (d) { return d.index < keep; });
      this.textData = this.textData.slice(0, keep);
      this.formats.length = keep; this.modes.length = keep;
      this.setCaretIndex(Math.min(this.caretIndex, keep));
      this.calculateSize();
    }
    /** Apply a formatting operation to [start,end) */
    modifyRange(start, end, op, arg) {
      for (var i = start; i < end; i++) {
        var f = this.formats[i];
        if (op === 'bold') this.formats[i] = withBold(f, arg);
        else if (op === 'italic') this.formats[i] = withStyle(f, arg);
        else if (op === 'underline') this.formats[i] = withUnderline(f, arg);
        else if (op === 'font') this.formats[i] = withFont(f, arg);
        else if (op === 'color') this.formats[i] = withColor(f, arg);
        else if (op === 'mode') this.modes[i] = arg;
      }
      this.calculateSize();
    }

    get fontSize() { return super.fontSize; }
    set fontSize(v) { super.fontSize = v; this.calculateSize(); }

    // ---------- layout (ported) ----------
    ftChar(i, normalStyle) {
      var f = this.formats[i];
      if (normalStyle) f = withStyle(f, false);
      return M.getFTE(this.textData[i], f.font, this.fontSize, f.italic, f.bold, f.color, f.underline);
    }
    ftStr(s, f, normalStyle) {
      if (normalStyle) f = withStyle(f, false);
      return M.getFTE(s, f.font, this.fontSize, f.italic, f.bold, f.color, f.underline);
    }
    ftRange(start, end) {
      return M.getFTEFormats(this.textData.slice(start, end), this.formats.slice(start, end), this.fontSize);
    }
    findSymbolIndexes(start, limit) {
      var out = [];
      if (!this.applySymbolGap) return out;
      start = start || 0;
      if (this.parentEquation && this.parentEquation.getIndex(this) === 0 && start === 0) start = 1;
      limit = limit > 0 ? limit : this.textData.length;
      var t = this.textData;
      for (var i = start; i < limit; i++) {
        var isSymbol = true;
        if (i > 0 && SYMBOLS.has(t[i - 1])) {
          if (i + 1 === t.length || (i + 1 < t.length && !SYMBOLS.has(t[i + 1]))) isSymbol = false;
        }
        if (SYMBOLS.has(t[i]) && isSymbol && this.modes[i] !== 'Text') out.push(i);
      }
      return out;
    }
    groupsBetween(start, end) {
      var map = new Map();
      this.decorations.slice().sort(function (a, b) { return a.index - b.index; }).forEach(function (d) {
        if (d.index >= start && d.index < end) {
          if (!map.has(d.index)) map.set(d.index, []);
          map.get(d.index).push(d);
        }
      });
      return Array.from(map.entries()).map(function (e) { return { key: e[0], items: e[1] }; });
    }
    getWidth(start, count) {
      var width = 0;
      if (count > 0 && start + count <= this.textData.length) {
        var sym = this.findSymbolIndexes(start, start + count);
        var groups = this.groupsBetween(start, start + count);
        var done = start;
        for (var i = 0; i <= sym.length; i++) {
          var limit = i < sym.length ? sym[i] : start + count;
          if (limit - done > 0) {
            var sub = groups.filter(function (g) { return g.key >= done && g.key < limit; });
            for (var j = 0; j <= sub.length; j++) {
              var subLimit = j < sub.length ? sub[j].key : limit;
              if (subLimit - done > 0) {
                var ft = this.ftRange(done, subLimit);
                width += ft.getFullWidth();
                done = subLimit;
              }
              if (j < sub.length) {
                var charFt = this.ftChar(sub[j].key);
                var dw = this.getDecoratedCharWidth(charFt, sub[j].items, done);
                width += dw.width;
                done++;
                if (done < start + count) width += charFt.overhangTrailing;
              }
            }
          }
          if (i < sym.length) {
            var addBefore = sym[i] <= 0 || !SYMBOLS.has(this.textData[sym[i] - 1]);
            width += addBefore ? this.symSpace : 0;
            width += this.ftChar(sym[i]).getFullWidth() + this.symSpace;
            done++;
          }
        }
      }
      return width;
    }
    calculateWidth() { this.width = this.getWidth(0, this.textData.length); }
    calculateHeight() {
      if (this.textData.trim().length > 0) {
        var groups = this.groupsBetween(0, this.textData.length);
        var upper = 0, lower = 0, extra = Infinity, done = 0;
        for (var i = 0; i <= groups.length; i++) {
          var end = i < groups.length ? groups[i].key : this.textData.length;
          if (end - done > 0) {
            var hm = this.chunkHeightMetrics(done, end, null);
            upper = Math.max(hm.upper, upper); lower = Math.max(hm.lower, lower); extra = Math.min(extra, hm.topExtra);
            done = end;
          }
          if (i < groups.length) {
            var hm2 = this.chunkHeightMetrics(end, end + 1, groups[i].items);
            upper = Math.max(hm2.upper, upper); lower = Math.max(hm2.lower, lower); extra = Math.min(extra, hm2.topExtra);
            done++;
          }
        }
        this.topExtra = extra;
        this._refY = upper;
        this.height = upper + lower;
      } else {
        var f = this.inputFormat();
        var ft = M.getFTE('d', f.font, this.fontSize, f.italic, f.bold);
        this.topExtra = ft.baseline * 0.26;
        this._refY = ft.baseline * 0.5;
        this.height = this._refY + ft.descent() + ft.baseline * 0.24;
      }
    }
    chunkHeightMetrics(start, limit, list) {
      if (!list) {
        var ft = this.ftRange(start, limit);
        return { topExtra: ft.baseline * 0.26, upper: ft.baseline * 0.5, lower: ft.descent() + ft.baseline * 0.24 };
      }
      var charFt = this.ftChar(limit - 1);
      var lower = charFt.descent() + charFt.baseline * 0.24;
      var upper = charFt.baseline * 0.5;
      var topH = 0, botH = 0, self = this;
      list.forEach(function (v) {
        if (v.position === 'Top') topH += self.ftStr(v.unicode, self.formats[v.index]).extent + self.fontSize * 0.1;
        if (v.position === 'Bottom') botH += self.ftStr(v.unicode, self.formats[v.index]).extent + self.fontSize * 0.1;
      });
      var diff = upper - (charFt.extent - lower + topH);
      return {
        topExtra: Math.min(charFt.baseline * 0.26, charFt.topExtra() - topH),
        upper: upper - (diff > 0 ? 0 : diff),
        lower: lower + botH
      };
    }
    getDecoratedCharWidth(ft, list, index) {
      var charLeft = 0, width = ft.getFullWidth(), hCenter = width / 2, charWidth = width, self = this;
      var f = this.formats[index];
      var lh = list.filter(function (d) { return d.position === 'TopLeft'; }).map(function (d) { return d.unicode; }).join('');
      if (lh.length) {
        var t = this.ftStr(lh, f, true);
        width += t.getFullWidth(); charLeft = t.getFullWidth(); hCenter += charLeft;
      }
      list.forEach(function (v) {
        if (v.position === 'Top') {
          var ff = self.ftStr('f', f);
          if (ff.topExtra() < ft.topExtra()) {
            var tt = self.ftStr(v.unicode, f);
            var diff = tt.getFullWidth() - charWidth;
            if (diff > 0) { charWidth += diff; charLeft += diff / 2; hCenter += diff / 2; }
          }
        }
      });
      list.forEach(function (v) {
        if (v.position === 'Bottom') {
          var tt = self.ftStr(v.unicode, f);
          var diff = tt.getFullWidth() - charWidth;
          if (diff > 0) { charWidth += diff; charLeft += diff / 2; hCenter += diff / 2; }
        }
      });
      width = Math.max(width, charWidth);
      list.forEach(function (v) {
        if (v.position === 'Over' && ['Cross', 'DoubleStrikeThrough', 'LeftCross', 'RightCross', 'StrikeThrough'].indexOf(v.type) >= 0) {
          var diff = (ft.getFullWidth() + self.fontSize * 0.1) - width;
          if (diff > 0) { width = ft.getFullWidth() + self.fontSize * 0.1; charLeft += diff / 2; hCenter += diff / 2; }
        }
      });
      var rh = list.filter(function (d) { return d.position === 'TopRight'; }).map(function (d) { return d.unicode; }).join('');
      if (rh.length) width += this.ftStr(rh, f).getFullWidth();
      return { width: width, charLeft: charLeft, hCenter: hCenter };
    }
    get overhangTrailing() {
      var t = this.textData;
      if (t.length > 0 && !/\s/.test(t[t.length - 1])) return this.ftChar(t.length - 1).overhangTrailing;
      return 0;
    }
    getCornerDescent(position) {
      var t = this.textData;
      if (!t.length) return 0;
      if (position === 'Right') { if (!/\s/.test(t[t.length - 1])) return this.ftChar(t.length - 1).descent(); }
      else if (!/\s/.test(t[0])) return this.ftChar(0).descent();
      return 0;
    }

    drawEquation(dc, fb) {
      super.drawEquation(dc, fb);
      var t = this.textData;
      if (!t.length) return;
      var groups = this.groupsBetween(0, t.length);
      var sym = this.findSymbolIndexes();
      var done = 0, left = this.left, top = this.top - this.topExtra;
      for (var i = 0; i <= sym.length; i++) {
        var limit = i < sym.length ? sym[i] : t.length;
        if (limit - done > 0) {
          var sub = groups.filter(function (g) { return g.key >= done && g.key < limit; });
          for (var j = 0; j <= sub.length; j++) {
            var subLimit = j < sub.length ? sub[j].key : limit;
            if (subLimit - done > 0) {
              var ft = this.ftRange(done, subLimit);
              ft.drawTextLeftAligned(dc, left, top, fb);
              left += ft.getFullWidth();
              done = subLimit;
            }
            if (j < sub.length) {
              var charFt = this.ftChar(sub[j].key);
              var dw = this.getDecoratedCharWidth(charFt, sub[j].items, done);
              charFt.drawTextCenterAligned(dc, left + dw.hCenter, top, fb);
              this.drawAllDecorations(dc, left, dw.hCenter, top, dw.charLeft, charFt, done, sub[j].items, fb);
              left += dw.width + charFt.overhangLeading;
              done++;
            }
          }
        }
        if (i < sym.length) {
          var addBefore = sym[i] <= 0 || !SYMBOLS.has(t[sym[i] - 1]);
          left += addBefore ? this.symSpace : 0;
          var sft = this.ftChar(sym[i]);
          sft.drawTextLeftAligned(dc, left, top, fb);
          var grp = groups.filter(function (g) { return g.key === sym[i]; })[0];
          if (grp) this.drawAllDecorations(dc, left, sft.getFullWidth() / 2, top, 0, sft, grp.key, grp.items, fb);
          left += sft.getFullWidth() + this.symSpace;
          done++;
        }
      }
    }
    drawAllDecorations(dc, left, hCenter, top, charLeft, charFt, index, list, fb) {
      var f = this.formats[index], self = this;
      // right (TopRight) decorations
      var rh = list.filter(function (d) { return d.position === 'TopRight'; }).map(function (d) { return d.unicode; }).join('');
      if (rh) this.ftStr(rh, f, true).drawTextLeftAligned(dc, left + charLeft + charFt.getFullWidth(), top, fb);
      var lh = list.filter(function (d) { return d.position === 'TopLeft'; }).map(function (d) { return d.unicode; }).join('');
      if (lh) this.ftStr(lh, f, true).drawTextRightAligned(dc, left + charLeft - this.fontSize * 0.05, top, fb);
      // face decorations
      var over = list.filter(function (d) { return d.position === 'Over'; });
      if (over.length) {
        var ftop = top + charFt.height + charFt.overhangAfter - charFt.extent;
        var bottom = ftop + charFt.extent, vC = ftop + charFt.extent / 2, cx = left + hCenter;
        var l = cx - charFt.getFullWidth() / 2, r = cx + charFt.getFullWidth() / 2, th = this.fontSize * 0.035, fs = this.fontSize;
        over.forEach(function (d) {
          switch (d.type) {
            case 'Cross': self.drawLine(dc, l, ftop, r, bottom, th, fb); self.drawLine(dc, l, bottom, r, ftop, th, fb); break;
            case 'LeftCross': self.drawLine(dc, l, ftop, r, bottom, th, fb); break;
            case 'RightCross': self.drawLine(dc, l, bottom, r, ftop, th, fb); break;
            case 'LeftUprightCross': self.drawLine(dc, cx - fs * 0.08, ftop - fs * 0.04, cx + fs * 0.08, bottom + fs * 0.04, th, fb); break;
            case 'RightUprightCross': self.drawLine(dc, cx + fs * 0.08, ftop - fs * 0.04, cx - fs * 0.08, bottom + fs * 0.04, th, fb); break;
            case 'StrikeThrough': self.drawLine(dc, l, vC, r, vC, th, fb); break;
            case 'DoubleStrikeThrough': self.drawLine(dc, l, vC - fs * 0.05, r, vC - fs * 0.05, th, fb); self.drawLine(dc, l, vC + fs * 0.05, r, vC + fs * 0.05, th, fb); break;
            case 'VStrikeThrough': self.drawLine(dc, cx, ftop - fs * 0.05, cx, bottom + fs * 0.05, th, fb); break;
            case 'VDoubleStrikeThrough': self.drawLine(dc, cx - fs * 0.05, ftop - fs * 0.05, cx - fs * 0.05, bottom + fs * 0.05, th, fb); self.drawLine(dc, cx + fs * 0.05, ftop - fs * 0.05, cx + fs * 0.05, bottom + fs * 0.05, th, fb); break;
          }
        });
      }
      // top decorations
      var tops = list.filter(function (d) { return d.position === 'Top'; });
      if (tops.length) {
        var tt = top + charFt.height + charFt.overhangAfter - charFt.extent - this.fontSize * 0.1;
        tops.forEach(function (d) {
          var s = self.ftStr(d.unicode, f, true);
          s.drawTextBottomCenterAligned(dc, left + hCenter, tt, fb);
          tt -= s.extent + self.fontSize * 0.1;
        });
      }
      var bots = list.filter(function (d) { return d.position === 'Bottom'; });
      if (bots.length) {
        var bt = top + charFt.height + charFt.overhangAfter + this.fontSize * 0.1;
        bots.forEach(function (d) {
          var s = self.ftStr(d.unicode, f, true);
          s.drawTextTopCenterAligned(dc, left + hCenter, bt, fb);
          bt += s.extent + self.fontSize * 0.1;
        });
      }
    }

    // ---------- caret / hit testing ----------
    caretX(index) { return index > 0 ? this.left + this.getWidth(0, index) : this.left; }
    getVerticalCaretLocation() { return { x: this.caretX(this.caretIndex), y: this.top }; }
    getVerticalCaretLength() { return this.height; }
    indexAtX(x) {
      var ci;
      for (ci = this.textData.length; ci > 0; ci--) {
        var last = this.ftChar(ci - 1);
        var l = this.getWidth(0, ci) + this.left;
        if (l <= x + last.getFullWidth() / 2) break;
      }
      return ci;
    }
    consumeMouseClick(p) {
      if (this.left <= p.x && this.right >= p.x) { this.setCaretIndex(this.indexAtX(p.x)); return true; }
      return false;
    }
    setCursorOnKeyUpDown(key, p) { this.setCaretIndex(this.indexAtX(p.x)); }

    forEachText(fn) { fn(this); }
    recalcSelf() { this.calculateSize(); }

    serialize() {
      return {
        t: 'TextEquation', x: this.textData,
        f: this.formats.map(function (f) { return [f.font, f.italic ? 1 : 0, f.bold ? 1 : 0, f.underline ? 1 : 0, f.color || 0]; }),
        m: this.modes.map(function (m) { return m === 'Text' ? 1 : 0; }),
        d: this.decorations.map(function (d) { return [d.type, d.index, d.position, d.unicode]; })
      };
    }
    deserialize(o) {
      this.textData = o.x || '';
      this.formats = (o.f || []).map(function (a) { return fmt(a[0], a[1], a[2], a[3], a[4] || null); });
      this.modes = (o.m || []).map(function (m) { return m ? 'Text' : 'Math'; });
      while (this.formats.length < this.textData.length) this.formats.push(fmt('STIXGeneral', false, false, false));
      while (this.modes.length < this.textData.length) this.modes.push('Math');
      this.decorations = (o.d || []).map(function (a) { return { type: a[0], index: a[1], position: a[2], unicode: a[3] }; });
      this.caretIndex = 0;
      this.calculateSize();
    }
  }

  KME.register('TextEquation', TextEquation);
  KME.TextEquation = TextEquation;
})(window.KME = window.KME || {});
