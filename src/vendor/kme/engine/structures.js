/*
 * KBIS Math Editor — editable structures (templates).
 * Port of Editor/Equations/{Division,Root,Bracket,SubSuper,SignComposite,Composite,
 * Decorated,HorizontalBracket,Misc}/*.cs (Jack251970/Math-Editor, MIT).
 * Layout formulas (CalculateWidth/Height, Left/Top setters, RefY) are kept from the
 * original; keyboard navigation is generalised in Structure (slot order + geometry).
 */
(function (KME) {
  'use strict';
  var K = KME.Key, RC = function (o, p, ls) { return new KME.RowContainer(o, p, ls); };

  // ================================================================ Structure base
  class Structure extends KME.EquationContainer {
    constructor(owner, parent) { super(owner, parent); this._slots = []; }
    get slots() { return this._slots; }
    params() { return []; }
    consumeKey(key) {
      if (this.activeChild && this.activeChild.consumeKey(key)) { this.calculateSize(); return true; }
      var s = this.slots, i = s.indexOf(this.activeChild);
      if (i < 0) return false;
      if (key === K.Right && i < s.length - 1 && this.horizontalNext(i, 1)) {
        var n = this.horizontalNext(i, 1); this.activeChild = n; n.moveToStart(); return true;
      }
      if (key === K.Left && i > 0 && this.horizontalNext(i, -1)) {
        var pr = this.horizontalNext(i, -1); this.activeChild = pr; pr.moveToEnd(); return true;
      }
      if (key === K.Up || key === K.Down) {
        var t = this.verticalTarget(i, key);
        if (t) {
          var p = this.activeChild.getVerticalCaretLocation();
          this.activeChild = t;
          t.setCursorOnKeyUpDown(key, { x: p.x, y: key === K.Down ? t.top + 1 : t.bottom - 1 });
          return true;
        }
      }
      return false;
    }
    /** Right/Left between slots: by default the next/previous slot in reading order */
    horizontalNext(i, dir) { var s = this.slots; return s[i + dir] || null; }
    /** Up/Down: nearest slot above/below that overlaps horizontally */
    verticalTarget(i, key) {
      var cur = this.slots[i], best = null, bd = Infinity;
      this.slots.forEach(function (s) {
        if (s === cur) return;
        var below = s.top >= cur.bottom - 1, above = s.bottom <= cur.top + 1;
        if ((key === K.Down && below) || (key === K.Up && above)) {
          var d = key === K.Down ? s.top - cur.bottom : cur.top - s.bottom;
          var ov = Math.min(s.right, cur.right) - Math.max(s.left, cur.left);
          if (ov < 0) d += 1000 - ov;
          if (d < bd) { bd = d; best = s; }
        }
      });
      return best;
    }
    nextSlot(dir) {
      var s = this.slots, i = s.indexOf(this.activeChild);
      var n = s[i + dir];
      if (!n) return false;
      this.activeChild = n;
      if (dir > 0) n.moveToStart(); else n.moveToEnd();
      return true;
    }
    consumeMouseClick(p) {
      var s = this.slots, hit = null, i;
      for (i = 0; i < s.length; i++) if (s[i].contains(p)) { hit = s[i]; break; }
      if (!hit) {
        var bd = Infinity;
        s.forEach(function (sl) {
          var dx = Math.max(sl.left - p.x, 0, p.x - sl.right), dy = Math.max(sl.top - p.y, 0, p.y - sl.bottom);
          var d = dx * dx + dy * dy; if (d < bd) { bd = d; hit = sl; }
        });
      }
      if (!hit) return false;
      this.activeChild = hit;
      return hit.consumeMouseClick(p);
    }
    setCursorOnKeyUpDown(key, p) {
      var s = this.slots, best = null, bd = Infinity;
      s.forEach(function (sl) {
        var dy = key === K.Up ? Math.abs(sl.bottom - p.y) : Math.abs(sl.top - p.y);
        var dx = Math.max(sl.left - p.x, 0, p.x - sl.right);
        var d = dy + dx * 2; if (d < bd) { bd = d; best = sl; }
      });
      if (best) { this.activeChild = best; best.setCursorOnKeyUpDown(key, p); }
    }
    add() { for (var i = 0; i < arguments.length; i++) this.childEquations.push(arguments[i]); }
  }
  KME.Structure = Structure;

  function reg(name, cls) { KME.register(name, cls); }

  // ================================================================ Division
  class DivRegular extends Structure {
    constructor(owner, parent, barCount, isSmall) {
      super(owner, parent);
      this.barCount = barCount == null ? 1 : barCount; this.isSmall = !!isSmall;
      if (this.isSmall) this.subLevel++;
      this.topEquation = RC(owner, this); this.bottomEquation = RC(owner, this);
      if (this.isSmall) {
        this.topEquation.fontFactor = this.subFontFactor; this.bottomEquation.fontFactor = this.subFontFactor;
        this.topEquation.applySymbolGap = false; this.bottomEquation.applySymbolGap = false;
      }
      this.activeChild = this.topEquation;
      this.add(this.topEquation, this.bottomEquation);
      this._slots = [this.topEquation, this.bottomEquation];
    }
    params() { return [this.barCount, this.isSmall]; }
    get divType() { return this.isSmall ? 'DivRegularSmall' : this.barCount === 0 ? 'DivNoBar' : this.barCount === 2 ? 'DivDoubleBar' : this.barCount === 3 ? 'DivTripleBar' : 'DivRegular'; }
    get extraWidth() { return this.fontSize * 0.2; }
    get extraHeight() { return this.fontSize * 0.2; }
    drawEquation(dc, fb) {
      super.drawEquation(dc, fb);
      var l = this.left + this.extraWidth * 0.5, r = this.right - this.extraWidth * 0.5, m = this.midY, eh = this.extraHeight, lt = this.lineThickness, self = this;
      var ys = this.barCount === 0 ? [] : this.barCount === 1 ? [m] : this.barCount === 2 ? [m - eh / 2, m + eh / 2] : [m - eh, m, m + eh];
      ys.forEach(function (y) { self.drawLine(dc, l, y, r, y, lt, fb); });
    }
    get left() { return super.left; }
    set left(v) { super.left = v; this.topEquation.midX = this.midX; this.bottomEquation.midX = this.midX; }
    get top() { return super.top; }
    set top(v) { super.top = v; this.topEquation.top = v; this.bottomEquation.bottom = this.bottom; }
    calculateWidth() { this.width = Math.max(this.topEquation.width, this.bottomEquation.width) + this.extraWidth; }
    calculateHeight() { this.height = this.topEquation.height + this.bottomEquation.height + this.extraHeight * 1.6 + Math.max(0, this.barCount - 1) * this.extraHeight; }
    get refY() { return this.topEquation.height + this.extraHeight * ((this.barCount + 1.0) / 2); }
  }
  reg('DivRegular', DivRegular);

  class DivHorizontal extends Structure {
    constructor(owner, parent, isSmall) {
      super(owner, parent);
      this.isSmall = !!isSmall;
      if (this.isSmall) this.subLevel++;
      this.topEquation = RC(owner, this); this.bottomEquation = RC(owner, this);
      if (this.isSmall) {
        this.topEquation.fontFactor = this.subFontFactor; this.bottomEquation.fontFactor = this.subFontFactor;
        this.topEquation.applySymbolGap = false; this.bottomEquation.applySymbolGap = false;
      }
      this.activeChild = this.topEquation;
      this.add(this.topEquation, this.bottomEquation);
      this._slots = [this.topEquation, this.bottomEquation];
    }
    params() { return [this.isSmall]; }
    get divType() { return this.isSmall ? 'DivHorizSmall' : 'DivHoriz'; }
    get extraWidth() { return this.fontSize * 0.3; }
    drawEquation(dc, fb) {
      super.drawEquation(dc, fb);
      this.drawLine(dc, this.bottomEquation.left - this.extraWidth / 10, this.top, this.topEquation.right + this.extraWidth / 10, this.bottom, this.lineThickness, fb);
    }
    adjustHorizontal() { this.topEquation.left = this.left; this.bottomEquation.left = this.topEquation.right + this.extraWidth; }
    get left() { return super.left; }
    set left(v) { super.left = v; this.adjustHorizontal(); }
    get top() { return super.top; }
    set top(v) { super.top = v; this.topEquation.midY = this.midY; this.bottomEquation.midY = this.midY; }
    get refY() { return Math.max(this.topEquation.refY, this.bottomEquation.refY); }
    calculateWidth() { this.width = this.topEquation.width + this.bottomEquation.width + this.extraWidth; this.adjustHorizontal(); }
    calculateHeight() { this.height = Math.max(this.topEquation.height, this.bottomEquation.height); }
  }
  reg('DivHorizontal', DivHorizontal);

  class DivSlanted extends Structure {
    constructor(owner, parent, isSmall) {
      super(owner, parent);
      this.isSmall = !!isSmall;
      if (this.isSmall) this.subLevel++;
      this.topEquation = RC(owner, this); this.bottomEquation = RC(owner, this);
      if (this.isSmall) {
        this.topEquation.fontFactor = this.subFontFactor; this.bottomEquation.fontFactor = this.subFontFactor;
        this.topEquation.applySymbolGap = false; this.bottomEquation.applySymbolGap = false;
      }
      this.centerX = 0; this.slantXTop = 0; this.slantXBottom = 0;
      this.activeChild = this.topEquation;
      this.add(this.topEquation, this.bottomEquation);
      this._slots = [this.topEquation, this.bottomEquation];
    }
    params() { return [this.isSmall]; }
    get divType() { return this.isSmall ? 'DivSlantedSmall' : 'DivSlanted'; }
    get extraWidth() { return this.fontSize * 0.1; }
    get extraHeight() { return this.fontSize * 0.1; }
    drawEquation(dc, fb) {
      super.drawEquation(dc, fb);
      this.drawLine(dc, this.left + this.centerX + this.slantXTop, this.top, this.left + this.centerX - this.slantXBottom, this.bottom, this.lineThickness, fb);
    }
    get left() { return super.left; }
    set left(v) {
      super.left = v;
      this.topEquation.right = this.left + this.centerX - this.extraWidth / 2;
      this.bottomEquation.left = this.left + this.centerX + this.extraWidth / 2;
    }
    get top() { return super.top; }
    set top(v) { super.top = v; this.topEquation.top = this.top; this.bottomEquation.bottom = this.bottom; }
    calculateSize() { this.calculateHeight(); this.calculateWidth(); }
    calculateWidth() {
      var t = this.topEquation, b = this.bottomEquation, ew = this.extraWidth, eh = this.extraHeight;
      var width = t.width + b.width + ew;
      this.slantXTop = Math.sin(Math.PI / 5) * (t.height + eh / 2);
      this.slantXBottom = Math.sin(Math.PI / 5) * (b.height + eh / 2);
      // Rect(0,0,width,H).Union(points) in the original: only the X extent matters here
      var minX = 0, maxX = width;
      maxX = Math.max(maxX, t.width + this.slantXTop + ew / 2);
      maxX = Math.max(maxX, b.width + this.slantXBottom + ew / 2);
      this.width = maxX - minX;
      this.centerX = this.width - Math.max(this.slantXTop, b.width) - ew / 2;
    }
    calculateHeight() { this.height = this.topEquation.height + this.bottomEquation.height + this.extraHeight; }
  }
  reg('DivSlanted', DivSlanted);

  class DivMath extends Structure {
    /** variant: 'Plain' | 'Inverted' | 'WithTop' | 'WithBottom' */
    constructor(owner, parent, variant) {
      super(owner, parent);
      this.variant = variant || 'Plain';
      this.divMathSign = new KME.DivMathSign(owner, this);
      this.insideEquation = RC(owner, this);
      this.activeChild = this.insideEquation;
      this.add(this.insideEquation, this.divMathSign);
      this._slots = [this.insideEquation];
      if (this.variant === 'Inverted' || this.variant === 'WithBottom') this.divMathSign.isInverted = true;
      if (this.variant === 'WithTop' || this.variant === 'WithBottom') {
        this.outerEquation = RC(owner, this);
        this.outerEquation.hAlignment = 'Right';
        this.add(this.outerEquation);
        this._slots = this.variant === 'WithTop' ? [this.outerEquation, this.insideEquation] : [this.insideEquation, this.outerEquation];
      }
    }
    params() { return [this.variant]; }
    get divType() { return { Plain: 'DivMath', Inverted: 'DivMathInverted', WithTop: 'DivMathWithTop', WithBottom: 'DivInvertedWithBottom' }[this.variant]; }
    get extraHeight() { return this.fontSize * 0.3; }
    get verticalGap() { return this.fontSize * 0.1; }
    get leftGap() { return this.fontSize * 0.1; }
    get hasOuter() { return !!this.outerEquation; }
    get top() { return super.top; }
    set top(v) { super.top = v; this.adjustVertical(); }
    adjustVertical() {
      var vg = this.verticalGap, ins = this.insideEquation, s = this.divMathSign, o = this.outerEquation;
      switch (this.variant) {
        case 'Plain': ins.top = this.top + vg; s.top = this.top + vg; break;
        case 'Inverted': ins.top = this.top + vg; s.bottom = this.bottom; break;
        case 'WithTop': o.top = this.top; ins.top = o.bottom + vg; s.top = o.bottom + vg; break;
        case 'WithBottom': o.bottom = this.bottom; ins.top = this.top; s.bottom = o.top - vg; break;
      }
    }
    calculateSize() { this.calculateHeight(); this.calculateWidth(); this.left = this.left; this.top = this.top; }
    calculateWidth() {
      if (this.hasOuter) this.width = Math.max(this.insideEquation.width, this.outerEquation.width) + this.divMathSign.width + this.leftGap;
      else this.width = this.insideEquation.width + this.divMathSign.width + this.leftGap;
    }
    calculateHeight() {
      if (this.hasOuter) {
        this.height = this.outerEquation.height + this.insideEquation.height + this.extraHeight;
        this.divMathSign.height = this.insideEquation.firstRow.height + this.extraHeight;
      } else {
        this.divMathSign.height = this.insideEquation.firstRow.height + this.extraHeight;
        this.height = Math.max(this.insideEquation.height + this.extraHeight, this.divMathSign.height);
      }
    }
    get left() { return super.left; }
    set left(v) {
      super.left = v;
      this.divMathSign.left = v + this.leftGap;
      if (this.hasOuter) { this.insideEquation.right = this.right; this.outerEquation.right = this.right; }
      else this.insideEquation.left = this.divMathSign.right;
    }
    get refY() {
      var ins = this.insideEquation, rows = ins.rows;
      switch (this.variant) {
        case 'Plain': return ins.firstRow.refY + this.verticalGap;
        case 'Inverted': return this.verticalGap + ins.rowOffset(rows.length - 1) + rows[rows.length - 1].refY;
        case 'WithTop': return this.outerEquation.height + ins.firstRow.refY + this.verticalGap;
        default: return ins.height - (ins.firstRow.height - ins.firstRow.refY);
      }
    }
  }
  reg('DivMath', DivMath);

  class DivTriangle extends Structure {
    constructor(owner, parent, isFixed) {
      super(owner, parent);
      this.isFixed = !!isFixed;
      this.sign = new KME.DivTriangleSign(owner, this);
      this.insideEquation = RC(owner, this);
      this.activeChild = this.insideEquation;
      this.add(this.insideEquation, this.sign);
      this._slots = [this.insideEquation];
    }
    params() { return [this.isFixed]; }
    get divType() { return this.isFixed ? 'DivTriangleFixed' : 'DivTriangleExpanding'; }
    get extraHeight() { return this.fontSize * 0.2; }
    get leftGap() { return this.fontSize * 0.1; }
    get top() { return super.top; }
    set top(v) { super.top = v; this.sign.bottom = this.bottom; this.insideEquation.top = this.top; }
    calculateSize() { this.calculateHeight(); this.calculateWidth(); this.left = this.left; this.top = this.top; }
    calculateWidth() { this.width = this.insideEquation.width + this.sign.width + this.leftGap * 2; }
    calculateHeight() {
      var rows = this.insideEquation.rows;
      this.sign.height = (this.isFixed ? rows[rows.length - 1].height : this.insideEquation.height) + this.extraHeight;
      this.height = this.insideEquation.height + this.extraHeight;
    }
    get left() { return super.left; }
    set left(v) { super.left = v; this.sign.left = v + this.leftGap; this.insideEquation.left = this.sign.right + this.leftGap; }
    get refY() { var r = this.insideEquation.rows; return this.insideEquation.rowOffset(r.length - 1) + r[r.length - 1].refY; }
  }
  reg('DivTriangle', DivTriangle);

  // ================================================================ Roots
  class SquareRoot extends Structure {
    constructor(owner, parent) {
      super(owner, parent);
      this.radicalSign = new KME.RadicalSign(owner, this);
      this.insideEquation = RC(owner, this);
      this.activeChild = this.insideEquation;
      this.add(this.insideEquation, this.radicalSign);
      this._slots = [this.insideEquation];
    }
    get extraHeight() { return this.fontSize * 0.15; }
    get leftGap() { return this.fontSize * 0.1; }
    get top() { return super.top; }
    set top(v) { super.top = v; this.adjustVertical(); }
    adjustVertical() { this.insideEquation.bottom = this.bottom; this.radicalSign.top = this.top; }
    calculateWidth() { this.width = this.insideEquation.width + this.radicalSign.width + this.leftGap; }
    calculateHeight() { this.height = this.insideEquation.height + this.extraHeight; this.radicalSign.height = this.height; this.adjustVertical(); }
    get left() { return super.left; }
    set left(v) { super.left = v; this.radicalSign.left = v + this.leftGap; this.insideEquation.left = this.radicalSign.right; }
    get refY() { return this.insideEquation.refY + this.extraHeight; }
  }
  reg('SquareRoot', SquareRoot);

  class NRoot extends Structure {
    constructor(owner, parent) {
      super(owner, parent);
      this.radicalSign = new KME.RadicalSign(owner, this);
      this.insideEquation = RC(owner, this);
      this.nthRootEquation = RC(owner, this);
      this.nthRootEquation.applySymbolGap = false;
      this.nthRootEquation.fontFactor = this.subFontFactor;
      this.activeChild = this.insideEquation;
      this.add(this.insideEquation, this.radicalSign, this.nthRootEquation);
      this._slots = [this.nthRootEquation, this.insideEquation];
    }
    enterFrom(dir) {
      // MathType puts the caret in the radicand first; Left from the radicand reaches the index
      this.activeChild = this.insideEquation;
      if (dir > 0) this.insideEquation.moveToStart(); else this.insideEquation.moveToEnd();
      return true;
    }
    get extraHeight() { return this.fontSize * 0.15; }
    get hGap() { return this.fontSize * 0.5; }
    get leftPadding() { return this.fontSize * 0.1; }
    get top() { return super.top; }
    set top(v) { super.top = v; this.adjustVertical(); }
    adjustVertical() {
      this.insideEquation.bottom = this.bottom;
      this.radicalSign.bottom = this.bottom;
      this.nthRootEquation.bottom = this.radicalSign.midY - this.fontSize * 0.05;
    }
    calculateWidth() { this.width = Math.max(this.nthRootEquation.width + this.hGap, this.radicalSign.width) + this.insideEquation.width + this.leftPadding; }
    calculateHeight() {
      this.height = this.insideEquation.height + Math.max(0, this.nthRootEquation.height - this.insideEquation.height / 2 + this.fontSize * 0.05) + this.extraHeight;
    }
    get height() { return super.height; }
    set height(v) {
      super.height = v;
      if (this.radicalSign) { this.radicalSign.height = this.insideEquation.height + this.extraHeight; this.adjustVertical(); }
    }
    get refY() { return this.insideEquation.refY + Math.max(0, this.nthRootEquation.height - this.insideEquation.height / 2 + this.fontSize * 0.05) + this.extraHeight; }
    get left() { return super.left; }
    set left(v) {
      super.left = v;
      if (this.nthRootEquation.width + this.hGap > this.radicalSign.width) {
        this.nthRootEquation.left = this.left + this.leftPadding;
        this.radicalSign.right = this.nthRootEquation.right + this.hGap;
      } else {
        this.radicalSign.left = this.left + this.leftPadding;
        this.nthRootEquation.right = this.radicalSign.right - this.hGap;
      }
      this.insideEquation.left = this.radicalSign.right;
    }
  }
  reg('NRoot', NRoot);

  // ================================================================ Brackets
  class Bracket extends Structure {
    constructor(owner, parent) {
      super(owner, parent);
      this.insideEq = RC(owner, this);
      this.activeChild = this.insideEq;
      this._slots = [this.insideEq];
    }
    get extraHeight() { return this.fontSize * 0.2; }
    get top() { return super.top; }
    set top(v) {
      super.top = v;
      this.insideEq.midY = this.midY;
      this.bracketSign.midY = this.midY;
      if (this.bracketSign2) this.bracketSign2.top = this.bracketSign.top;
    }
    calculateSize() { this.calculateHeight(); this.calculateWidth(); }
    calculateWidth() { this.width = this.insideEq.width + this.bracketSign.width + (this.bracketSign2 ? this.bracketSign2.width : 0); }
    calculateHeight() {
      this.height = Math.max(this.insideEq.refY, this.insideEq.refYReverse) * 2 + this.extraHeight;
      this.bracketSign.height = this.height;
      if (this.bracketSign2) this.bracketSign2.height = this.bracketSign.height;
    }
  }
  class LeftRightBracket extends Bracket {
    constructor(owner, parent, leftType, rightType) {
      super(owner, parent);
      this.bracketSign = new KME.BracketSign(owner, this, leftType);
      this.bracketSign2 = new KME.BracketSign(owner, this, rightType);
      this.add(this.insideEq, this.bracketSign, this.bracketSign2);
    }
    params() { return [this.bracketSign.signType, this.bracketSign2.signType]; }
    get left() { return super.left; }
    set left(v) { super.left = v; this.bracketSign.left = v; this.insideEq.left = this.bracketSign.right; this.bracketSign2.left = this.insideEq.right; }
  }
  reg('LeftRightBracket', LeftRightBracket);
  class LeftBracket extends Bracket {
    constructor(owner, parent, type) {
      super(owner, parent);
      this.bracketSign = new KME.BracketSign(owner, this, type);
      this.add(this.insideEq, this.bracketSign);
    }
    params() { return [this.bracketSign.signType]; }
    get left() { return super.left; }
    set left(v) { super.left = v; this.bracketSign.left = v; this.insideEq.left = this.bracketSign.right; }
  }
  reg('LeftBracket', LeftBracket);
  class RightBracket extends Bracket {
    constructor(owner, parent, type) {
      super(owner, parent);
      this.bracketSign = new KME.BracketSign(owner, this, type);
      this.add(this.insideEq, this.bracketSign);
    }
    params() { return [this.bracketSign.signType]; }
    get left() { return super.left; }
    set left(v) { super.left = v; this.insideEq.left = v; this.bracketSign.left = this.insideEq.right; }
  }
  reg('RightBracket', RightBracket);

  class DoubleArrowBarBracket extends Structure {
    constructor(owner, parent) {
      super(owner, parent);
      this.leftArrowSign = new KME.BracketSign(owner, this, 'LeftAngle');
      this.rightArrowSign = new KME.BracketSign(owner, this, 'RightAngle');
      this.leftEquation = RC(owner, this); this.rightEquation = RC(owner, this);
      this.activeChild = this.leftEquation;
      this.add(this.leftEquation, this.leftArrowSign, this.rightArrowSign, this.rightEquation);
      this._slots = [this.leftEquation, this.rightEquation];
    }
    get extraHeight() { return this.fontSize * 0.2; }
    get midSpace() { return this.fontSize * 0.5; }
    drawEquation(dc, fb) {
      super.drawEquation(dc, fb);
      var x = this.leftEquation.right + this.midSpace / 2;
      this.drawLine(dc, x, this.top + this.extraHeight / 2, x, this.bottom - this.extraHeight / 2, this.thinLineThickness, fb);
    }
    get top() { return super.top; }
    set top(v) {
      super.top = v;
      this.leftEquation.midY = this.midY; this.rightEquation.midY = this.midY;
      this.leftArrowSign.top = this.top; this.rightArrowSign.top = this.top;
    }
    get left() { return super.left; }
    set left(v) {
      super.left = v;
      this.leftArrowSign.left = v; this.leftEquation.left = this.leftArrowSign.right;
      this.rightEquation.left = this.leftEquation.right + this.midSpace; this.rightArrowSign.left = this.rightEquation.right;
    }
    calculateSize() { this.calculateHeight(); this.calculateWidth(); }
    calculateWidth() { this.width = this.leftEquation.width + this.leftArrowSign.width + this.rightArrowSign.width + this.rightEquation.width + this.midSpace; }
    calculateHeight() {
      this.height = Math.max(this.leftEquation.height, this.rightEquation.height) + this.extraHeight;
      this.leftArrowSign.height = this.height - this.extraHeight * 0.5;
      this.rightArrowSign.height = this.leftArrowSign.height;
    }
    get refY() { return Math.max(this.leftEquation.refY, this.rightEquation.refY); }
  }
  reg('DoubleArrowBarBracket', DoubleArrowBarBracket);

  // ================================================================ Sub / Super
  class SubSuperBase extends Structure {
    constructor(owner, parent, position) {
      super(owner, parent);
      this.applySymbolGap = false;
      this.subLevel++;
      this.position = position || 'Right';
      this.buddy = null;
    }
    params() { return [this.position]; }
    get Buddy() { return this.buddy || this.parentEquation.activeChild || this.parentEquation.childEquations[0]; }
    get padding() { return (this.buddy instanceof KME.TextEquation) ? this.fontSize * 0.01 : this.fontSize * 0.05; }
    get superOverlap() { return this.fontSize * 0.35; }
    get subOverlap() {
      var oha = (this.buddy instanceof KME.TextEquation) ? this.buddy.getCornerDescent(this.position) : 0;
      return this.fontSize * 0.1 - oha;
    }
    setBuddy(b) { this.buddy = b; this.calculateHeight(); }
    scriptFactor() { return this.subLevel === 1 ? this.subFontFactor : this.subSubFontFactor; }
  }
  KME.SubSuperBase = SubSuperBase;

  class Super extends SubSuperBase {
    constructor(owner, parent, position) {
      super(owner, parent, position);
      this.rowContainer = RC(owner, this);
      if (this.subLevel <= 2) this.rowContainer.fontFactor = this.scriptFactor();
      this.activeChild = this.rowContainer;
      this.add(this.rowContainer);
      this._slots = [this.rowContainer];
    }
    calculateHeight() { this.height = this.rowContainer.height + this.Buddy.refY - this.superOverlap; }
    get top() { return super.top; }
    set top(v) { super.top = v; this.rowContainer.top = v; }
    calculateWidth() { this.width = this.rowContainer.width + this.padding * 2; }
    get left() { return super.left; }
    set left(v) { super.left = v; this.rowContainer.left = this.left + this.padding; }
    get refY() { return this.height; }
  }
  reg('Super', Super);

  class Sub extends SubSuperBase {
    constructor(owner, parent, position) {
      super(owner, parent, position);
      this.rowContainer = RC(owner, this);
      if (this.subLevel <= 2) this.rowContainer.fontFactor = this.scriptFactor();
      this.activeChild = this.rowContainer;
      this.add(this.rowContainer);
      this._slots = [this.rowContainer];
    }
    calculateWidth() { this.width = this.rowContainer.width + this.padding * 2; }
    get left() { return super.left; }
    set left(v) { super.left = v; this.rowContainer.left = this.left + this.padding; }
    get margin() {
      var l = (this.buddy instanceof KME.TextEquation && this.position === 'Right') ? this.buddy.overhangTrailing : 0;
      return { left: l, right: 0, top: 0, bottom: 0 };
    }
    calculateHeight() { this.height = this.rowContainer.height - this.subOverlap; }
    get top() { return super.top; }
    set top(v) { super.top = v; this.rowContainer.bottom = this.bottom; }
    get refY() { return 0; }
  }
  reg('Sub', Sub);

  class SubAndSuper extends SubSuperBase {
    constructor(owner, parent, position) {
      super(owner, parent, position);
      this.superEquation = RC(owner, this); this.subEquation = RC(owner, this);
      var f = this.subLevel === 1 ? this.subFontFactor : this.subSubFontFactor;
      this.superEquation.fontFactor = f; this.subEquation.fontFactor = f;
      this.activeChild = this.superEquation;
      this.add(this.superEquation, this.subEquation);
      this._slots = [this.superEquation, this.subEquation];
    }
    enterFrom(dir) {
      // like MathType: entering from the left starts in the subscript
      var s = dir > 0 ? this.subEquation : this.superEquation;
      this.activeChild = s; if (dir > 0) s.moveToStart(); else s.moveToEnd();
      return true;
    }
    horizontalNext() { return null; }
    calculateWidth() { this.width = Math.max(this.subEquation.width, this.superEquation.width) + this.padding * 2; }
    calculateHeight() {
      var b = this.Buddy;
      if (b instanceof KME.TextEquation) {
        this.height = (this.superEquation.height + b.refY - this.superOverlap) + (this.subEquation.height - this.subOverlap);
      } else {
        this.height = b.height - this.superOverlap - this.subOverlap * 2 + this.subEquation.height + this.superEquation.height;
      }
    }
    get top() { return super.top; }
    set top(v) { super.top = v; this.superEquation.top = v; this.subEquation.bottom = this.bottom; }
    get refY() { return this.superEquation.height + this.Buddy.refY - this.superOverlap; }
    get left() { return super.left; }
    set left(v) {
      super.left = v;
      if (this.position === 'Right') { this.subEquation.left = this.left + this.padding; this.superEquation.left = this.left + this.padding; }
      else { this.subEquation.right = this.right - this.padding; this.superEquation.right = this.right - this.padding; }
    }
  }
  reg('SubAndSuper', SubAndSuper);

  // ================================================================ Sign composites (Σ, Π, ∫ ...)
  class SignComposite extends Structure {
    constructor(owner, parent, position, symbol, useItalic) {
      super(owner, parent);
      this.position = position; // None | Bottom | BottomAndTop | Sub | SubAndSuper
      this.mainEquation = RC(owner, this);
      this.sign = new KME.StaticSign(owner, this, symbol, useItalic);
      this.activeChild = this.mainEquation;
      if (position !== 'None') this.subLevel++;
      if (position === 'Bottom' || position === 'BottomAndTop' || position === 'Sub' || position === 'SubAndSuper') {
        this.bottomEquation = RC(owner, this); this.bottomEquation.applySymbolGap = false; this.bottomEquation.fontFactor = this.subFontFactor;
      }
      if (position === 'BottomAndTop' || position === 'SubAndSuper') {
        this.topEquation = RC(owner, this); this.topEquation.applySymbolGap = false; this.topEquation.fontFactor = this.subFontFactor;
      }
      this.add(this.mainEquation, this.sign);
      if (this.bottomEquation) this.add(this.bottomEquation);
      if (this.topEquation) this.add(this.topEquation);
      this._slots = [this.bottomEquation, this.topEquation, this.mainEquation].filter(Boolean);
      this.subMinus = 0; this.superMinus = 0; this.leftMinus = 0; this.maxUpperHalf = 0;
    }
    params() { return [this.position, this.sign.symbol, this.sign.useItalicIntegralSign]; }
    get symbol() { return this.sign.symbol; }
    get isIntegral() { return /Integral/.test(this.sign.symbol); }
    enterFrom(dir) {
      var s = dir > 0 ? (this.bottomEquation || this.mainEquation) : this.mainEquation;
      this.activeChild = s; if (dir > 0) s.moveToStart(); else s.moveToEnd();
      return true;
    }
    horizontalNext(i, dir) {
      var s = this.slots[i];
      if (dir > 0 && s !== this.mainEquation) return this.mainEquation;
      if (dir < 0 && s === this.mainEquation) return this.topEquation || this.bottomEquation || null;
      return null;
    }
    get hGap() { return this.position === 'SubAndSuper' || this.position === 'Sub' ? this.fontSize * 0.06 : this.fontSize * 0.02; }
    get vGap() { return this.fontSize * 0.05; }
    get subOverlapSign() { return this.fontSize * 0.5; }
    calculateWidth() {
      var s = this.sign, m = this.mainEquation, b = this.bottomEquation, t = this.topEquation, maxLeft;
      switch (this.position) {
        case 'None': this.width = s.width + m.width; break;
        case 'Bottom':
          maxLeft = Math.max(s.width, b.width);
          this.width = maxLeft + m.width + this.hGap; break;
        case 'BottomAndTop':
          maxLeft = Math.max(s.width, Math.max(b.width, t.width));
          this.width = maxLeft + m.width + this.hGap; break;
        case 'Sub':
          this.leftMinus = this.isIntegral ? s.overhangTrailing : 0;
          this.width = s.width + b.width + m.width + this.hGap + this.leftMinus; break;
        case 'SubAndSuper':
          if (this.isIntegral) { this.subMinus = s.overhangTrailing; this.superMinus = s.overhangLeading + (s.useItalicIntegralSign ? this.fontSize * 0.1 : 0); }
          this.width = s.width + Math.max(b.width + this.subMinus, t.width + this.superMinus) + m.width + this.hGap; break;
      }
      this.left = this.left;
    }
    calculateHeight() {
      var s = this.sign, m = this.mainEquation, b = this.bottomEquation, t = this.topEquation, up, low;
      switch (this.position) {
        case 'None': this.height = Math.max(s.refY, m.refY) + Math.max(s.refY, m.height - m.refY); break;
        case 'Bottom':
          up = Math.max(m.refY, s.refY);
          low = Math.max(s.refY + this.vGap + b.height, m.height - m.refY);
          this.height = up + low; break;
        case 'BottomAndTop':
          up = Math.max(s.refY + this.vGap + t.height, m.refY);
          low = Math.max(s.refY + this.vGap + b.height, m.height - m.refY);
          this.height = up + low; break;
        case 'Sub':
          this.maxUpperHalf = Math.max(m.refY, s.refY);
          low = Math.max(m.refYReverse, s.refYReverse + b.height - this.subOverlapSign);
          this.height = low + this.maxUpperHalf; break;
        case 'SubAndSuper':
          this.height = Math.max(s.height * 0.5 + b.height + t.height, m.height); break;
      }
      this.top = this.top;
    }
    get refY() {
      var s = this.sign, m = this.mainEquation, t = this.topEquation;
      switch (this.position) {
        case 'None': return Math.max(s.refY, m.refY);
        case 'Bottom': return Math.max(s.refY, m.refY);
        case 'BottomAndTop': return Math.max(s.refY + t.height + this.vGap, m.refY);
        case 'Sub': return this.maxUpperHalf;
        default: return Math.max(t.height + s.height * 0.3, m.refY);
      }
    }
    get top() { return super.top; }
    set top(v) {
      super.top = v;
      var s = this.sign, m = this.mainEquation, b = this.bottomEquation, t = this.topEquation, vg = this.vGap;
      switch (this.position) {
        case 'None': s.midY = this.midY; m.midY = this.midY; break;
        case 'Bottom':
          if (m.refY > s.refY) { s.midY = this.midY; m.midY = this.midY; b.top = s.bottom + vg; }
          else { b.bottom = this.bottom; s.bottom = b.top - vg; m.midY = s.midY; }
          break;
        case 'BottomAndTop':
          if (m.refY > s.refY + vg + t.height) { m.midY = this.midY; s.midY = this.midY; t.bottom = s.top - vg; b.top = s.bottom + vg; }
          else { t.top = this.top; s.top = t.bottom + vg; b.top = s.bottom + vg; m.midY = s.midY; }
          break;
        case 'Sub': s.midY = this.midY; m.midY = this.midY; b.top = s.bottom - this.subOverlapSign; break;
        case 'SubAndSuper':
          s.midY = this.midY; m.midY = this.midY;
          b.top = s.bottom - s.height * 0.3; t.bottom = s.top + s.height * 0.2; break;
      }
    }
    get left() { return super.left; }
    set left(v) {
      super.left = v;
      var s = this.sign, m = this.mainEquation, b = this.bottomEquation, t = this.topEquation, maxLeft;
      switch (this.position) {
        case 'None': s.left = v; m.left = s.right; break;
        case 'Bottom':
          maxLeft = Math.max(s.width, b.width);
          s.midX = v + maxLeft / 2; b.midX = s.midX; m.left = Math.max(b.right, s.right) + this.hGap; break;
        case 'BottomAndTop':
          maxLeft = Math.max(s.width, Math.max(b.width, t.width));
          s.midX = v + maxLeft / 2; t.midX = s.midX; b.midX = s.midX;
          m.left = Math.max(Math.max(t.right, b.right), s.right) + this.hGap; break;
        case 'Sub': s.left = v; b.left = s.right + this.leftMinus; m.left = b.right + this.hGap; break;
        case 'SubAndSuper':
          s.left = v; b.left = s.right + this.subMinus; t.left = s.right + this.superMinus;
          m.left = Math.max(b.right, t.right) + this.hGap; break;
      }
    }
  }
  reg('SignComposite', SignComposite);

  // ================================================================ Composite (limits over/under any expression)
  class Composite extends Structure {
    /** position: Bottom | Top | BottomAndTop | Sub | Super | SubAndSuper */
    constructor(owner, parent, position, isBig) {
      super(owner, parent);
      this.position = position; this.isCompositeBig = !!isBig;
      this.mainRowContainer = RC(owner, this);
      if (this.isCompositeBig) this.mainRowContainer.fontFactor = 1.3;
      this.subLevel++;
      this.activeChild = this.mainRowContainer;
      var needBottom = /Bottom|Sub/.test(position), needTop = /Top|Super/.test(position);
      if (needBottom) { this.bottomRow = RC(owner, this); this.bottomRow.fontFactor = this.subFontFactor; this.bottomRow.applySymbolGap = false; }
      if (needTop) { this.topRow = RC(owner, this); this.topRow.fontFactor = this.subFontFactor; this.topRow.applySymbolGap = false; }
      this.add(this.mainRowContainer);
      if (this.bottomRow) this.add(this.bottomRow);
      if (this.topRow) this.add(this.topRow);
      this._slots = [this.mainRowContainer, this.topRow, this.bottomRow].filter(Boolean);
    }
    params() { return [this.position, this.isCompositeBig]; }
    get bottomGap() { return this.fontSize / 20; }
    get subOverlap() { return this.fontSize * 0.4; }
    get superOverlap() { return this.fontSize * 0.32; }
    get left() { return super.left; }
    set left(v) {
      super.left = v;
      var m = this.mainRowContainer, t = this.topRow, b = this.bottomRow, mid = this.midX;
      switch (this.position) {
        case 'Bottom': case 'Top': case 'BottomAndTop':
          m.midX = mid; if (t) t.midX = mid; if (b) b.midX = mid; break;
        case 'Sub': m.left = v; b.left = m.right; break;
        case 'Super': m.left = v; t.left = m.right; break;
        case 'SubAndSuper': m.left = v; b.left = m.right; t.left = m.right; break;
      }
    }
    calculateWidth() {
      var m = this.mainRowContainer, t = this.topRow, b = this.bottomRow;
      switch (this.position) {
        case 'Bottom': this.width = Math.max(m.width, b.width); break;
        case 'Top': this.width = Math.max(m.width, t.width); break;
        case 'BottomAndTop': this.width = Math.max(m.width, b.width, t.width); break;
        case 'Sub': this.width = m.width + b.width; break;
        case 'Super': this.width = m.width + t.width; break;
        case 'SubAndSuper': this.width = m.width + Math.max(b.width, t.width); break;
      }
    }
    calculateHeight() {
      var m = this.mainRowContainer, t = this.topRow, b = this.bottomRow;
      switch (this.position) {
        case 'Bottom': this.height = m.height + b.height + this.bottomGap; break;
        case 'Top': this.height = m.height + t.height; break;
        case 'BottomAndTop': this.height = m.height + b.height + t.height + this.bottomGap; break;
        case 'Sub': this.height = m.height + b.height - this.subOverlap; break;
        case 'Super': this.height = m.height + t.height - this.superOverlap; break;
        case 'SubAndSuper': this.height = m.height + b.height - this.subOverlap + t.height - this.superOverlap; break;
      }
    }
    get refY() {
      var m = this.mainRowContainer, t = this.topRow;
      switch (this.position) {
        case 'Bottom': case 'Sub': return m.refY;
        case 'Top': return this.height - m.height + m.refY;
        case 'BottomAndTop': return t.height + m.refY;
        case 'Super': return t.height - this.superOverlap + m.refY;
        default: return t.height - this.superOverlap + m.refY;
      }
    }
    get top() { return super.top; }
    set top(v) {
      super.top = v;
      var m = this.mainRowContainer, t = this.topRow, b = this.bottomRow;
      switch (this.position) {
        case 'Bottom': m.top = v; b.top = m.bottom + this.bottomGap; break;
        case 'Top': t.top = v; m.top = t.bottom; break;
        case 'BottomAndTop': t.top = v; m.top = t.bottom; b.top = m.bottom + this.bottomGap; break;
        case 'Sub': m.top = v; b.top = m.bottom - this.subOverlap; break;
        case 'Super': t.top = v; m.top = t.bottom - this.superOverlap; break;
        case 'SubAndSuper': t.top = v; m.top = t.bottom - this.superOverlap; b.bottom = this.bottom; break;
      }
    }
  }
  reg('Composite', Composite);

  // ================================================================ Decorated (accent over/under an expression)
  class Decorated extends Structure {
    constructor(owner, parent, decorationType, position) {
      super(owner, parent);
      this.decorationType = decorationType; this.decorationPosition = position;
      this.rowContainer = RC(owner, this);
      this.decoration = new KME.DecorationDrawing(owner, this, decorationType);
      this.activeChild = this.rowContainer;
      this.add(this.rowContainer, this.decoration);
      this._slots = [this.rowContainer];
    }
    params() { return [this.decorationType, this.decorationPosition]; }
    drawEquation(dc, fb) { this.rowContainer.drawEquation(dc, fb); this.decoration.drawEquation(dc, fb); }
    get top() { return super.top; }
    set top(v) { super.top = v; this.adjustVertical(); }
    get left() { return super.left; }
    set left(v) { super.left = v; this.rowContainer.left = v; this.decoration.left = v; }
    adjustVertical() {
      if (this.decorationPosition === 'Top') { this.rowContainer.bottom = this.bottom; this.decoration.top = this.top; }
      else { this.rowContainer.top = this.top; this.decoration.bottom = this.bottom; }
    }
    get refY() { return this.decorationPosition === 'Top' ? this.rowContainer.refY + this.decoration.height : this.rowContainer.refY; }
    calculateHeight() {
      this.height = this.rowContainer.height + this.decoration.height + (this.decorationPosition === 'Bottom' ? this.fontSize * 0.1 : 0);
      this.adjustVertical();
    }
    calculateWidth() { this.width = this.rowContainer.width; this.decoration.width = this.width; }
  }
  reg('Decorated', Decorated);

  // ================================================================ Arrow with text above/below
  class Arrow extends Structure {
    constructor(owner, parent, arrowType, position) {
      super(owner, parent);
      this.arrowType = arrowType; this.equationPosition = position;
      this.subLevel++;
      this.applySymbolGap = false;
      this.rowContainer1 = RC(owner, this);
      this.rowContainer1.fontFactor = this.subFontFactor;
      this.activeChild = this.rowContainer1;
      this.add(this.rowContainer1);
      var D = function (t) { return new KME.DecorationDrawing(owner, this, t); }.bind(this);
      switch (arrowType) {
        case 'LeftArrow': this.arrow1 = D('LeftArrow'); break;
        case 'RightArrow': this.arrow1 = D('RightArrow'); break;
        case 'DoubleArrow': this.arrow1 = D('DoubleArrow'); break;
        case 'RightLeftArrow': case 'RightSmallLeftArrow': case 'SmallRightLeftArrow':
          this.arrow1 = D('RightArrow'); this.arrow2 = D('LeftArrow'); break;
        default: this.arrow1 = D('RightHarpoonUpBarb'); this.arrow2 = D('LeftHarpoonDownBarb');
      }
      this.add(this.arrow1); if (this.arrow2) this.add(this.arrow2);
      if (position === 'BottomAndTop') {
        this.rowContainer2 = RC(owner, this); this.rowContainer2.fontFactor = this.subFontFactor; this.add(this.rowContainer2);
      }
      this._slots = [this.rowContainer1, this.rowContainer2].filter(Boolean);
    }
    params() { return [this.arrowType, this.equationPosition]; }
    get arrowGap() { return /Harpoon/.test(this.arrowType) ? this.fontSize * 0.2 : 0; }
    get top() { return super.top; }
    set top(v) { super.top = v; this.adjustVertical(); }
    get left() { return super.left; }
    set left(v) { super.left = v; var mx = this.midX; this.childEquations.forEach(function (eb) { eb.midX = mx; }); }
    adjustVertical() {
      var r1 = this.rowContainer1, a1 = this.arrow1, a2 = this.arrow2, ag = this.arrowGap;
      if (this.equationPosition === 'Top') {
        r1.top = this.top;
        if (a2) { a1.top = r1.bottom; a2.bottom = this.bottom; } else a1.bottom = this.bottom;
      } else if (this.equationPosition === 'Bottom') {
        a1.top = this.top; r1.bottom = this.bottom; if (a2) a2.top = a1.bottom + ag;
      } else {
        r1.top = this.top; a1.top = r1.bottom; if (a2) a2.top = a1.bottom + ag; this.rowContainer2.bottom = this.bottom;
      }
    }
    get refY() {
      var a1 = this.arrow1, a2 = this.arrow2, ag = this.arrowGap;
      if (this.equationPosition === 'Top') return a2 ? this.height - this.lineThickness * 4 : this.height - this.lineThickness;
      if (this.equationPosition === 'Bottom') return a2 ? a1.height + ag / 2 : a1.height / 2;
      return a2 ? this.rowContainer1.height + a1.height + ag / 2 : this.rowContainer1.height + a1.height / 2;
    }
    calculateHeight() {
      var h = 0; this.childEquations.forEach(function (c) { h += c.height; });
      this.height = h + this.arrowGap;
    }
    calculateWidth() {
      var fs = this.fontSize, w = Math.max(this.rowContainer1.width, this.rowContainer2 ? this.rowContainer2.width : 0) + (/Small/.test(this.arrowType) ? fs * 3 : fs * 2);
      this.width = w;
      switch (this.arrowType) {
        case 'LeftArrow': case 'RightArrow': case 'DoubleArrow': this.arrow1.width = w - fs * 0.3; break;
        case 'RightLeftArrow': case 'RightLeftHarpoon': this.arrow1.width = w - fs * 0.3; this.arrow2.width = w - fs * 0.3; break;
        case 'RightSmallLeftArrow': case 'RightSmallLeftHarpoon': this.arrow1.width = w - fs * 0.3; this.arrow2.width = w - fs * 1.5; break;
        default: this.arrow1.width = w - fs * 1.5; this.arrow2.width = w - fs * 0.3;
      }
    }
  }
  reg('Arrow', Arrow);

  // ================================================================ Horizontal brackets (overbrace / underbrace)
  class HorizontalBracket extends Structure {
    constructor(owner, parent, signType, isTop) {
      super(owner, parent);
      this.isTopBracket = !!isTop;
      this.topEquation = RC(owner, this); this.bottomEquation = RC(owner, this);
      this.bracketSign = new KME.HorizontalBracketSign(owner, this, signType);
      this.add(this.topEquation, this.bracketSign, this.bottomEquation);
      if (this.isTopBracket) { this.topEquation.fontFactor = this.subFontFactor; this.activeChild = this.bottomEquation; }
      else { this.bottomEquation.fontFactor = this.subFontFactor; this.activeChild = this.topEquation; }
      this._slots = [this.topEquation, this.bottomEquation];
    }
    params() { return [this.bracketSign.signType, this.isTopBracket]; }
    enterFrom(dir) {
      var s = this.isTopBracket ? this.bottomEquation : this.topEquation;
      this.activeChild = s; if (dir > 0) s.moveToStart(); else s.moveToEnd();
      return true;
    }
    horizontalNext() { return null; }
    get left() { return super.left; }
    set left(v) { super.left = v; var m = this.midX; this.bracketSign.midX = m; this.topEquation.midX = m; this.bottomEquation.midX = m; }
    get top() { return super.top; }
    set top(v) { super.top = v; this.adjust(); }
    adjust() { this.topEquation.top = this.top; this.bracketSign.top = this.topEquation.bottom; this.bottomEquation.top = this.bracketSign.bottom; }
    calculateWidth() { this.width = Math.max(this.topEquation.width, this.bottomEquation.width) + this.fontSize * 0.6; this.bracketSign.width = this.width - this.fontSize * 0.2; }
    calculateHeight() { this.height = this.topEquation.height + this.bottomEquation.height + this.bracketSign.height; this.adjust(); }
    get refY() {
      var t = this.bracketSign.signType;
      return (t === 'TopCurly' || t === 'TopSquare') ? this.height - this.bottomEquation.refY : this.topEquation.refY;
    }
  }
  reg('HorizontalBracket', HorizontalBracket);

  // ================================================================ Box
  class Box extends Structure {
    constructor(owner, parent, boxType) {
      super(owner, parent);
      this.boxType = boxType || 'All';
      this.insideEq = RC(owner, this);
      this.activeChild = this.insideEq;
      this.add(this.insideEq);
      this._slots = [this.insideEq];
    }
    params() { return [this.boxType]; }
    get pad() { return this.fontSize * 0.2; }
    get topPadding() { return 0; }
    get bottomPadding() { return ['All', 'LeftBottom', 'RightBottom'].indexOf(this.boxType) >= 0 ? this.pad : 0; }
    get leftPadding() { return ['All', 'LeftTop', 'LeftBottom'].indexOf(this.boxType) >= 0 ? this.pad : 0; }
    get rightPadding() { return ['All', 'RightTop', 'RightBottom'].indexOf(this.boxType) >= 0 ? this.pad : 0; }
    drawEquation(dc, fb) {
      super.drawEquation(dc, fb);
      var LT = { x: this.left + this.leftPadding / 2, y: this.top + this.topPadding / 2 };
      var RT = { x: this.right - this.rightPadding / 2, y: this.top + this.topPadding / 2 };
      var LB = { x: this.left + this.leftPadding / 2, y: this.bottom - this.bottomPadding / 2 };
      var RB = { x: this.right - this.rightPadding / 2, y: this.bottom - this.bottomPadding / 2 };
      var pts = { All: [LT, RT, RB, LB, LT, RT], LeftBottom: [LT, LB, RB], LeftTop: [RT, LT, LB], RightBottom: [RT, RB, LB], RightTop: [LT, RT, RB] }[this.boxType];
      this.drawPolyline(dc, pts, this.lineThickness, fb, 'miter');
    }
    get top() { return super.top; }
    set top(v) { super.top = v; this.insideEq.top = v + this.topPadding; }
    get left() { return super.left; }
    set left(v) { super.left = v; this.insideEq.left = v + this.leftPadding; }
    calculateWidth() { this.width = this.insideEq.width + this.leftPadding + this.rightPadding; }
    calculateHeight() { this.height = this.insideEq.height + this.topPadding + this.bottomPadding; }
    get refY() { return this.insideEq.refY + this.topPadding; }
  }
  reg('Box', Box);

  // ================================================================ Matrix
  class MatrixEquation extends Structure {
    constructor(owner, parent, rows, columns) {
      super(owner, parent);
      this.rows = Math.max(1, rows | 0); this.columns = Math.max(1, columns | 0);
      for (var i = 0; i < this.rows * this.columns; i++) this.childEquations.push(RC(owner, this));
      this.activeChild = this.childEquations[0];
      this._slots = this.childEquations;
    }
    params() { return [this.rows, this.columns]; }
    get cellSpace() { return this.fontSize * 0.7; }
    get margin() { return { left: this.fontSize * 0.15, right: this.fontSize * 0.15, top: 0, bottom: 0 }; }
    cell(r, c) { return this.childEquations[r * this.columns + c]; }
    rowCells(r) { return this.childEquations.slice(r * this.columns, (r + 1) * this.columns); }
    horizontalNext(i, dir) {
      var col = i % this.columns;
      if (dir > 0 && col < this.columns - 1) return this.childEquations[i + 1];
      if (dir < 0 && col > 0) return this.childEquations[i - 1];
      return null;
    }
    verticalTarget(i, key) {
      var j = key === K.Down ? i + this.columns : i - this.columns;
      return this.childEquations[j] || null;
    }
    get top() { return super.top; }
    set top(v) {
      super.top = v;
      var refs = [], offs = [0], r, c, self = this;
      for (r = 0; r < this.rows; r++) {
        var cells = this.rowCells(r);
        refs[r] = Math.max.apply(null, cells.map(function (x) { return x.refY; }));
        offs[r + 1] = Math.max.apply(null, cells.map(function (x) { return x.height; })) + offs[r];
      }
      for (r = 0; r < this.rows; r++) for (c = 0; c < this.columns; c++) self.cell(r, c).midY = v + refs[r] + offs[r] + this.cellSpace * r;
    }
    get left() { return super.left; }
    set left(v) {
      super.left = v;
      var refX = [], offs = [0], i, j;
      for (i = 0; i < this.columns; i++) {
        refX[i] = 0; offs[i + 1] = 0;
        for (j = 0; j < this.rows; j++) {
          refX[i] = Math.max(this.cell(j, i).refX, refX[i]);
          offs[i + 1] = Math.max(this.cell(j, i).width, offs[i + 1]);
        }
        offs[i + 1] += offs[i];
      }
      for (i = 0; i < this.columns; i++) for (j = 0; j < this.rows; j++) this.cell(j, i).midX = v + refX[i] + offs[i] + this.cellSpace * i;
    }
    calculateWidth() {
      var w = 0;
      for (var i = 0; i < this.columns; i++) {
        var cw = 0; for (var j = 0; j < this.rows; j++) cw = Math.max(cw, this.cell(j, i).width);
        w += cw;
      }
      this.width = w + this.cellSpace * (this.columns - 1);
    }
    rowHeight(r) { return Math.max.apply(null, this.rowCells(r).map(function (x) { return x.height; })); }
    calculateHeight() {
      var h = 0; for (var r = 0; r < this.rows; r++) h += this.rowHeight(r);
      this.height = h + this.cellSpace * (this.rows - 1);
    }
    get refY() {
      var n = this.rows, i, s = 0;
      if (n === 1) return Math.max.apply(null, this.childEquations.map(function (x) { return x.refY; }));
      if (n % 2 === 0) {
        for (i = 0; i < n / 2; i++) s += this.rowHeight(i);
        return s + this.cellSpace * n / 2 - this.cellSpace / 2 + this.fontSize * 0.1;
      }
      for (i = 0; i < (n >> 1); i++) s += this.rowHeight(i);
      s += Math.max.apply(null, this.rowCells(n >> 1).map(function (x) { return x.refY; }));
      return s + this.cellSpace * (n >> 1);
    }
  }
  reg('MatrixEquation', MatrixEquation);

  // ================================================================ factory (EquationRow.ExecuteCommand)
  var DIV = {
    DivRegular: function (o, p) { return new DivRegular(o, p, 1, false); },
    DivNoBar: function (o, p) { return new DivRegular(o, p, 0, false); },
    DivRegularSmall: function (o, p) { return new DivRegular(o, p, 1, true); },
    DivDoubleBar: function (o, p) { return new DivRegular(o, p, 2, false); },
    DivTripleBar: function (o, p) { return new DivRegular(o, p, 3, false); },
    DivHoriz: function (o, p) { return new DivHorizontal(o, p, false); },
    DivHorizSmall: function (o, p) { return new DivHorizontal(o, p, true); },
    DivSlanted: function (o, p) { return new DivSlanted(o, p, false); },
    DivSlantedSmall: function (o, p) { return new DivSlanted(o, p, true); },
    DivMath: function (o, p) { return new DivMath(o, p, 'Plain'); },
    DivMathWithTop: function (o, p) { return new DivMath(o, p, 'WithTop'); },
    DivMathInverted: function (o, p) { return new DivMath(o, p, 'Inverted'); },
    DivInvertedWithBottom: function (o, p) { return new DivMath(o, p, 'WithBottom'); },
    DivTriangleFixed: function (o, p) { return new DivTriangle(o, p, true); },
    DivTriangleExpanding: function (o, p) { return new DivTriangle(o, p, false); }
  };
  KME.createEquation = function (owner, parent, type, data) {
    switch (type) {
      case 'Composite': return new Composite(owner, parent, data, false);
      case 'CompositeBig': return new Composite(owner, parent, data, true);
      case 'Division': return DIV[data](owner, parent);
      case 'SquareRoot': return new SquareRoot(owner, parent);
      case 'nRoot': return new NRoot(owner, parent);
      case 'LeftBracket': return new LeftBracket(owner, parent, data);
      case 'RightBracket': return new RightBracket(owner, parent, data);
      case 'LeftRightBracket': return new LeftRightBracket(owner, parent, data[0], data[1]);
      case 'Sub': return new Sub(owner, parent, data);
      case 'Super': return new Super(owner, parent, data);
      case 'SubAndSuper': return new SubAndSuper(owner, parent, data);
      case 'TopBracket': return new HorizontalBracket(owner, parent, data, true);
      case 'BottomBracket': return new HorizontalBracket(owner, parent, data, false);
      case 'DoubleArrowBarBracket': return new DoubleArrowBarBracket(owner, parent);
      case 'SignComposite': return new SignComposite(owner, parent, data[0], data[1], owner && owner.useItalicIntegralOnNew);
      case 'Decorated': return new Decorated(owner, parent, data[0], data[1]);
      case 'Arrow': return new Arrow(owner, parent, data[0], data[1]);
      case 'Box': return new Box(owner, parent, data);
      case 'Matrix': return new MatrixEquation(owner, parent, data[0], data[1]);
      default: return null;
    }
  };
  KME.deserializeNode = function (owner, parent, o) {
    var Cls = KME.Nodes[o.t];
    if (!Cls) throw new Error('Unknown node type ' + o.t);
    if (o.t === 'TextEquation') { var t = new KME.TextEquation(owner, parent); t.fontSize = parent.fontSize; t.deserialize(o); return t; }
    var args = [owner, parent].concat(o.p || []);
    var n = new (Function.prototype.bind.apply(Cls, [null].concat(args)))();
    n.fontSize = parent.fontSize;
    n.deserializeSlots(o.s || []);
    return n;
  };
})(window.KME = window.KME || {});
