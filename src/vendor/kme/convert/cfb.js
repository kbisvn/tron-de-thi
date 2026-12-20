/*
 * KBIS Math Editor - minimal OLE2 / Compound File Binary reader (read-only).
 * Enough to pull the "Equation Native" stream out of embeddings/oleObjectN.bin.
 * MS-CFB: https://learn.microsoft.com/openspecs/windows_protocols/ms-cfb
 */
(function (KME) {
  'use strict';
  var FREESECT = 0xFFFFFFFF, ENDOFCHAIN = 0xFFFFFFFE;

  function CFB(bytes) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    this.b = bytes;
    this.dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var sig = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
    for (var i = 0; i < 8; i++) if (bytes[i] !== sig[i]) throw new Error('Not an OLE compound file');
    var dv = this.dv;
    this.secSize = 1 << dv.getUint16(30, true);
    this.miniSize = 1 << dv.getUint16(32, true);
    var nFat = dv.getUint32(44, true);
    this.dirStart = dv.getUint32(48, true);
    this.miniCutoff = dv.getUint32(56, true);
    this.miniFatStart = dv.getUint32(60, true);
    var difatStart = dv.getUint32(68, true), nDifat = dv.getUint32(72, true);
    // DIFAT: 109 entries in the header, then chained DIFAT sectors
    var fatSecs = [];
    for (i = 0; i < 109 && fatSecs.length < nFat; i++) fatSecs.push(dv.getUint32(76 + i * 4, true));
    var s = difatStart, per = this.secSize / 4 - 1;
    for (var k = 0; k < nDifat && s !== ENDOFCHAIN && s !== FREESECT; k++) {
      var off = this.secOff(s);
      for (i = 0; i < per && fatSecs.length < nFat; i++) fatSecs.push(dv.getUint32(off + i * 4, true));
      s = dv.getUint32(off + per * 4, true);
    }
    var fat = new Uint32Array(fatSecs.length * this.secSize / 4), n = 0;
    fatSecs.forEach(function (fs) {
      var o = this.secOff(fs);
      for (var j = 0; j < this.secSize / 4; j++) fat[n++] = dv.getUint32(o + j * 4, true);
    }, this);
    this.fat = fat;
    // directory
    var dir = this.readChain(this.dirStart, -1);
    this.entries = [];
    for (var e = 0; e + 128 <= dir.length; e += 128) {
      var edv = new DataView(dir.buffer, dir.byteOffset + e, 128);
      var nameLen = edv.getUint16(64, true), name = '';
      for (var c = 0; c < Math.max(0, nameLen / 2 - 1); c++) name += String.fromCharCode(edv.getUint16(c * 2, true));
      this.entries.push({
        name: name, type: edv.getUint8(66),
        left: edv.getUint32(68, true), right: edv.getUint32(72, true), child: edv.getUint32(76, true),
        start: edv.getUint32(116, true), size: edv.getUint32(120, true)
      });
    }
    var root = this.entries[0];
    this.miniStream = root && root.start !== ENDOFCHAIN ? this.readChain(root.start, root.size) : new Uint8Array(0);
    this.miniFat = this.miniFatStart !== ENDOFCHAIN && this.miniFatStart !== FREESECT ? (function (u8) {
      var a = new Uint32Array(u8.length / 4), d = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      for (var q = 0; q < a.length; q++) a[q] = d.getUint32(q * 4, true);
      return a;
    })(this.readChain(this.miniFatStart, -1)) : new Uint32Array(0);
  }
  CFB.prototype.secOff = function (s) { return (s + 1) * this.secSize; };
  CFB.prototype.readChain = function (start, size) {
    var parts = [], s = start, guard = 0, total = 0;
    while (s !== ENDOFCHAIN && s !== FREESECT && s < this.fat.length + 1 && guard++ < 1e6) {
      var o = this.secOff(s);
      if (o >= this.b.length) break;
      parts.push(this.b.subarray(o, Math.min(o + this.secSize, this.b.length)));
      total += this.secSize;
      if (size >= 0 && total >= size) break;
      s = this.fat[s];
    }
    return concat(parts, size);
  };
  CFB.prototype.readMini = function (start, size) {
    var parts = [], s = start, guard = 0, total = 0;
    while (s !== ENDOFCHAIN && s !== FREESECT && guard++ < 1e6) {
      var o = s * this.miniSize;
      parts.push(this.miniStream.subarray(o, o + this.miniSize));
      total += this.miniSize;
      if (total >= size) break;
      s = this.miniFat[s];
    }
    return concat(parts, size);
  };
  /** stream entries (type 2), names as stored ("\u0001Ole", "Equation Native", ...) */
  CFB.prototype.list = function () { return this.entries.filter(function (e) { return e.type === 2; }).map(function (e) { return e.name; }); };
  CFB.prototype.find = function (name) {
    var lower = name.toLowerCase();
    for (var i = 0; i < this.entries.length; i++) {
      var e = this.entries[i];
      if (e.type === 2 && e.name.toLowerCase() === lower) return this.read(e);
    }
    return null;
  };
  CFB.prototype.read = function (e) {
    if (e.size < this.miniCutoff) return this.readMini(e.start, e.size);
    return this.readChain(e.start, e.size);
  };
  CFB.prototype.root = function () { return this.entries[0]; };

  function concat(parts, size) {
    var len = 0;
    parts.forEach(function (p) { len += p.length; });
    if (size >= 0) len = Math.min(len, size);
    var out = new Uint8Array(len), o = 0;
    for (var i = 0; i < parts.length && o < len; i++) {
      var p = parts[i].subarray(0, Math.min(parts[i].length, len - o));
      out.set(p, o); o += p.length;
    }
    return out;
  }

  KME.CFB = CFB;
})(window.KME = window.KME || {});
