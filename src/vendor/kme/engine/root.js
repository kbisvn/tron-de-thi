/*
 * KBIS Math Editor — EquationRoot: owner of the document tree, caret, selection,
 * undo/redo and clipboard. Port of Editor/Equations/EquationRoot.cs + Controls/Caret.cs
 * + Equations/Common/UndoRedo (Jack251970/Math-Editor, MIT).
 * Undo is snapshot based (serialize tree + caret path) instead of per-action classes.
 */
(function (KME) {
  'use strict';
  var K = KME.Key;

  class EquationRoot {
    constructor(opts) {
      opts = opts || {};
      // ---- owner state (IMainWindow in the original) ----
      this.inputBold = false; this.inputItalic = false; this.inputUnderline = false;
      this.textEditorMode = 'Math'; this.textFontType = 'STIXGeneral'; this.inputColor = null;
      this.useItalicIntegralOnNew = false; this.italicGreek = false;
      this.showNesting = false; this.printing = false;
      this.onChange = opts.onChange || function () { };
      this.onFormatChange = opts.onFormatChange || function () { };
      this.padding = opts.padding == null ? 15 : opts.padding;
      this.baseFontSize = opts.fontSize || 28;
      this.anchor = null; // selection anchor path
      this.undoStack = []; this.redoStack = [];
      this.lastActionKind = null; this.lastActionTime = 0;
      this.reset();
    }
    reset() {
      this.container = new KME.RowContainer(this, null, 0.3);
      this.container.applySymbolGap = true;
      this.container.fontSize = this.baseFontSize;
      this.anchor = null;
      this.layout();
    }
    syncInputFormat(f, mode) {
      if (!f) return;
      this.inputBold = f.bold; this.inputItalic = this.textEditorMode === 'Text' ? f.italic : this.inputItalic;
      this.inputUnderline = f.underline;
      if (mode) this.textEditorMode = mode;
      this.textFontType = f.font;
      this.onFormatChange();
    }
    get fontSize() { return this.container.fontSize; }
    set fontSize(v) {
      var path = this.getCaretPath();
      this.baseFontSize = v;
      this.container.fontSize = v;
      this.setCaretPath(path);
      this.layout();
    }
    layout() {
      this.container.recalcAll();
      this.container.recalcAll(); // second pass: sub/super buddies need sizes of neighbours
      this.container.left = this.padding;
      this.container.top = this.padding;
    }
    get width() { return this.container.width + this.padding * 2; }
    get height() { return this.container.height + this.padding * 2; }
    get isEmpty() { return this.container.isEmpty; }

    // ------------------------------------------------------------ caret paths
    getCaretPath() {
      var path = [], n = this.container;
      while (n) {
        if (n instanceof KME.TextEquation) { path.push(n.caretIndex); break; }
        var idx = n.childEquations.indexOf(n.activeChild);
        path.push(idx);
        n = n.activeChild;
      }
      return path;
    }
    setCaretPath(path) {
      var n = this.container;
      for (var i = 0; i < path.length && n; i++) {
        if (n instanceof KME.TextEquation) { n.setCaretIndex(path[i]); return; }
        var c = n.childEquations[Math.min(path[i], n.childEquations.length - 1)];
        if (!c || c.isStatic) { break; }
        n.activeChild = c;
        n = c;
      }
      // normalise: descend to a text equation
      while (n && !(n instanceof KME.TextEquation)) {
        if (n instanceof KME.EquationRow) { n.activeChild = n.childEquations[0]; n = n.activeChild; n.moveToStart(); break; }
        if (n instanceof KME.RowContainer) { n.activeChild = n.childEquations[0]; n = n.activeChild; continue; }
        if (n.slots && n.slots.length) { n.activeChild = n.slots[0]; n = n.activeChild; continue; }
        break;
      }
    }
    /** chain of nodes from the root container to the active TextEquation */
    activeChain() {
      var out = [], n = this.container;
      while (n) { out.push(n); if (n instanceof KME.TextEquation) break; n = n.activeChild; }
      return out;
    }
    get activeText() { var c = this.activeChain(); return c[c.length - 1]; }
    get activeRow() { var c = this.activeChain(); return c[c.length - 2]; }

    // ------------------------------------------------------------ undo / redo
    snapshot() { return { json: JSON.stringify(this.container.serialize()), caret: this.getCaretPath() }; }
    restore(s) {
      var fs = this.container.fontSize;
      this.container = new KME.RowContainer(this, null, 0.3);
      this.container.applySymbolGap = true;
      this.container.fontSize = fs;
      this.container.deserialize(JSON.parse(s.json));
      this.anchor = null;
      this.layout();
      this.setCaretPath(s.caret);
      this.layout();
    }
    pushUndo(kind) {
      var now = Date.now();
      if (kind && kind === 'type' && this.lastActionKind === 'type' && now - this.lastActionTime < 1500) {
        this.lastActionTime = now; return;
      }
      this.undoStack.push(this.snapshot());
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.redoStack = [];
      this.lastActionKind = kind || null; this.lastActionTime = now;
    }
    undo() {
      if (!this.undoStack.length) return false;
      this.redoStack.push(this.snapshot());
      this.restore(this.undoStack.pop());
      this.lastActionKind = null; this.changed();
      return true;
    }
    redo() {
      if (!this.redoStack.length) return false;
      this.undoStack.push(this.snapshot());
      this.restore(this.redoStack.pop());
      this.lastActionKind = null; this.changed();
      return true;
    }
    changed() { this.layout(); this.onChange(); }

    // ------------------------------------------------------------ selection
    get hasSelection() {
      if (!this.anchor) return false;
      var f = this.getCaretPath();
      return JSON.stringify(f) !== JSON.stringify(this.anchor);
    }
    startSelection() { if (!this.anchor) this.anchor = this.getCaretPath(); }
    deselect() { this.anchor = null; }
    /** Resolve anchor/focus to a range inside the deepest common RowContainer/EquationRow */
    selectionRange() {
      if (!this.hasSelection) return null;
      var a = this.anchor, b = this.getCaretPath();
      var n = this.container, depth = 0;
      while (true) {
        if (n instanceof KME.RowContainer) {
          if (a[depth] !== b[depth]) {
            var ra = Math.min(a[depth], b[depth]), rb = Math.max(a[depth], b[depth]);
            var first = a[depth] < b[depth] ? a : b, last = first === a ? b : a;
            return {
              container: n, multiRow: true, rowA: ra, rowB: rb,
              start: this.rowPos(n.childEquations[ra], first.slice(depth + 1), true),
              end: this.rowPos(n.childEquations[rb], last.slice(depth + 1), false)
            };
          }
          n = n.childEquations[a[depth]]; depth++;
        } else if (n instanceof KME.EquationRow) {
          var ia = a[depth], ib = b[depth];
          var sameChild = ia === ib;
          if (sameChild && n.childEquations[ia] instanceof KME.TextEquation) {
            var ca = a[depth + 1], cb = b[depth + 1];
            return { row: n, start: { child: ia, c: Math.min(ca, cb) }, end: { child: ia, c: Math.max(ca, cb) } };
          }
          if (sameChild) {
            // both inside the same structure: same slot -> go deeper, else select the structure
            if (a[depth + 1] === b[depth + 1]) { n = n.childEquations[ia].childEquations[a[depth + 1]]; depth += 2; continue; }
            return { row: n, start: { child: ia - 1, c: n.childEquations[ia - 1].textLength }, end: { child: ia + 1, c: 0 } };
          }
          var pa = this.posKey(n, a.slice(depth)), pb = this.posKey(n, b.slice(depth));
          var firstP = pa <= pb ? a.slice(depth) : b.slice(depth), lastP = firstP === a.slice(depth) ? b.slice(depth) : a.slice(depth);
          if (pa <= pb) { firstP = a.slice(depth); lastP = b.slice(depth); } else { firstP = b.slice(depth); lastP = a.slice(depth); }
          return { row: n, start: this.rowPos(n, firstP, true), end: this.rowPos(n, lastP, false) };
        } else return null;
      }
    }
    posKey(row, p) {
      var i = p[0];
      return row.childEquations[i] instanceof KME.TextEquation ? i + (p[1] / 100000) : i + 0.5;
    }
    rowPos(row, p, isStart) {
      var i = p[0];
      if (row.childEquations[i] instanceof KME.TextEquation) return { child: i, c: p[1] };
      return isStart ? { child: i - 1, c: row.childEquations[i - 1].textLength } : { child: i + 1, c: 0 };
    }
    selectAll() {
      var rows = this.container.childEquations;
      this.container.activeChild = rows[0]; rows[0].moveToStart();
      this.anchor = this.getCaretPath();
      this.container.activeChild = rows[rows.length - 1]; rows[rows.length - 1].moveToEnd();
    }
    /** visit (row, startPos, endPos) segments of the current selection */
    forEachSelectedSegment(fn) {
      var r = this.selectionRange();
      if (!r) return;
      if (!r.multiRow) { fn(r.row, r.start, r.end); return; }
      var rows = r.container.childEquations;
      for (var i = r.rowA; i <= r.rowB; i++) {
        var row = rows[i];
        var s = i === r.rowA ? r.start : { child: 0, c: 0 };
        var e = i === r.rowB ? r.end : { child: row.childEquations.length - 1, c: row.lastText.textLength };
        fn(row, s, e);
      }
    }
    selectionRects() {
      var out = [];
      this.forEachSelectedSegment(function (row, s, e) {
        var t1 = row.childEquations[s.child], t2 = row.childEquations[e.child];
        var x1 = t1.caretX(s.c), x2 = t2.caretX(e.c);
        out.push({ x: x1, y: row.top, w: Math.max(2, x2 - x1), h: row.height });
      });
      return out;
    }
    /** delete the selected content; returns true if something was removed */
    deleteSelection() {
      var r = this.selectionRange();
      if (!r) { this.anchor = null; return false; }
      var row;
      if (!r.multiRow) {
        row = r.row; this.deleteInRow(row, r.start, r.end);
      } else {
        var rows = r.container.childEquations, ra = rows[r.rowA], rb = rows[r.rowB];
        this.deleteInRow(ra, r.start, { child: ra.childEquations.length - 1, c: ra.lastText.textLength });
        this.deleteInRow(rb, { child: 0, c: 0 }, r.end);
        var caret = { child: ra.activeChildIndex, c: ra.activeChild.caretIndex };
        ra.merge(rb);
        rows.splice(r.rowA + 1, r.rowB - r.rowA);
        r.container.activeChild = ra;
        ra.activeChildIndex = caret.child; ra.activeChild.setCaretIndex(caret.c);
        row = ra;
        this.activateUpTo(r.container);
      }
      this.anchor = null;
      this.activateUpTo(row);
      return true;
    }
    deleteInRow(row, s, e) {
      var kids = row.childEquations;
      if (s.child === e.child) {
        kids[s.child].removeRange(s.c, e.c - s.c);
        kids[s.child].setCaretIndex(s.c);
        row.activeChild = kids[s.child];
      } else {
        var a = kids[s.child], b = kids[e.child];
        a.removeRange(s.c, a.textLength - s.c);
        b.removeRange(0, e.c);
        row.mergeTexts(s.child, e.child);
        a.setCaretIndex(s.c);
        row.activeChild = a;
      }
      row.deleteable = null;
      row.calculateSize();
    }
    /** make every ancestor of `node` point to it (used after programmatic edits) */
    activateUpTo(node) {
      var n = node;
      while (n && n.parentEquation) {
        var p = n.parentEquation;
        if (p.childEquations && p.childEquations.indexOf(n) >= 0) p._active = n;
        n = p;
      }
    }
    /** Fragment (serialized) of the selection: {rows: [[nodeJSON...]...]} */
    copySelection() {
      var r = this.selectionRange();
      if (!r) return null;
      var rows = [];
      this.forEachSelectedSegment(function (row, s, e) {
        var kids = row.childEquations, items = [];
        if (s.child === e.child) {
          items.push(textJSON(kids[s.child], s.c, e.c));
        } else {
          items.push(textJSON(kids[s.child], s.c, kids[s.child].textLength));
          for (var i = s.child + 1; i < e.child; i++) items.push(kids[i].serialize());
          items.push(textJSON(kids[e.child], 0, e.c));
        }
        rows.push(items);
      });
      return { kme: 1, rows: rows };
    }
    /** Insert a fragment at the caret */
    pasteFragment(frag) {
      if (!frag || !frag.rows || !frag.rows.length) return;
      var self = this;
      frag.rows.forEach(function (items, ri) {
        if (ri > 0) {
          // new line in the current RowContainer
          var chain = self.activeChain();
          var rc = chain[chain.length - 3];
          if (rc instanceof KME.RowContainer) rc.consumeKey(K.Enter);
        }
        self.insertItems(items);
      });
    }
    insertItems(items) {
      var row = this.activeRow, text = this.activeText;
      items.forEach(function (it) {
        if (it.t === 'TextEquation') {
          var f = (it.f || []).map(function (a) { return KME.Fmt.make(a[0], a[1], a[2], a[3], a[4] || null); });
          var m = (it.m || []).map(function (v) { return v ? 'Text' : 'Math'; });
          while (f.length < (it.x || '').length) f.push(KME.Fmt.make('STIXGeneral'));
          while (m.length < (it.x || '').length) m.push('Math');
          var d = (it.d || []).map(function (a) { return { type: a[0], index: a[1], position: a[2], unicode: a[3] }; });
          text.insertFormatted(it.x || '', f, m, d);
        } else {
          var node = KME.deserializeNode(row.owner, row, it);
          row.insertStructure(node, true);
          text = row.activeChild;
        }
      });
      row.calculateSize();
    }

    // ------------------------------------------------------------ editing API
    insertText(s) {
      if (!s) return;
      this.pushUndo(s.length === 1 && !this.hasSelection ? 'type' : null);
      if (this.hasSelection) this.deleteSelection();
      this.anchor = null;
      var chars = Array.from(s);
      for (var i = 0; i < chars.length; i++) this.activeText.consumeText(chars[i]);
      this.activeRow.deleteable = null;
      this.changed();
    }
    executeCommand(type, data) {
      this.pushUndo();
      var frag = null;
      if (this.hasSelection && type !== 'DecoratedCharacter') {
        var r = this.selectionRange();
        if (r && !r.multiRow) frag = this.copySelection();
        this.deleteSelection();
      }
      this.anchor = null;
      var row = this.activeRow;
      row.executeCommand(type, data);
      if (frag && type !== 'DecoratedCharacter') {
        // MathType behaviour: the selection becomes the content of the first slot
        this.layout();
        var chain = this.activeChain(), struct = null;
        for (var i = chain.length - 1; i >= 0; i--) if (chain[i] instanceof KME.Structure) { struct = chain[i]; break; }
        if (struct) this.pasteFragment(frag);
      }
      this.changed();
    }
    applyFormat(op, value) {
      if (!this.hasSelection) {
        if (op === 'bold') this.inputBold = value;
        else if (op === 'italic') this.inputItalic = value;
        else if (op === 'underline') this.inputUnderline = value;
        else if (op === 'mode') this.textEditorMode = value;
        else if (op === 'font') this.textFontType = value;
        else if (op === 'color') this.inputColor = value;
        this.onFormatChange();
        return;
      }
      this.pushUndo();
      this.forEachSelectedSegment(function (row, s, e) {
        var kids = row.childEquations;
        for (var i = s.child; i <= e.child; i++) {
          var k = kids[i];
          if (k instanceof KME.TextEquation) {
            var from = i === s.child ? s.c : 0, to = i === e.child ? e.c : k.textLength;
            k.modifyRange(from, to, op, value);
          } else {
            k.forEachText(function (t) { t.modifyRange(0, t.textLength, op, value); });
          }
        }
      });
      this.changed();
    }

    // ------------------------------------------------------------ keyboard
    handleKey(e) {
      var key = e.key, ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && !e.altKey) {
        var lk = key.toLowerCase();
        if (lk === 'z') { if (e.shiftKey) this.redo(); else this.undo(); return true; }
        if (lk === 'y') { this.redo(); return true; }
        if (lk === 'a') { this.selectAll(); this.onChange(); return true; }
        if (lk === 'b') { this.applyFormat('bold', !this.currentFormat().bold); return true; }
        if (lk === 'i') { this.applyFormat('italic', !this.currentFormat().italic); return true; }
        if (lk === 'u') { this.applyFormat('underline', !this.currentFormat().underline); return true; }
      }
      var nav = [K.Left, K.Right, K.Up, K.Down, K.Home, K.End];
      if (nav.indexOf(key) >= 0) {
        if (e.shiftKey) this.startSelection(); else if (this.hasSelection && !ctrl) {
          // collapse selection to its edge
          var r = this.selectionRange();
          this.anchor = null;
          if (r && (key === K.Left || key === K.Right)) {
            var row = r.multiRow ? r.container.childEquations[key === K.Left ? r.rowA : r.rowB] : r.row;
            var pos = key === K.Left ? r.start : r.end;
            row.activeChildIndex = pos.child; row.activeChild.setCaretIndex(pos.c);
            if (r.multiRow) r.container.activeChild = row;
            this.activateUpTo(row);
            this.onChange();
            return true;
          }
        } else this.anchor = null;
        this.container.consumeKey(key, e);
        if (!e.shiftKey) this.anchor = null;
        this.lastActionKind = null;
        this.layout(); this.onChange();
        return true;
      }
      if (key === K.Tab) {
        this.moveToNextSlot(e.shiftKey ? -1 : 1);
        this.onChange();
        return true;
      }
      if (key === K.Back || key === K.Delete || key === K.Enter) {
        this.pushUndo(key === K.Back || key === K.Delete ? 'type' : null);
        if (this.hasSelection) {
          this.deleteSelection();
          if (key === K.Enter) this.container.consumeKey(key, e);
        } else {
          this.anchor = null;
          this.container.consumeKey(key, e);
        }
        this.changed();
        return true;
      }
      if (key === 'Escape') { this.anchor = null; this.activeRow.deleteable = null; this.onChange(); return true; }
      return false;
    }
    moveToNextSlot(dir) {
      var chain = this.activeChain();
      for (var i = chain.length - 1; i >= 0; i--) {
        var n = chain[i];
        if (n instanceof KME.Structure && n.nextSlot(dir)) { this.anchor = null; this.layout(); return true; }
        if (n instanceof KME.Structure) {
          // leave the structure after (or before) it
          var row = n.parentEquation, idx = row.childEquations.indexOf(n);
          var t = row.childEquations[idx + (dir > 0 ? 1 : -1)];
          row.activeChild = t; if (dir > 0) t.moveToStart(); else t.moveToEnd();
          this.anchor = null; this.layout();
          return true;
        }
      }
      return false;
    }
    currentFormat() {
      return { bold: this.inputBold, italic: this.inputItalic, underline: this.inputUnderline, mode: this.textEditorMode, font: this.textFontType };
    }

    // ------------------------------------------------------------ mouse
    click(p, shift) {
      if (shift) this.startSelection(); else this.anchor = null;
      this.container.consumeMouseClick(p);
      this.lastActionKind = null;
      this.onChange();
    }
    drag(p) {
      this.startSelection();
      this.container.consumeMouseClick(p);
      this.onChange();
    }
    /** double click: select the word / whole structure under the caret */
    doubleClick(p) {
      this.anchor = null;
      this.container.consumeMouseClick(p);
      var t = this.activeText, s = t.text, i = t.caretIndex, a = i, b = i;
      var isW = function (ch) { return /[\p{L}\p{N}]/u.test(ch); };
      while (a > 0 && isW(s[a - 1])) a--;
      while (b < s.length && isW(s[b])) b++;
      t.setCaretIndex(a); this.anchor = this.getCaretPath(); t.setCaretIndex(b);
      if (a === b) this.anchor = null;
      this.onChange();
    }

    // ------------------------------------------------------------ painting
    caretGeometry() {
      var chain = this.activeChain();
      var text = chain[chain.length - 1], row = chain[chain.length - 2];
      var x = text.caretX(text.caretIndex);
      return { x: x, y: row.top, h: row.height, row: row };
    }
    draw(dc, opts) {
      opts = opts || {};
      if (!opts.noSelection) {
        dc.fillStyle = KME.Theme.selection;
        this.selectionRects().forEach(function (r) { dc.fillRect(r.x, r.y, r.w, r.h); });
      }
      this.printing = !!opts.forceBlack;
      this.container.drawEquation(dc, !!opts.forceBlack);
      this.printing = false;
    }
    drawCaret(dc) {
      var g = this.caretGeometry();
      dc.fillStyle = KME.Theme.caret;
      dc.fillRect(Math.round(g.x) - 0.5, g.y, 1.5, g.h);
      // horizontal caret under the innermost row (like the original's _hCaret)
      dc.fillRect(g.row.left, g.y + g.h, g.row.width, 1);
    }

    // ------------------------------------------------------------ (de)serialization
    serialize() { return { kme: 1, fontSize: this.baseFontSize, root: this.container.serialize() }; }
    load(obj) {
      this.pushUndo();
      this.container = new KME.RowContainer(this, null, 0.3);
      this.container.applySymbolGap = true;
      this.container.fontSize = this.baseFontSize;
      this.container.deserialize(obj.root || obj);
      this.anchor = null;
      this.layout();
      this.container.moveToEnd();
      this.layout();
      this.onChange();
    }
  }

  function textJSON(t, a, b) {
    var d = t.sliceData(a, b);
    return {
      t: 'TextEquation', x: d.text,
      f: d.formats.map(function (f) { return [f.font, f.italic ? 1 : 0, f.bold ? 1 : 0, f.underline ? 1 : 0, f.color || 0]; }),
      m: d.modes.map(function (m) { return m === 'Text' ? 1 : 0; }),
      d: d.decorations.map(function (x) { return [x.type, x.index, x.position, x.unicode]; })
    };
  }

  KME.EquationRoot = EquationRoot;
})(window.KME = window.KME || {});
