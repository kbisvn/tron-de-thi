/*
 * KBIS Math Editor — static (non-editable) signs.
 * Port of Bracket/BracketSign.cs, Root/RadicalSign.cs, Common/StaticText.cs,
 * SignComposite/StaticSign.cs, Division/DivMathSign.cs, Division/DivTriangleSign.cs,
 * Decorated/DecorationDrawing.cs, HorizontalBracket/HorizontalBracketSign.cs
 * (Jack251970/Math-Editor, MIT).
 */
(function (KME) {
  'use strict';
  var M = KME.Metrics;
  function fte(t, font, size, bold) { return M.getFTE(t, font, size, false, !!bold); }

  // ------------------------------------------------------------------ BracketSign
  class BracketSign extends KME.EquationBase {
    constructor(owner, parent, type) {
      super(owner, parent);
      this.signType = type;
      this.isStatic = true;
      this.leftPaddingFactor = 0.02; this.rightPaddingFactor = 0.02;
      if (['LeftRound', 'LeftCurly', 'LeftAngle', 'LeftCeiling', 'LeftFloor', 'LeftSquare', 'LeftSquareBar'].indexOf(type) >= 0) {
        this.leftPaddingFactor = 0.02; this.rightPaddingFactor = 0;
      } else if (['LeftBar', 'LeftDoubleBar', 'RightBar', 'RightDoubleBar'].indexOf(type) >= 0) {
        this.leftPaddingFactor = 0.06; this.rightPaddingFactor = 0.06;
      }
      this.signText = this.signText2 = this.midText = this.extension = null;
    }
    get bracketBreakLimit() { return this.fontSize * 2.8; }
    get leftPadding() { return this.fontSize * this.leftPaddingFactor; }
    get rightPadding() { return this.fontSize * this.rightPaddingFactor; }
    get signLeft() { return this.left + this.leftPadding; }
    get signRight() { return this.right - this.rightPadding; }
    fitSignToHeight(font, ch) {
      var factor = 0.4, s;
      do { s = fte(ch, font, this.fontSize * factor); factor += 0.02; } while (this.height > s.extent && factor < 40);
      this.signText = s;
    }
    createTextBrackets() {
      var t = this.signType, h = this.height, fs = this.fontSize, ch;
      if (t === 'LeftRound' || t === 'RightRound') {
        ch = t === 'LeftRound' ? '(' : ')';
        if (h < fs * 1.2) this.fitSignToHeight('STIXGeneral', ch);
        if (h < fs * 1.5) this.fitSignToHeight('STIXSizeOneSym', ch);
        else if (h < fs * 1.9) this.fitSignToHeight('STIXSizeTwoSym', ch);
        else if (h < fs * 2.5) this.fitSignToHeight('STIXSizeThreeSym', ch);
        else if (h < this.bracketBreakLimit) this.fitSignToHeight('STIXSizeFourSym', ch);
        else {
          var L = t === 'LeftRound';
          this.signText = fte(L ? '⎛' : '⎞', 'STIXSizeOneSym', fs * 0.5);
          this.signText2 = fte(L ? '⎝' : '⎠', 'STIXSizeOneSym', fs * 0.5);
          this.extension = fte(L ? '⎜' : '⎟', 'STIXSizeOneSym', fs * 0.5);
        }
      } else {
        ch = t === 'LeftCurly' ? '{' : '}';
        if (h < fs * 1.5) this.fitSignToHeight('STIXSizeOneSym', ch);
        else if (h < fs * 1.9) this.fitSignToHeight('STIXSizeTwoSym', ch);
        else if (h < fs * 2.5) this.fitSignToHeight('STIXSizeThreeSym', ch);
        else if (h < this.bracketBreakLimit) this.fitSignToHeight('STIXSizeFourSym', ch);
        else {
          var LC = t === 'LeftCurly';
          this.signText = fte(LC ? '⎧' : '⎫', 'STIXSizeOneSym', fs * 0.5);
          this.midText = fte(LC ? '⎨' : '⎬', 'STIXSizeOneSym', fs * 0.5);
          this.extension = fte('⎪', 'STIXSizeOneSym', fs * 0.5);
          this.signText2 = fte(LC ? '⎩' : '⎭', 'STIXSizeOneSym', fs * 0.5);
        }
      }
    }
    get height() { return super.height; }
    set height(v) {
      super.height = v;
      if (['LeftRound', 'RightRound', 'LeftCurly', 'RightCurly'].indexOf(this.signType) >= 0) this.createTextBrackets();
      this.determineWidth();
    }
    determineWidth() {
      var fs = this.fontSize, w = fs * 0.2;
      switch (this.signType) {
        case 'LeftRound': case 'RightRound': w = this.signText.getFullWidth(); break;
        case 'LeftCurly': case 'RightCurly': w = this.height < this.bracketBreakLimit ? this.signText.getFullWidth() : fs * 0.3; break;
        case 'LeftBar': case 'RightBar': w = this.thinLineThickness + fs * 0.05; break;
        case 'LeftDoubleBar': case 'RightDoubleBar': w = this.thinLineThickness * 2 + fs * 0.05; break;
        case 'LeftAngle': case 'RightAngle': w = fs * 0.12 + this.height * 0.1; break;
        case 'LeftSquareBar': case 'RightSquareBar': w = this.lineThickness * 2 + fs * 0.15; break;
      }
      this.width = w + this.leftPadding + this.rightPadding;
    }
    drawEquation(dc, fb) {
      var L = this.signLeft, R = this.signRight, T = this.top, B = this.bottom, th = this.thinLineThickness, lt = this.lineThickness, self = this;
      function P(x, y) { return { x: x, y: y }; }
      switch (this.signType) {
        case 'LeftAngle': this.drawPolyline(dc, [P(R, T), P(L, this.midY), P(R, B)], th, fb); break;
        case 'RightAngle': this.drawPolyline(dc, [P(L, T), P(R, this.midY), P(L, B)], th, fb); break;
        case 'LeftBar': this.drawLine(dc, L, T, L, B, th, fb); break;
        case 'RightBar': this.drawLine(dc, R, T, R, B, th, fb); break;
        case 'LeftDoubleBar': case 'RightDoubleBar': this.drawLine(dc, L, T, L, B, th, fb); this.drawLine(dc, R, T, R, B, th, fb); break;
        case 'LeftCeiling': this.fillPolygon(dc, [P(L, T), P(R, T), P(R, T + th), P(L + th, T + th), P(L + th, B), P(L, B)], fb); break;
        case 'RightCeiling': this.fillPolygon(dc, [P(L, T), P(R, T), P(R, B), P(R - th, B), P(R - th, T + th), P(L, T + th)], fb); break;
        case 'LeftFloor': this.fillPolygon(dc, [P(L, T), P(L + th, T), P(L + th, B - th), P(R, B - th), P(R, B), P(L, B)], fb); break;
        case 'RightFloor': this.fillPolygon(dc, [P(R, T), P(R, B), P(L, B), P(L, B - th), P(R - th, B - th), P(R - th, T)], fb); break;
        case 'LeftSquare': this.fillPolygon(dc, [P(L, T), P(R, T), P(R, T + th), P(L + lt, T + th), P(L + lt, B - th), P(R, B - th), P(R, B), P(L, B)], fb); break;
        case 'RightSquare': this.fillPolygon(dc, [P(L, T), P(R, T), P(R, B), P(L, B), P(L, B - th), P(R - lt, B - th), P(R - lt, T + th), P(L, T + th)], fb); break;
        case 'LeftSquareBar':
          this.fillPolygon(dc, [P(L, T), P(R, T), P(R, T + th), P(L + th, T + th), P(L + th, B - th), P(R, B - th), P(R, B), P(L, B)], fb);
          this.drawLine(dc, L + this.fontSize * 0.12, T + th * 0.5, L + this.fontSize * 0.12, B - th * 0.5, th, fb); break;
        case 'RightSquareBar':
          this.fillPolygon(dc, [P(L, T), P(R, T), P(R, B), P(L, B), P(L, B - th), P(R - th, B - th), P(R - th, T + th), P(L, T + th)], fb);
          this.drawLine(dc, R - this.fontSize * 0.12, T + th * 0.5, R - this.fontSize * 0.12, B - th * 0.5, th, fb); break;
        case 'LeftRound': case 'RightRound': this.paintRound(dc, fb); break;
        case 'LeftCurly': case 'RightCurly': this.paintCurly(dc, fb); break;
      }
      void self;
    }
    fillExtension(dc, ext, x, top, bottom, fb) {
      var b = ext.inkBounds(x - ext.overhangLeading, 0);
      this.fillPolygon(dc, [{ x: b.left, y: top }, { x: b.right, y: top }, { x: b.right, y: bottom }, { x: b.left, y: bottom }], fb);
    }
    paintRound(dc, fb) {
      if (this.height < this.bracketBreakLimit) {
        if (this.signType === 'LeftRound') this.signText.drawTextTopLeftAligned(dc, this.signLeft, this.top, fb);
        else this.signText.drawTextTopRightAligned(dc, this.signRight, this.top, fb);
        return;
      }
      var top = this.top + this.signText.extent * 0.9, bottom = this.bottom - this.signText2.extent * 0.9;
      if (this.signType === 'LeftRound') {
        var left = Math.floor(this.signLeft);
        this.signText.drawTextTopLeftAligned(dc, left, this.top, fb);
        this.signText2.drawTextBottomLeftAligned(dc, left, this.bottom, fb);
        this.fillExtension(dc, this.extension, left, top, bottom, fb);
      } else {
        this.signText.drawTextTopRightAligned(dc, this.signRight, this.top, fb);
        this.signText2.drawTextBottomRightAligned(dc, this.signRight, this.bottom, fb);
        var x = this.signRight - this.extension.getFullWidth() - this.extension.overhangLeading;
        var bb = this.extension.inkBounds(x, 0);
        this.fillPolygon(dc, [{ x: bb.left, y: top }, { x: bb.right, y: top }, { x: bb.right, y: bottom }, { x: bb.left, y: bottom }], fb);
      }
    }
    paintCurly(dc, fb) {
      if (this.height < this.bracketBreakLimit) { this.signText.drawTextTopLeftAligned(dc, this.signLeft, this.top, fb); return; }
      var mid = this.midText, ext = this.extension, left;
      if (this.signType === 'LeftCurly') {
        left = this.signLeft + mid.getFullWidth() - ext.getFullWidth();
        this.signText.drawTextTopLeftAligned(dc, left, this.top, fb);
        mid.drawTextTopLeftAligned(dc, this.signLeft, this.midY - mid.extent / 2, fb);
        this.signText2.drawTextBottomLeftAligned(dc, left, this.bottom, fb);
      } else {
        left = this.signLeft + this.signText.getFullWidth() - ext.getFullWidth();
        this.signText.drawTextTopLeftAligned(dc, this.signLeft, this.top, fb);
        mid.drawTextTopLeftAligned(dc, left, this.midY - mid.extent / 2, fb);
        this.signText2.drawTextBottomLeftAligned(dc, this.signLeft, this.bottom, fb);
      }
      this.fillExtension(dc, ext, left, this.top + this.signText.extent * 0.9, this.midY - mid.extent * 0.4, fb);
      this.fillExtension(dc, ext, left, this.midY + mid.extent * 0.4, this.bottom - this.signText2.extent * 0.9, fb);
    }
  }

  // ------------------------------------------------------------------ RadicalSign
  class RadicalSign extends KME.EquationBase {
    constructor(owner, parent) { super(owner, parent); this.isStatic = true; this.width = this.fontSize * 0.9; }
    get fontSize() { return super.fontSize; }
    set fontSize(v) { super.fontSize = v; this.width = this.fontSize * 0.9; }
    drawEquation(dc, fb) {
      var L = this.left, B = this.bottom, H = this.height, fs = this.fontSize, R = this.right, T = this.top;
      this.drawPolyline(dc, [
        { x: L, y: B - H * 0.4 }, { x: L + fs * 0.2, y: B - H * 0.5 }, { x: L + fs * 0.4, y: B },
        { x: R - fs * 0.1, y: T + fs * 0.1 }, { x: this.parentEquation.right, y: T + fs * 0.1 }
      ], this.lineThickness, fb, 'miter');
    }
  }

  // ------------------------------------------------------------------ StaticText / StaticSign
  class StaticText extends KME.EquationBase {
    constructor(owner, parent) {
      super(owner, parent);
      this.isStatic = true; this.text = ''; this.fontType = 'STIXGeneral'; this.fontSizeFactor = 1; this.bold = false;
      this.topOffsetFactor = 0; this.leftMarginFactor = 0; this.rightMarginFactor = 0; this.ft = null;
    }
    reformatSign() {
      this.ft = fte(this.text, this.fontType, this.fontSize * this.fontSizeFactor, this.bold);
      this.width = this.ft.getFullWidth() + this.leftMarginFactor * this.fontSize + this.rightMarginFactor * this.fontSize;
      this.height = this.ft.extent;
    }
    get fontSize() { return super.fontSize; }
    set fontSize(v) { super.fontSize = v; if (this.text) this.reformatSign(); }
    drawEquation(dc, fb) {
      this.ft.drawTextTopLeftAligned(dc, this.left + this.leftMarginFactor * this.fontSize, this.top + this.topOffsetFactor * this.height, fb);
    }
    get overhangTrailing() { return this.ft.overhangTrailing; }
    get overhangLeading() { return this.ft.overhangLeading; }
  }

  var SIGN_CHARS = {
    Sum: '∑', Product: '∏', CoProduct: '∐', Intersection: '⋂', Union: '⋃',
    Integral: '∫', DoubleIntegral: '∬', TripleIntegral: '∭', ContourIntegral: '∮',
    SurfaceIntegral: '∯', VolumeIntegral: '∰', ClockContourIntegral: '∲', AntiClockContourIntegral: '∳'
  };
  KME.SIGN_CHARS = SIGN_CHARS;
  function isIntegral(sym) { return /Integral/.test(sym); }

  class StaticSign extends StaticText {
    constructor(owner, parent, symbol, useItalic) {
      super(owner, parent);
      this.symbol = symbol;
      this._italic = !!useItalic;
      this.text = SIGN_CHARS[symbol];
      this.determineFontType(); this.determineFontSizeFactor(); this.determineMargin(); this.reformatSign();
    }
    get useItalicIntegralSign() { return this._italic; }
    set useItalicIntegralSign(v) { this._italic = v; this.determineMargin(); this.determineFontType(); this.reformatSign(); }
    determineMargin() {
      switch (this.symbol) {
        case 'Integral': case 'DoubleIntegral': case 'TripleIntegral': this.leftMarginFactor = 0.02; break;
        case 'ContourIntegral': case 'SurfaceIntegral': case 'VolumeIntegral': case 'ClockContourIntegral': case 'AntiClockContourIntegral':
          this.rightMarginFactor = 0.2; this.leftMarginFactor = 0.1; break;
        case 'Union': case 'Intersection': this.leftMarginFactor = 0.1; this.rightMarginFactor = 0.05; break;
        default: this.rightMarginFactor = 0.05;
      }
    }
    determineFontType() {
      var f = 'STIXSizeOneSym';
      if (isIntegral(this.symbol)) f = this._italic ? 'STIXGeneral' : 'STIXIntegralsUp';
      else if (this.symbol === 'Intersection' || this.symbol === 'Union') f = 'STIXGeneral';
      this.fontType = f;
    }
    determineFontSizeFactor() {
      this.fontSizeFactor = isIntegral(this.symbol) ? 1.5 : (this.symbol === 'Intersection' || this.symbol === 'Union') ? 1.2 : 1;
    }
  }

  // ------------------------------------------------------------------ DivMathSign / DivTriangleSign
  class DivMathSign extends KME.EquationBase {
    constructor(owner, parent) { super(owner, parent); this.isStatic = true; this.isInverted = false; }
    get height() { return super.height; }
    set height(v) { super.height = v; this.width = this.fontSize * 0.25 + this.height * 0.03; }
    drawEquation(dc, fb) {
      var th = this.lineThickness, P = this.parentEquation;
      dc.beginPath(); dc.lineWidth = th; dc.lineCap = 'round'; dc.lineJoin = 'round'; dc.strokeStyle = this.strokeColor(fb);
      // ArcSegment(Size(Width*4.5, Height)) ~ an elliptical arc bulging to the right
      if (this.isInverted) {
        dc.moveTo(P.right, this.bottom - th / 2); dc.lineTo(this.left, this.bottom - th / 2);
        dc.quadraticCurveTo(this.left + this.width * 1.1, this.top + this.height / 2, this.left, this.top);
      } else {
        dc.moveTo(P.right, this.top); dc.lineTo(this.left, this.top);
        dc.quadraticCurveTo(this.left + this.width * 1.1, this.top + this.height / 2, this.left, this.bottom);
      }
      dc.stroke();
    }
  }
  class DivTriangleSign extends KME.EquationBase {
    constructor(owner, parent) { super(owner, parent); this.isStatic = true; }
    get height() { return super.height; }
    set height(v) { super.height = v; this.width = this.fontSize * 0.25 + this.height * 0.06; }
    get bottom() { return super.bottom - this.lineThickness / 2; }
    set bottom(v) { super.bottom = v; }
    drawEquation(dc, fb) {
      this.drawPolyline(dc, [{ x: this.parentEquation.right, y: this.bottom }, { x: this.left, y: this.bottom }, { x: this.right, y: this.top }], this.lineThickness, fb, 'round');
    }
  }

  // ------------------------------------------------------------------ DecorationDrawing
  class DecorationDrawing extends KME.EquationBase {
    constructor(owner, parent, type) {
      super(owner, parent);
      this.decorationType = type; this.isStatic = true;
      this.firstSign = this.secondSign = this.bar = null;
      this.createDecorations(); this.determineHeight();
    }
    createDecorations() {
      var fs = this.fontSize;
      switch (this.decorationType) {
        case 'DoubleArrow': this.firstSign = fte('˂', 'STIXGeneral', fs * 0.7); this.secondSign = fte('˃', 'STIXGeneral', fs * 0.7); break;
        case 'LeftArrow': this.firstSign = fte('˂', 'STIXGeneral', fs * 0.7); break;
        case 'RightArrow': this.firstSign = fte('˃', 'STIXGeneral', fs * 0.7); break;
        case 'Parenthesis':
          if (this.width < fs * 0.8) this.fitFirstSignToWidth('STIXGeneral', '⏜', true);
          else if (this.width < fs * 2) this.fitFirstSignToWidth('STIXSizeOneSym', '⏜');
          else if (this.width < fs * 3) this.fitFirstSignToWidth('STIXSizeTwoSym', '⏜');
          else {
            this.firstSign = fte('', 'STIXNonUnicode', fs * 0.55);
            this.secondSign = fte('', 'STIXNonUnicode', fs * 0.55);
            this.bar = fte('', 'STIXNonUnicode', fs * 0.55);
          }
          break;
        case 'Tilde':
          var w = this.width, f = w < fs / 2 ? 'STIXGeneral' : w < fs ? 'STIXSizeOneSym' : w < fs * 2 ? 'STIXSizeTwoSym' : w < fs * 3 ? 'STIXSizeThreeSym' : w < fs * 4 ? 'STIXSizeFourSym' : 'STIXSizeFiveSym';
          this.fitFirstSignToWidth(f, '˜');
          break;
      }
    }
    fitFirstSignToWidth(font, ch, bold) {
      var factor = 0.1, s;
      do { s = fte(ch, font, this.fontSize * factor, bold); factor += 0.1; }
      while (this.width > s.width - s.overhangLeading - s.overhangTrailing && factor < 60);
      this.firstSign = s;
    }
    get width() { return super.width; }
    set width(v) {
      super.width = v;
      if (['Tilde', 'Parenthesis', 'Hat'].indexOf(this.decorationType) >= 0) { this.createDecorations(); this.determineHeight(); }
    }
    calculateHeight() { this.determineHeight(); }
    get left() { return super.left; }
    set left(v) { super.left = Math.floor(v) + 0.5; }
    get top() { return super.top; }
    set top(v) { super.top = Math.floor(v) + 0.5; }
    get bottom() { return Math.floor(super.bottom) + 0.5; }
    set bottom(v) { super.bottom = v; }
    get fontSize() { return super.fontSize; }
    set fontSize(v) { super.fontSize = v; this.createDecorations(); this.determineHeight(); }
    determineHeight() {
      var th = this.thinLineThickness, fs = this.fontSize;
      switch (this.decorationType) {
        case 'Cross': case 'LeftCross': case 'RightCross': case 'StrikeThrough': this.height = 0; break;
        case 'Bar': this.height = th; break;
        case 'DoubleBar': this.height = th * 2 + fs * 0.1; break;
        case 'Hat': this.height = fs * 0.2 + this.width * 0.02; break;
        case 'LeftArrow': case 'RightArrow': case 'DoubleArrow': case 'Parenthesis': case 'Tilde':
          this.height = this.firstSign ? this.firstSign.extent : fs * 0.3; break;
        case 'RightHarpoonUpBarb': case 'LeftHarpoonUpBarb': case 'RightHarpoonDownBarb': case 'LeftHarpoonDownBarb': this.height = fs * 0.2; break;
        case 'Tortoise': this.height = this.width > fs * 0.333 ? fs * 0.25 : fs * 0.2; break;
      }
    }
    drawEquation(dc, fb) {
      var th = this.thinLineThickness, fs = this.fontSize, L = this.left, R = this.right, T = this.top, B = this.bottom, P = this.parentEquation;
      function p(x, y) { return { x: x, y: y }; }
      switch (this.decorationType) {
        case 'Bar': this.drawLine(dc, L, T, R, T, th, fb); break;
        case 'DoubleBar': this.drawLine(dc, L, T, R, T, th, fb); this.drawLine(dc, L, B - th, R, B - th, th, fb); break;
        case 'Hat': this.drawPolyline(dc, [p(L, B - fs * 0.02), p(this.midX, T + fs * 0.03), p(R, B - fs * 0.02)], th, fb); break;
        case 'LeftArrow': this.firstSign.drawTextTopLeftAligned(dc, L, T, fb); this.drawLine(dc, L + fs * 0.06, this.midY, R, this.midY, th, fb); break;
        case 'RightArrow': this.firstSign.drawTextTopRightAligned(dc, R, T, fb); this.drawLine(dc, L, this.midY, R - fs * 0.06, this.midY, th, fb); break;
        case 'DoubleArrow':
          if (this.width < fs * 0.8) {
            var factor = 0.1, t;
            do { t = fte('↔', 'STIXGeneral', fs * factor); factor += 0.1; } while (this.width > t.getFullWidth() && factor < 30);
            t.drawTextTopLeftAligned(dc, L, T, fb);
          } else {
            this.firstSign.drawTextTopLeftAligned(dc, L, T, fb);
            this.secondSign.drawTextTopRightAligned(dc, R, T, fb);
            this.drawLine(dc, L + fs * 0.06, this.midY, R - fs * 0.06, this.midY, th, fb);
          }
          break;
        case 'Parenthesis':
          if (this.width < fs * 3) this.firstSign.drawTextTopLeftAligned(dc, L, T, fb);
          else {
            this.firstSign.drawTextTopLeftAligned(dc, L, T, fb);
            this.secondSign.drawTextTopLeftAligned(dc, R - this.secondSign.width + this.secondSign.overhangLeading, T, fb);
            var l = L + this.firstSign.getFullWidth() * 0.85, r = R - this.secondSign.getFullWidth() * 0.85, bw = this.bar.getFullWidth() * 0.8;
            while (l < r && bw > 0) {
              this.bar.drawTextTopLeftAligned(dc, l, T, fb);
              l += bw;
              var shoot = (l + bw) - r;
              if (shoot > 0) { l -= shoot; this.bar.drawTextTopLeftAligned(dc, l, T, fb); break; }
            }
          }
          break;
        case 'LeftHarpoonUpBarb': this.fillPolygon(dc, [p(L, B - fs * 0.02), p(L + fs * 0.3, T), p(L + fs * 0.18, B - fs * 0.06), p(R, B - fs * 0.06), p(R, B - fs * 0.02)], fb); break;
        case 'RightHarpoonUpBarb': this.fillPolygon(dc, [p(R, B - fs * 0.02), p(R - fs * 0.3, T), p(R - fs * 0.18, B - fs * 0.06), p(L, B - fs * 0.06), p(L, B - fs * 0.02)], fb); break;
        case 'LeftHarpoonDownBarb': this.fillPolygon(dc, [p(L, T + fs * 0.02), p(L + fs * 0.3, B), p(L + fs * 0.18, T + fs * 0.06), p(R, T + fs * 0.06), p(R, T + fs * 0.02)], fb); break;
        case 'RightHarpoonDownBarb': this.fillPolygon(dc, [p(R, T + fs * 0.02), p(R - fs * 0.3, B), p(R - fs * 0.18, T + fs * 0.06), p(L, T + fs * 0.06), p(L, T + fs * 0.02)], fb); break;
        case 'Tilde': this.firstSign.drawTextTopLeftAligned(dc, L, T, fb); break;
        case 'Tortoise': {
          var h = this.height;
          this.fillPolygon(dc, [p(L, B), p(L + h * 0.5, T), p(R - h * 0.5, T), p(R, B), p(R - h * 0.2, B), p(R - h * 0.7, T + h * 0.3), p(L + h * 0.7, T + h * 0.3), p(L + h * 0.2, B)], fb);
          break;
        }
        case 'Cross': this.drawLine(dc, P.left, P.top, R, P.bottom, th, fb); this.drawLine(dc, L, P.bottom, R, P.top, th, fb); break;
        case 'LeftCross': this.drawLine(dc, P.left, P.top, R, P.bottom, th, fb); break;
        case 'RightCross': this.drawLine(dc, L, P.bottom, R, P.top, th, fb); break;
        case 'StrikeThrough': this.drawLine(dc, L, P.midY, R, P.midY, th, fb); break;
      }
    }
  }

  // ------------------------------------------------------------------ HorizontalBracketSign
  class HorizontalBracketSign extends KME.EquationBase {
    constructor(owner, parent, type) { super(owner, parent); this.signType = type; this.isStatic = true; this.sign = null; }
    get width() { return super.width; }
    set width(v) { super.width = v; this.adjustHeight(); }
    adjustHeight() {
      var fs = this.fontSize, t = this.signType;
      if (t === 'BottomSquare' || t === 'TopSquare') { this.height = fs * 0.3; return; }
      if (this.width < fs * 5) {
        var s = t === 'TopCurly' ? '⏞' : '⏟', w = this.width;
        var f = w < fs ? 'STIXSizeOneSym' : w < fs * 2 ? 'STIXSizeTwoSym' : w < fs * 3 ? 'STIXSizeThreeSym' : w < fs * 4 ? 'STIXSizeFourSym' : 'STIXSizeFiveSym';
        var size = 4, g;
        do { g = fte(s, f, size++); } while (g.width < this.width && size < 2000);
        this.sign = g;
        this.height = g.extent * 1.1;
      } else {
        var sz = fs * 0.55;
        if (t === 'BottomCurly') {
          this.leftPart = fte('', 'STIXNonUnicode', sz); this.sign = fte('', 'STIXNonUnicode', sz); this.rightPart = fte('', 'STIXNonUnicode', sz);
        } else {
          this.leftPart = fte('', 'STIXNonUnicode', sz); this.sign = fte('', 'STIXNonUnicode', sz); this.rightPart = fte('', 'STIXNonUnicode', sz);
        }
        this.height = fs * 0.5;
      }
    }
    drawEquation(dc, fb) {
      var L = this.left, R = this.right, T = this.top, B = this.bottom, th = this.thinLineThickness, lt = this.lineThickness, fs = this.fontSize;
      function p(x, y) { return { x: x, y: y }; }
      var t = this.signType;
      if (t === 'TopSquare') { this.fillPolygon(dc, [p(L, B), p(L, T), p(R, T), p(R, B), p(R - th, B), p(R - th, T + lt), p(L + th, T + lt), p(L + th, B)], fb); return; }
      if (t === 'BottomSquare') { this.fillPolygon(dc, [p(L, B), p(L, T), p(L + th, T), p(L + th, B - lt), p(R - th, B - lt), p(R - th, T), p(R, T), p(R, B)], fb); return; }
      if (this.width < fs * 5) { this.sign.drawTextTopLeftAligned(dc, L, T, fb); return; }
      var line = fte(t === 'TopCurly' ? '' : '', 'STIXNonUnicode', fs * 0.55), sign = this.sign, self = this;
      var ly, signY, sideY;
      if (t === 'TopCurly') { ly = T + sign.extent - line.extent; signY = T; sideY = ly; }
      else { ly = T + this.leftPart.extent - line.extent; signY = ly; sideY = T; }
      this.leftPart.drawTextTopLeftAligned(dc, L, sideY, fb);
      sign.drawTextTopLeftAligned(dc, this.midX - sign.getFullWidth() * 0.5, signY, fb);
      this.rightPart.drawTextTopLeftAligned(dc, R - this.rightPart.getFullWidth(), sideY, fb);
      function fill(l, r) {
        var step = line.getFullWidth() * 0.8;
        while (l < r && step > 0) {
          line.drawTextTopLeftAligned(dc, l, ly, fb);
          l += step;
          var shoot = (l + step) - r;
          if (shoot > 0) { l -= shoot; line.drawTextTopLeftAligned(dc, l, ly, fb); break; }
        }
      }
      fill(L + this.leftPart.getFullWidth() * (t === 'TopCurly' ? 0.9 : 0.85), this.midX - sign.getFullWidth() * 0.4);
      fill(this.midX + sign.getFullWidth() * 0.4, R - this.rightPart.getFullWidth() * 0.8);
      void self;
    }
  }

  KME.BracketSign = BracketSign;
  KME.RadicalSign = RadicalSign;
  KME.StaticText = StaticText;
  KME.StaticSign = StaticSign;
  KME.DivMathSign = DivMathSign;
  KME.DivTriangleSign = DivTriangleSign;
  KME.DecorationDrawing = DecorationDrawing;
  KME.HorizontalBracketSign = HorizontalBracketSign;
})(window.KME = window.KME || {});
