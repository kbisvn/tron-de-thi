/*
 * KBIS Math Editor — EquationRow: one line of an equation, alternating
 * TextEquation / structure / TextEquation ... (first and last are always text).
 * Port of Editor/Equations/EquationRow.cs (Jack251970/Math-Editor, MIT).
 */
(function (KME) {
  'use strict';
  var K = KME.Key;

  class EquationRow extends KME.EquationContainer {
    constructor(owner, parent) {
      super(owner, parent);
      this.deleteable = null;
      var t = new KME.TextEquation(owner, this);
      this.childEquations.push(t);
      this.activeChild = t;
      this.calculateSize();
    }
    get isEmpty() {
      return this.childEquations.length === 1 && this.childEquations[0].textLength === 0;
    }
    get activeChildIndex() { return this.childEquations.indexOf(this.activeChild); }
    set activeChildIndex(i) { this.activeChild = this.childEquations[i]; }
    get firstText() { return this.childEquations[0]; }
    get lastText() { return this.childEquations[this.childEquations.length - 1]; }

    addChild(newChild) {
      var index = this.childEquations.length > 0 ? this.childEquations.indexOf(this.activeChild) + 1 : 0;
      this.childEquations.splice(index, 0, newChild);
      newChild.parentEquation = this;
      this.activeChild = newChild;
    }

    /** Insert a structure at the caret (EquationRow.ExecuteCommand) */
    executeCommand(type, data) {
      this.deleteable = null;
      if (this.activeChild instanceof KME.TextEquation) {
        if (type === 'DecoratedCharacter') {
          this.activeChild.addDecoration(data[0], data[1], data[2]);
          this.calculateSize();
          return;
        }
        var eq = KME.createEquation(this.owner, this, type, data);
        if (eq) this.insertStructure(eq);
      } else if (this.activeChild) {
        this.activeChild.executeCommand(type, data);
        this.calculateSize();
      }
    }
    /** Split current text at caret and insert a ready structure; caret goes into its first slot */
    insertStructure(eq, keepCaretAfter) {
      var newText = this.activeChild.split(this);
      this.addChild(eq);
      this.addChild(newText);
      eq.fontSize = this.fontSize;
      eq.calculateSize();
      if (keepCaretAfter) {
        this.activeChild = newText; newText.moveToStart();
      } else {
        this.activeChild = eq;
        if (!eq.enterFrom(1)) { this.activeChild = newText; newText.moveToStart(); }
      }
      this.calculateSize();
      return eq;
    }

    consumeKey(key) {
      var result = false, kids = this.childEquations, idx;
      if (key === K.Home) this.activeChild = kids[0];
      else if (key === K.End) this.activeChild = kids[kids.length - 1];
      if (this.activeChild.consumeKey(key)) {
        this.deleteable = null;
        result = true;
      } else if (key === K.Delete) {
        if (this.activeChild instanceof KME.TextEquation && this.activeChild !== kids[kids.length - 1]) {
          idx = kids.indexOf(this.activeChild);
          if (kids[idx + 1] === this.deleteable) {
            this.removeStructureAt(idx + 1);
          } else {
            this.deleteable = kids[idx + 1];
          }
          result = true;
        }
      } else if (key === K.Back) {
        if (this.activeChild instanceof KME.TextEquation) {
          if (this.activeChild !== kids[0]) {
            idx = kids.indexOf(this.activeChild);
            if (kids[idx - 1] === this.deleteable) {
              this.removeStructureAt(idx - 1);
            } else {
              this.deleteable = kids[idx - 1];
            }
            result = true;
          }
        } else {
          // caret is at the start of a structure's first slot
          if (this.deleteable === this.activeChild) {
            this.removeStructureAt(kids.indexOf(this.activeChild));
          } else {
            this.deleteable = this.activeChild;
          }
          result = true;
        }
      }
      if (!result) {
        this.deleteable = null;
        idx = kids.indexOf(this.activeChild);
        if (key === K.Right) {
          if (idx < kids.length - 1) {
            this.activeChild = kids[idx + 1];
            if (this.activeChild instanceof KME.TextEquation) this.activeChild.moveToStart();
            else if (!this.activeChild.enterFrom(1)) { this.activeChild = kids[idx + 2]; this.activeChild.moveToStart(); }
            result = true;
          }
        } else if (key === K.Left) {
          if (idx > 0) {
            this.activeChild = kids[idx - 1];
            if (this.activeChild instanceof KME.TextEquation) this.activeChild.moveToEnd();
            else if (!this.activeChild.enterFrom(-1)) { this.activeChild = kids[idx - 2]; this.activeChild.moveToEnd(); }
            result = true;
          }
        }
      }
      this.calculateSize();
      return result;
    }
    /** Remove structure at index i, merging the texts around it; caret at the junction */
    removeStructureAt(i) {
      var kids = this.childEquations;
      var before = kids[i - 1], after = kids[i + 1];
      kids.splice(i, 2);
      var pos = before.textLength;
      before.merge(after);
      before.setCaretIndex(pos);
      this.activeChild = before;
      this.deleteable = null;
      this.calculateSize();
    }
    /** Replace items [a..b] (indices of children, a,b are TextEquations) - used by selection deletion */
    mergeTexts(aIndex, bIndex) {
      var kids = this.childEquations;
      var a = kids[aIndex], b = kids[bIndex];
      if (aIndex === bIndex) return a;
      var pos = a.textLength;
      kids.splice(aIndex + 1, bIndex - aIndex);
      a.merge(b);
      a.setCaretIndex(pos);
      this.activeChild = a;
      this.calculateSize();
      return a;
    }

    merge(second) {
      var last = this.childEquations[this.childEquations.length - 1];
      var pos = last.textLength;
      last.merge(second.childEquations[0]);
      for (var i = 1; i < second.childEquations.length; i++) {
        var c = second.childEquations[i];
        c.parentEquation = this;
        this.childEquations.push(c);
      }
      this.activeChild = last;
      last.setCaretIndex(pos);
      this.calculateSize();
    }
    /** Split the row at caret: returns a new EquationRow with everything after the caret */
    split(newParent) {
      this.deleteable = null;
      var newRow = null;
      if (this.activeChild instanceof KME.TextEquation) {
        newRow = new EquationRow(this.owner, newParent);
        newRow.fontSize = this.fontSize;
        var index = this.childEquations.indexOf(this.activeChild) + 1;
        var newText = this.activeChild.split(newRow);
        newRow.childEquations = [newText];
        newText.parentEquation = newRow;
        var moved = this.childEquations.splice(index);
        moved.forEach(function (c) { c.parentEquation = newRow; newRow.childEquations.push(c); });
        newRow.activeChild = newText;
        newText.moveToStart();
        newRow.calculateSize();
      } else {
        this.activeChild.split && this.activeChild.split(this);
      }
      this.calculateSize();
      return newRow;
    }

    moveToStart() { this.activeChild = this.childEquations[0]; this.activeChild.moveToStart(); }
    moveToEnd() { var l = this.childEquations[this.childEquations.length - 1]; this.activeChild = l; l.moveToEnd(); }

    consumeMouseClick(p) {
      this.deleteable = null;
      var kids = this.childEquations, hit = null;
      for (var i = 0; i < kids.length; i++) {
        if (kids[i].right >= p.x && kids[i].left <= p.x) { hit = kids[i]; break; }
      }
      if (!hit) hit = (p.x <= this.midX) ? kids[0] : kids[kids.length - 1];
      this._active = hit;
      if (!hit.consumeMouseClick(p)) {
        var moveToStart = true;
        if (kids.length === 1) { if (hit.midX < p.x) moveToStart = false; }
        else if (p.x < hit.midX) {
          if (hit !== kids[0]) { this._active = kids[kids.indexOf(hit) - 1]; moveToStart = false; }
        } else if (hit !== kids[kids.length - 1]) {
          this._active = kids[kids.indexOf(hit) + 1];
        } else moveToStart = false;
        if (this._active instanceof KME.TextEquation) {
          if (moveToStart) this._active.moveToStart(); else this._active.moveToEnd();
        }
      }
      return true;
    }
    setCursorOnKeyUpDown(key, p) {
      var kids = this.childEquations;
      for (var i = 0; i < kids.length; i++) {
        if (kids[i].right >= p.x) {
          kids[i].setCursorOnKeyUpDown(key, p);
          this.activeChild = kids[i];
          if (kids[i].isStatic || !(kids[i] instanceof KME.TextEquation) && !kids[i].activeChild) { this.activeChild = kids[i - 1] || kids[0]; }
          return;
        }
      }
      var last = kids[kids.length - 1];
      this.activeChild = last; last.moveToEnd();
    }

    previousNonEmptyChild(eq) {
      var index = this.childEquations.indexOf(eq) - 1;
      if (index >= 0) {
        if (index >= 1 && this.childEquations[index].textLength === 0) index--;
        return this.childEquations[index];
      }
      return null;
    }
    nextNonEmptyChild(eq) {
      var index = this.childEquations.indexOf(eq) + 1;
      if (index < this.childEquations.length) {
        if (index < this.childEquations.length - 1 && this.childEquations[index].textLength === 0) index++;
        return this.childEquations[index];
      }
      return null;
    }

    calculateWidth() {
      var w = 0, kids = this.childEquations;
      for (var i = 0; i < kids.length; i++) { var m = kids[i].margin; w += kids[i].width + m.left + m.right; }
      if (kids.length > 1) {
        w -= kids[kids.length - 1].width === 0 ? kids[kids.length - 2].margin.right : 0;
        w -= kids[0].width === 0 ? kids[1].margin.left : 0;
      }
      this.width = w;
    }
    calculateHeight() {
      var up = 0, down = 0, kids = this.childEquations;
      for (var i = 0; i < kids.length; i++) {
        var eb = kids[i];
        if (eb instanceof KME.SubSuperBase) {
          eb.setBuddy(eb.position === 'Right' ? this.previousNonEmptyChild(eb) : this.nextNonEmptyChild(eb));
        }
        if (eb.refY > up) up = eb.refY;
        if (eb.height - eb.refY > down) down = eb.height - eb.refY;
      }
      this.height = up + down;
    }
    get width() { return super.width; }
    set width(v) { super.width = v > 0 ? v : this.fontSize / 2; }
    get left() { return super.left; }
    set left(v) {
      super.left = v;
      var l = 0, kids = this.childEquations;
      for (var i = 0; i < kids.length; i++) {
        var m = kids[i].margin;
        kids[i].left = l + v + (l === 0 && i === 1 ? 0 : m.left);
        l += kids[i].width + m.right + (l === 0 && i === 1 ? 0 : m.left);
      }
    }
    // position independent form of the original (first.MidY - Top == max upper half)
    get refY() { var up = 0; this.childEquations.forEach(function (c) { if (c.refY > up) up = c.refY; }); return up; }
    get top() { return super.top; }
    set top(v) {
      super.top = v;
      var up = 0, kids = this.childEquations, i;
      for (i = 0; i < kids.length; i++) up = Math.max(up, kids[i].refY);
      for (i = 0; i < kids.length; i++) kids[i].top = (v + up) - kids[i].refY;
    }
    getVerticalCaretLength() {
      return (this.activeChild instanceof KME.TextEquation) ? this.height : this.activeChild.getVerticalCaretLength();
    }
    getVerticalCaretLocation() {
      if (this.activeChild instanceof KME.TextEquation) return { x: this.activeChild.getVerticalCaretLocation().x, y: this.top };
      return this.activeChild.getVerticalCaretLocation();
    }

    drawEquation(dc, fb) {
      super.drawEquation(dc, fb);
      if (fb) return;
      if (this.deleteable) {
        dc.fillStyle = KME.Theme.deleteable;
        dc.fillRect(this.deleteable.left, this.deleteable.top, this.deleteable.width, this.deleteable.height);
      }
      if (this.childEquations.length === 1 && this.childEquations[0].textLength === 0 && !(this.owner && this.owner.printing)) {
        dc.save();
        dc.setLineDash([2, 2]);
        dc.lineWidth = 1;
        dc.strokeStyle = KME.Theme.rowBox;
        dc.strokeRect(this.left + 0.5, this.top + 0.5, Math.max(1, this.width - 1), Math.max(1, this.height + this.thinLineThickness - 1));
        dc.restore();
      }
    }

    serialize() { return { t: 'EquationRow', c: this.childEquations.map(function (c) { return c.serialize(); }) }; }
    deserialize(o) {
      var self = this;
      this.childEquations = (o.c || []).map(function (co) { return KME.deserializeNode(self.owner, self, co); });
      if (!this.childEquations.length || !(this.childEquations[0] instanceof KME.TextEquation)) {
        this.childEquations.unshift(new KME.TextEquation(this.owner, this));
      }
      // enforce alternation text/structure/text
      var fixed = [];
      for (var i = 0; i < this.childEquations.length; i++) {
        var c = this.childEquations[i];
        var prevIsText = fixed.length && fixed[fixed.length - 1] instanceof KME.TextEquation;
        if (c instanceof KME.TextEquation) {
          if (prevIsText) fixed[fixed.length - 1].merge(c); else fixed.push(c);
        } else {
          if (!prevIsText) fixed.push(new KME.TextEquation(this.owner, this));
          fixed.push(c);
        }
      }
      if (!(fixed[fixed.length - 1] instanceof KME.TextEquation)) fixed.push(new KME.TextEquation(this.owner, this));
      this.childEquations = fixed;
      this.childEquations.forEach(function (c) { c.parentEquation = self; c.fontSize = self.fontSize; });
      this.activeChild = this.childEquations[0];
      this.childEquations[0].caretIndex = 0;
      this.calculateSize();
    }
  }

  KME.register('EquationRow', EquationRow);
  KME.EquationRow = EquationRow;
})(window.KME = window.KME || {});
