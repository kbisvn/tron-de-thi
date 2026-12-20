/*
 * KBIS Math Editor — equation engine base classes.
 * Port of Editor/Equations/EquationBox.cs, EquationBase.cs, EquationContainer.cs
 * (Jack251970/Math-Editor, MIT). Geometry semantics (Left/Top setters that lay out
 * children, RefY = distance from top to the math axis) are kept 1:1.
 */
(function (KME) {
  'use strict';

  KME.Theme = {
    text: '#000000',
    line: '#000000',
    selection: 'rgba(30,120,215,0.30)',
    rowBox: '#9aa7b8',
    deleteable: 'rgba(255,190,0,0.35)',
    caret: '#1a5fb4'
  };

  KME.Const = {
    LineFactor: 0.06,
    SubFontFactor: 0.6,
    SubSubFontFactor: 0.7
  };

  KME.Key = {
    Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown',
    Home: 'Home', End: 'End', Back: 'Backspace', Delete: 'Delete', Enter: 'Enter', Tab: 'Tab'
  };

  // Registry of node classes for (de)serialization
  KME.Nodes = {};
  KME.register = function (name, cls) { KME.Nodes[name] = cls; cls.typeName = name; };

  /** EquationBox — the coordinates of the box that encapsulates an equation */
  class EquationBox {
    constructor() {
      this._w = 0; this._h = 0; this._x = 0; this._y = 0;
    }
    get margin() { return { left: 0, right: 0, top: 0, bottom: 0 }; }
    get width() { return this._w; }
    set width(v) { this._w = v > 0 ? v : 0; }
    get height() { return this._h; }
    set height(v) { this._h = v > 0 ? v : 0; }
    get left() { return this._x; }
    set left(v) { this._x = v; }
    get top() { return this._y; }
    set top(v) { this._y = v; }
    get refX() { return this.width / 2; }
    get refY() { return this.height / 2; }
    get refYReverse() { return this.height - this.refY; }
    get midX() { return this.left + this.refX; }
    set midX(v) { this.left = v - this.refX; }
    get midY() { return this.top + this.refY; }
    set midY(v) { this.top = v - this.refY; }
    get right() { return this.left + this.width; }
    set right(v) { this.left = v - this.width; }
    get bottom() { return this.top + this.height; }
    set bottom(v) { this.top = v - this.height; }
    get bounds() { return { x: this.left, y: this.top, w: this.width, h: this.height }; }
    contains(p) {
      return p.x >= this.left && p.x <= this.right && p.y >= this.top && p.y <= this.bottom;
    }
  }

  /** EquationBase */
  class EquationBase extends EquationBox {
    constructor(owner, parent) {
      super();
      this.owner = owner;
      this.parentEquation = parent || null;
      this.hAlignment = 'Left';
      this.vAlignment = 'Center';
      this.isStatic = false;
      this.subLevel = 0;
      this.subFontFactor = KME.Const.SubFontFactor;
      this.subSubFontFactor = KME.Const.SubSubFontFactor;
      this._fontSize = 20;
      this._fontFactor = 1;
      this._applySymbolGap = false;
      if (parent) {
        this.subLevel = parent.subLevel;
        this._fontSize = parent._fontSize;
        this._applySymbolGap = parent.applySymbolGap;
      }
    }
    get applySymbolGap() { return this._applySymbolGap; }
    set applySymbolGap(v) { this._applySymbolGap = v; }
    get lineThickness() { return this.fontSize * KME.Const.LineFactor; }
    get thinLineThickness() { return this.fontSize * KME.Const.LineFactor * 0.7; }

    get fontFactor() { return this._fontFactor; }
    set fontFactor(v) { this._fontFactor = v; this.fontSize = this._fontSize; }
    get fontSize() { return this._fontSize; }
    set fontSize(v) { this._fontSize = Math.min(1000, Math.max(v * this._fontFactor, 4)); }

    calculateWidth() { }
    calculateHeight() { }
    calculateSize() { this.calculateWidth(); this.calculateHeight(); }

    consumeMouseClick(p) { return false; }
    consumeText(text) { }
    consumeKey(key) { return false; }
    getVerticalCaretLocation() { return { x: this.left, y: this.top }; }
    getVerticalCaretLength() { return 0; }
    setCursorOnKeyUpDown(key, p) { }
    toLatex(opt) { return null; }
    toMathML(opt) { return ''; }
    serialize() { return null; }

    drawEquation(dc, forceBlack) {
      if (this.owner && this.owner.showNesting) {
        dc.fillStyle = 'rgba(80,80,80,0.08)';
        dc.fillRect(this.left, this.top, this.width, this.height);
      }
    }

    // drawing helpers (PenManager / DrawingContextHelper equivalents)
    strokeColor(forceBlack) { return forceBlack ? '#000' : KME.Theme.line; }
    drawLine(dc, x1, y1, x2, y2, thickness, forceBlack, cap) {
      dc.beginPath();
      dc.lineWidth = thickness;
      dc.lineCap = cap || 'butt';
      dc.strokeStyle = this.strokeColor(forceBlack);
      dc.moveTo(x1, y1); dc.lineTo(x2, y2);
      dc.stroke();
    }
    drawPolyline(dc, pts, thickness, forceBlack, join) {
      dc.beginPath();
      dc.lineWidth = thickness;
      dc.lineJoin = join || 'miter';
      dc.lineCap = 'butt';
      dc.strokeStyle = this.strokeColor(forceBlack);
      dc.moveTo(pts[0].x, pts[0].y);
      for (var i = 1; i < pts.length; i++) dc.lineTo(pts[i].x, pts[i].y);
      dc.stroke();
    }
    fillPolygon(dc, pts, forceBlack) {
      dc.beginPath();
      dc.fillStyle = this.strokeColor(forceBlack);
      dc.moveTo(pts[0].x, pts[0].y);
      for (var i = 1; i < pts.length; i++) dc.lineTo(pts[i].x, pts[i].y);
      dc.closePath();
      dc.fill();
    }
    /** Every text format used in this subtree (for MathML/OMML run styling) */
    forEachText(fn) { }
  }

  /** EquationContainer */
  class EquationContainer extends EquationBase {
    constructor(owner, parent) {
      super(owner, parent);
      this.childEquations = [];
      this._active = null;
    }
    getIndex(child) { return this.childEquations.indexOf(child); }
    get activeChild() { return this._active; }
    set activeChild(v) {
      if (v == null || !v.isStatic) this._active = v;
    }
    /** Editable slots in reading order (RowContainers). Overridden by structures. */
    get slots() {
      return this.childEquations.filter(function (c) { return c instanceof KME.RowContainer; });
    }

    executeCommand(type, data) {
      if (this.activeChild instanceof EquationContainer) this.activeChild.executeCommand(type, data);
      this.calculateSize();
    }
    drawEquation(dc, fb) {
      super.drawEquation(dc, fb);
      for (var i = 0; i < this.childEquations.length; i++) this.childEquations[i].drawEquation(dc, fb);
    }
    consumeText(text) { this.activeChild.consumeText(text); this.calculateSize(); }
    consumeKey(key) {
      var r = this.activeChild.consumeKey(key);
      this.calculateSize();
      return r;
    }
    getVerticalCaretLocation() { return this.activeChild.getVerticalCaretLocation(); }
    getVerticalCaretLength() { return this.activeChild.getVerticalCaretLength(); }
    getInnerMostEquationContainer() {
      return (this.activeChild instanceof EquationContainer) ? this.activeChild.getInnerMostEquationContainer() : this;
    }
    consumeMouseClick(p) {
      for (var i = 0; i < this.childEquations.length; i++) {
        var eb = this.childEquations[i];
        if (!eb.isStatic && eb.contains(p)) {
          this.activeChild = eb;
          return eb.consumeMouseClick(p);
        }
      }
      return false;
    }
    /** Default slot hit-testing: nearest editable slot that contains the point */
    setCursorOnKeyUpDown(key, p) {
      var kids = this.childEquations;
      if (key === KME.Key.Up) {
        for (var i = kids.length - 1; i >= 0; i--) {
          if (kids[i] instanceof KME.RowContainer || kids[i] instanceof KME.EquationRow) {
            kids[i].setCursorOnKeyUpDown(key, p); this.activeChild = kids[i]; break;
          }
        }
      } else {
        for (var j = 0; j < kids.length; j++) {
          if (kids[j] instanceof KME.RowContainer || kids[j] instanceof KME.EquationRow) {
            kids[j].setCursorOnKeyUpDown(key, p); this.activeChild = kids[j]; break;
          }
        }
      }
    }
    get fontSize() { return super.fontSize; }
    set fontSize(v) {
      super.fontSize = v;
      for (var i = 0; i < this.childEquations.length; i++) this.childEquations[i].fontSize = this.fontSize;
      this.calculateSize();
    }
    get applySymbolGap() { return super.applySymbolGap; }
    set applySymbolGap(v) {
      super.applySymbolGap = v;
      if (this.childEquations) for (var i = 0; i < this.childEquations.length; i++) this.childEquations[i].applySymbolGap = v;
    }
    forEachText(fn) { for (var i = 0; i < this.childEquations.length; i++) this.childEquations[i].forEachText(fn); }
    /** Post-order size recalculation of the whole subtree */
    recalcAll() {
      for (var i = 0; i < this.childEquations.length; i++) {
        var c = this.childEquations[i];
        if (c instanceof EquationContainer) c.recalcAll();
        else if (c.recalcSelf) c.recalcSelf();
      }
      this.calculateSize();
    }

    // ---- generic navigation helpers used by structures ----
    /** Move caret to the first (dir>0) or last (dir<0) slot, at its start/end */
    enterFrom(dir) {
      var s = this.slots;
      if (!s.length) return false;
      var slot = dir > 0 ? s[0] : s[s.length - 1];
      this.activeChild = slot;
      if (dir > 0) slot.moveToStart(); else slot.moveToEnd();
      return true;
    }
    /** Generic serialization: {t, p:[ctor params], s:[slots]} */
    serialize() {
      return { t: this.constructor.typeName, p: this.params ? this.params() : [], s: this.slots.map(function (s) { return s.serialize(); }) };
    }
    deserializeSlots(arr) {
      var s = this.slots;
      for (var i = 0; i < s.length && i < arr.length; i++) s[i].deserialize(arr[i]);
      this.calculateSize();
    }
  }

  KME.EquationBox = EquationBox;
  KME.EquationBase = EquationBase;
  KME.EquationContainer = EquationContainer;
})(window.KME = window.KME || {});
