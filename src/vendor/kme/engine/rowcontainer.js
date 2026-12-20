/*
 * KBIS Math Editor — RowContainer: a vertical stack of EquationRows (a slot).
 * Port of Editor/Equations/RowContainer.cs (Jack251970/Math-Editor, MIT).
 */
(function (KME) {
  'use strict';
  var K = KME.Key;

  class RowContainer extends KME.EquationContainer {
    constructor(owner, parent, lineSpaceFactor) {
      super(owner, parent);
      this.lineSpaceFactor = lineSpaceFactor || 0;
      var row = new KME.EquationRow(owner, this);
      this.childEquations.push(row);
      this.activeChild = row;
      this.height = row.height;
      this.width = row.width;
    }
    get lineSpace() { return this.lineSpaceFactor * this.fontSize; }
    get rows() { return this.childEquations; }
    get firstRow() { return this.childEquations[0]; }
    get isEmpty() { return this.childEquations.length === 1 && this.childEquations[0].isEmpty; }
    get slots() { return []; }

    moveToStart() { this.activeChild = this.childEquations[0]; this.activeChild.moveToStart(); }
    moveToEnd() { this.activeChild = this.childEquations[this.childEquations.length - 1]; this.activeChild.moveToEnd(); }

    consumeKey(key, ev) {
      var kids = this.childEquations, idx = kids.indexOf(this.activeChild), result = false, p;
      if (ev && (ev.ctrlKey || ev.metaKey) && (key === K.Home || key === K.End)) {
        if (key === K.Home) this.moveToStart(); else this.moveToEnd();
        return true;
      }
      if (this.activeChild.consumeKey(key)) {
        result = true;
      } else if (key === K.Enter) {
        var newRow = this.activeChild.split(this);
        if (newRow) {
          kids.splice(idx + 1, 0, newRow);
          this.activeChild = newRow;
          newRow.moveToStart();
        }
        result = true;
      } else if (key === K.Delete) {
        if (idx < kids.length - 1) {
          var row = this.activeChild;
          var pos = { child: row.activeChildIndex, caret: row.activeChild.caretIndex };
          row.merge(kids[idx + 1]);
          kids.splice(idx + 1, 1);
          row.activeChildIndex = pos.child; row.activeChild.setCaretIndex(pos.caret);
          result = true;
        }
      } else if (key === K.Up && idx > 0) {
        p = this.activeChild.getVerticalCaretLocation();
        this.activeChild = kids[idx - 1];
        this.activeChild.setCursorOnKeyUpDown(key, { x: p.x, y: this.activeChild.bottom - 1 });
        result = true;
      } else if (key === K.Down && idx < kids.length - 1) {
        p = this.activeChild.getVerticalCaretLocation();
        this.activeChild = kids[idx + 1];
        this.activeChild.setCursorOnKeyUpDown(key, { x: p.x, y: this.activeChild.top + 1 });
        result = true;
      } else if (key === K.Left && idx > 0) {
        this.activeChild = kids[idx - 1]; this.activeChild.moveToEnd(); result = true;
      } else if (key === K.Right && idx < kids.length - 1) {
        this.activeChild = kids[idx + 1]; this.activeChild.moveToStart(); result = true;
      } else if (key === K.Back && idx > 0) {
        var prev = kids[idx - 1], cur = this.activeChild;
        prev.moveToEnd();
        var pc = prev.activeChildIndex, pci = prev.activeChild.caretIndex;
        prev.merge(cur);
        kids.splice(idx, 1);
        this.activeChild = prev;
        prev.activeChildIndex = pc; prev.activeChild.setCaretIndex(pci);
        result = true;
      }
      this.calculateSize();
      return result;
    }

    consumeMouseClick(p) {
      var kids = this.childEquations;
      for (var i = 0; i < kids.length; i++) {
        var r = kids[i];
        if (p.y >= r.top - this.lineSpace / 2 && p.y <= r.bottom + this.lineSpace / 2) {
          this.activeChild = r; return r.consumeMouseClick(p);
        }
      }
      var target = p.y < this.top ? kids[0] : kids[kids.length - 1];
      if (p.y >= this.top && p.y <= this.bottom) {
        var best = null, bd = Infinity;
        kids.forEach(function (r) { var d = Math.abs(r.midY - p.y); if (d < bd) { bd = d; best = r; } });
        target = best;
      }
      this.activeChild = target;
      return target.consumeMouseClick(p);
    }
    setCursorOnKeyUpDown(key, p) {
      var kids = this.childEquations;
      var r = key === K.Up ? kids[kids.length - 1] : kids[0];
      for (var i = 0; i < kids.length; i++) if (p.y >= kids[i].top && p.y <= kids[i].bottom) { r = kids[i]; break; }
      this.activeChild = r;
      r.setCursorOnKeyUpDown(key, p);
    }

    get left() { return super.left; }
    set left(v) {
      super.left = v;
      var kids = this.childEquations, self = this;
      kids.forEach(function (eb) {
        if (self.hAlignment === 'Right') eb.right = self.right;
        else if (self.hAlignment === 'Center') eb.midX = self.midX;
        else eb.left = v;
      });
    }
    get top() { return super.top; }
    set top(v) {
      super.top = v;
      var y = v, ls = this.lineSpace;
      this.childEquations.forEach(function (eb) { eb.top = y; y += eb.height + ls; });
    }
    calculateWidth() {
      var l = 0, r = 0, self = this;
      this.childEquations.forEach(function (eb) {
        if (eb.refX > l) l = eb.refX;
        if (eb.width - eb.refX > r) r = eb.width - eb.refX;
      });
      this.width = l + r;
      this.left = this.left;
    }
    calculateHeight() {
      var h = 0, ls = this.lineSpace;
      this.childEquations.forEach(function (eb) { h += eb.height + ls; });
      this.height = h; // same as the original: every row contributes height + LineSpace
      this.top = this.top;
    }
    /** distance from the container top to the top of row i (position independent) */
    rowOffset(i) { var o = 0, ls = this.lineSpace; for (var k = 0; k < i; k++) o += this.childEquations[k].height + ls; return o; }
    get refY() {
      var kids = this.childEquations, n = kids.length;
      if (n === 1) return kids[0].refY;
      if (n % 2 === 0) return this.rowOffset((n + 1) >> 1) - this.lineSpace / 2;
      return this.rowOffset(n >> 1) + kids[n >> 1].refY;
    }

    serialize() { return { t: 'RowContainer', r: this.childEquations.map(function (r) { return r.serialize(); }) }; }
    deserialize(o) {
      var self = this;
      var rows = (o && o.r) || [];
      this.childEquations = rows.map(function (ro) {
        var row = new KME.EquationRow(self.owner, self);
        row.fontSize = self.fontSize;
        row.deserialize(ro);
        return row;
      });
      if (!this.childEquations.length) this.childEquations.push(new KME.EquationRow(this.owner, this));
      this.activeChild = this.childEquations[0];
      this.calculateSize();
    }
  }

  KME.register('RowContainer', RowContainer);
  KME.RowContainer = RowContainer;
})(window.KME = window.KME || {});
