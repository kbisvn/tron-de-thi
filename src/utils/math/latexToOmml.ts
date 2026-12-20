import katex from 'katex';
import { ImportedXmlComponent, ParagraphChild } from 'docx';

/**
 * LaTeX -> công thức gốc của Word (OMML). Word tự căn phân số, căn thức, chỉ số theo đường chân chữ
 * nên công thức không bị kéo lên/đẩy xuống như khi dùng ảnh hoặc ký tự ghép.
 */
export interface MathRunStyle {
  /** cỡ chữ theo nửa point, giống TextRun.size */
  size: number;
  color?: string;
  bold?: boolean;
  underline?: boolean;
  shadingFill?: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const NARY = /^[∑∏∐∫∬∭∮∯∰⋃⋂⋁⋀⨁⨂]$/;
const RELATION = /^[=<>≤≥≠≈≡∼≃≅∈∉⊂⊃⊆⊇→⇒⇔←↔⩽⩾,;]$/;
const OPEN = /^[([{]$/;
const CLOSE = /^[)\]}]$/;
const ACCENT: Record<string, string> = {
  '^': '\u0302', 'ˆ': '\u0302', '~': '\u0303', '˜': '\u0303', '⃗': '\u20D7', '→': '\u20D7', '←': '\u20D6', '↔': '\u20E1',
  '˙': '\u0307', '¨': '\u0308', 'ˇ': '\u030C', '˘': '\u0306', 'ˊ': '\u0301', 'ˋ': '\u0300', '´': '\u0301', '`': '\u0300', '˚': '\u030A',
};

const tag = (el: Element) => el.tagName.toLowerCase();
const txt = (el: Element) => (el.textContent || '').replace(/[\u2061-\u2064]/g, '');

class Builder {
  private rpr: string;
  private ctrl: string;
  constructor(private texts: string[], style: MathRunStyle) {
    const s = Math.round(style.size);
    this.rpr = [
      '<w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math" w:eastAsia="Cambria Math" w:cs="Times New Roman"/>',
      style.bold ? '<w:b/>' : '',
      style.color ? `<w:color w:val="${style.color}"/>` : '',
      `<w:sz w:val="${s}"/><w:szCs w:val="${s}"/>`,
      style.underline ? '<w:u w:val="single"/>' : '',
      style.shadingFill ? `<w:shd w:val="clear" w:color="auto" w:fill="${style.shadingFill}"/>` : '',
    ].join('');
    this.bold = !!style.bold;
    // Không có ctrlPr cùng cỡ thì Word vẽ gạch phân số, dấu căn theo cỡ mặc định và lệch so với chữ.
    this.ctrl = `<m:ctrlPr><w:rPr>${this.rpr}</w:rPr></m:ctrlPr>`;
  }
  private bold: boolean;

  private r(text: string, sty: 'i' | 'p' | 'b' | 'bi', scr = ''): string {
    if (!text) return '';
    const st = this.bold ? (sty === 'p' ? 'b' : sty === 'i' ? 'bi' : sty) : sty;
    const pr = scr || st !== 'i' ? `<m:rPr>${scr ? `<m:scr m:val="${scr}"/>` : ''}<m:sty m:val="${st}"/></m:rPr>` : '';
    return `<m:r>${pr}<w:rPr>${this.rpr}</w:rPr><m:t xml:space="preserve">${esc(text)}</m:t></m:r>`;
  }
  private nor(text: string): string {
    if (!text) return '';
    const rpr = this.rpr.replace(/Cambria Math/g, 'Times New Roman');
    return `<m:r><m:rPr><m:nor/></m:rPr><w:rPr>${rpr}</w:rPr><m:t xml:space="preserve">${esc(text)}</m:t></m:r>`;
  }
  private restore(s: string): string {
    return s.replace(/KTXT(\d+)Z/g, (_, n) => this.texts[Number(n)] ?? '').replace(/\u00A0/g, ' ');
  }

  /** phần tử bao quanh: <m:e>...</m:e> */
  private w(name: string, inner: string): string {
    return `<m:${name}>${inner}</m:${name}>`;
  }
  private el(el: Element | undefined): string {
    return el ? this.list([el]) : '';
  }

  private flatten(nodes: Element[]): Element[] {
    const out: Element[] = [];
    for (const n of nodes) {
      const t = tag(n);
      const ch = Array.from(n.children);
      const fenced = t === 'mrow' && ch.length > 0 && (ch[0].getAttribute('fence') === 'true' || ch[ch.length - 1].getAttribute('fence') === 'true');
      const wrapperMi = (t === 'mi' || t === 'mo' || t === 'mn') && ch.length > 0; // \mathop, \overset
      const pureText = t === 'mrow' && ch.length > 0 && ch.every((c) => tag(c) === 'mtext');
      if (!fenced && !pureText && (t === 'mrow' || t === 'mstyle' || t === 'mpadded' || t === 'semantics' || t === 'math' || wrapperMi)) {
        out.push(...this.flatten(ch));
      } else if (t !== 'annotation' && t !== 'mphantom') out.push(n);
    }
    return out;
  }

  private baseText(el: Element): string {
    return txt(el).trim();
  }
  private isFunction(el: Element): boolean {
    const t = tag(el);
    if (t === 'mi') return /^[\p{L}]{2,}$/u.test(this.baseText(el));
    if (/^(msup|msub|msubsup|munder|mover|munderover)$/.test(t)) {
      const b = this.flatten([el.children[0]]);
      return b.length > 0 && tag(b[0]) === 'mi' && /^[\p{L}]{2,}$/u.test(this.baseText(b[0])) && b.slice(1).every((x) => !txt(x));
    }
    return false;
  }
  private naryOf(el: Element): { chr: string; sub?: Element; sup?: Element; limits: boolean } | null {
    const t = tag(el);
    if (t === 'mo' && NARY.test(this.baseText(el))) return { chr: this.baseText(el), limits: false };
    if (!/^(msup|msub|msubsup|munder|mover|munderover)$/.test(t)) return null;
    const chr = this.baseText(el.children[0]);
    if (!NARY.test(chr)) return null;
    const c = el.children;
    const limits = t.startsWith('mu') || t === 'mover';
    if (t === 'msup' || t === 'mover') return { chr, sup: c[1], limits };
    if (t === 'msub' || t === 'munder') return { chr, sub: c[1], limits };
    return { chr, sub: c[1], sup: c[2], limits };
  }

  private isBar(n: Element): boolean {
    const t = /^(msup|msub|msubsup)$/.test(tag(n)) ? n.children[0] : n;
    return /^(mi|mo)$/.test(tag(t)) && /^[∣|∥]$/.test(this.baseText(t)) && t.getAttribute('fence') !== 'true';
  }
  /** phần tử đứng trước là một toán hạng -> vạch tiếp theo không phải vạch mở */
  private isOperandEnd(n: Element | undefined): boolean {
    if (!n) return false;
    return tag(n) === 'mo' ? CLOSE.test(this.baseText(n)) : !/^m(space|text|n|frac)$/.test(tag(n)) && !this.isFunction(n);
  }

  private matchClose(nodes: Element[], i: number): number {
    let depth = 0;
    for (let k = i; k < nodes.length; k++) {
      const n = nodes[k];
      const t = /^(msup|msub|msubsup)$/.test(tag(n)) ? this.baseText(n.children[0]) : tag(n) === 'mo' ? this.baseText(n) : '';
      if (OPEN.test(t)) depth++;
      else if (CLOSE.test(t) && --depth === 0) return k;
    }
    return -1;
  }

  list(raw: Element[]): string {
    const nodes = this.flatten(raw);
    let out = '';
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];

      const nary = this.naryOf(n);
      if (nary) {
        let j = i + 1;
        while (j < nodes.length && !(tag(nodes[j]) === 'mo' && RELATION.test(this.baseText(nodes[j]))) && nodes[j].getAttribute('fence') !== 'true') {
          const isParen = tag(nodes[j]) === 'mo' && OPEN.test(this.baseText(nodes[j]));
          const close = isParen ? this.matchClose(nodes, j) : -1;
          if (tag(nodes[j]) === 'mo' && CLOSE.test(this.baseText(nodes[j]))) break;
          j = close > j ? close + 1 : j + 1;
        }
        const body = this.list(nodes.slice(i + 1, j));
        out +=
          `<m:nary><m:naryPr><m:chr m:val="${nary.chr}"/><m:limLoc m:val="${nary.limits ? 'undOvr' : 'subSup'}"/>` +
          `${nary.sub ? '' : '<m:subHide m:val="1"/>'}${nary.sup ? '' : '<m:supHide m:val="1"/>'}${this.ctrl}</m:naryPr>` +
          `${this.w('sub', this.el(nary.sub))}${this.w('sup', this.el(nary.sup))}${this.w('e', body)}</m:nary>`;
        i = j - 1;
        continue;
      }

      if (this.isFunction(n)) {
        let j = i + 1;
        while (j < nodes.length && !txt(nodes[j]).trim() && tag(nodes[j]) === 'mo') j++; // U+2061
        const start = j;
        if (j < nodes.length && tag(nodes[j]) === 'mo' && OPEN.test(this.baseText(nodes[j]))) {
          const close = this.matchClose(nodes, j);
          j = close > 0 ? close + 1 : j;
        } else {
          while (j < nodes.length && !/^(mo|mspace|mtext)$/.test(tag(nodes[j])) && !this.isFunction(nodes[j]) && !this.naryOf(nodes[j])) {
            j++;
          }
          if (j === start && j < nodes.length && this.isFunction(nodes[j])) j = this.functionEnd(nodes, j);
        }
        if (j > start) {
          out += `<m:func><m:funcPr>${this.ctrl}</m:funcPr>${this.w('fName', this.one(n))}${this.w('e', this.list(nodes.slice(start, j)))}</m:func>`;
          i = j - 1;
          continue;
        }
      }

      // chỉ số đứng trước: ²³⁵₉₂U
      if (/^(msup|msub|msubsup)$/.test(tag(n)) && !txt(n.children[0]).trim() && n.children[0].children.length === 0 && nodes[i + 1]) {
        const c = n.children, t = tag(n);
        if (t === 'msup' && /^[∘°]$/.test(this.baseText(c[1]))) { // °C
          out += this.r('°', 'i');
          continue;
        }
        const sub = t === 'msup' ? '' : this.el(c[1]);
        const sup = t === 'msub' ? '' : this.el(t === 'msup' ? c[1] : c[2]);
        let j = i + 2;
        // gộp tên nguyên tố hai chữ (Ba, Kr)
        while (j < nodes.length && tag(nodes[j]) === 'mi' && /^[a-z]$/.test(this.baseText(nodes[j])) &&
          nodes[j].getAttribute('mathvariant') === 'normal' && tag(nodes[i + 1]) === 'mi') j++;
        out += `<m:sPre><m:sPrePr>${this.ctrl}</m:sPrePr>${this.w('sub', sub)}${this.w('sup', sup)}${this.w('e', this.list(nodes.slice(i + 1, j)))}</m:sPre>`;
        i = j - 1;
        continue;
      }

      // |x - 1|: ghép cặp để thành dấu giá trị tuyệt đối thật sự (bỏ qua vạch đơn như P(A|B))
      if (this.isBar(n) && !this.isOperandEnd(nodes[i - 1])) {
        const close = nodes.findIndex((x, k) => k > i + 1 && this.isBar(x));
        if (close > 0) {
          const bar = this.baseText(n) === '∥' ? '‖' : '|';
          const d = this.delim(bar, bar, this.list(nodes.slice(i + 1, close)));
          out += /^(mi|mo)$/.test(tag(nodes[close])) ? d : this.scripts(nodes[close], d);
          i = close;
          continue;
        }
      }

      // ngoặc thường ôm biểu thức cao -> ngoặc co giãn
      if (tag(n) === 'mo' && OPEN.test(this.baseText(n))) {
        const close = this.matchClose(nodes, i);
        const inside = close > 0 ? nodes.slice(i + 1, close) : [];
        if (inside.some((x) => /^(mfrac|mtable)$/.test(tag(x)) || x.querySelector('mfrac, mtable'))) {
          const closer = nodes[close];
          const end = tag(closer) === 'mo' ? this.baseText(closer) : this.baseText(closer.children[0]);
          const d = this.delim(this.baseText(n), end, this.list(inside));
          out += tag(closer) === 'mo' ? d : this.scripts(closer, d);
          i = close;
          continue;
        }
      }
      out += this.one(n);
    }
    return this.mergeRuns(out);
  }

  private functionEnd(nodes: Element[], j: number): number {
    let k = j + 1;
    while (k < nodes.length && !txt(nodes[k]).trim() && tag(nodes[k]) === 'mo') k++;
    while (k < nodes.length && !/^(mo|mspace|mtext)$/.test(tag(nodes[k]))) k++;
    return k;
  }

  /** gộp các run liền nhau cùng định dạng để tệp gọn và Word giãn chữ đúng */
  private mergeRuns(xml: string): string {
    const re = /<m:r>((?:(?!<m:t ).)*)<m:t xml:space="preserve">([^<]*)<\/m:t><\/m:r><m:r>\1<m:t xml:space="preserve">([^<]*)<\/m:t><\/m:r>/g;
    let prev = '';
    while (prev !== xml) {
      prev = xml;
      xml = xml.replace(re, '<m:r>$1<m:t xml:space="preserve">$2$3</m:t></m:r>');
    }
    return xml;
  }

  private delim(beg: string, end: string, inner: string): string {
    return `<m:d><m:dPr><m:begChr m:val="${esc(beg)}"/><m:endChr m:val="${esc(end)}"/>${this.ctrl}</m:dPr>${this.w('e', inner)}</m:d>`;
  }

  private scripts(el: Element, base: string): string {
    const t = tag(el), c = el.children;
    if (t === 'msup') {
      const s = this.baseText(c[1]);
      if (/^[∘°]$/.test(s)) return base + this.r('°', 'i');
      if (/^[′']+$/.test(s)) return base + this.r(s.replace(/'/g, '′'), 'i');
      return `<m:sSup><m:sSupPr>${this.ctrl}</m:sSupPr>${this.w('e', base)}${this.w('sup', this.el(c[1]))}</m:sSup>`;
    }
    if (t === 'msub') return `<m:sSub><m:sSubPr>${this.ctrl}</m:sSubPr>${this.w('e', base)}${this.w('sub', this.el(c[1]))}</m:sSub>`;
    return `<m:sSubSup><m:sSubSupPr>${this.ctrl}</m:sSubSupPr>${this.w('e', base)}${this.w('sub', this.el(c[1]))}${this.w('sup', this.el(c[2]))}</m:sSubSup>`;
  }

  private groupChr(chr: string, pos: 'top' | 'bot', e: string): string {
    // pos=bot: ký hiệu nằm dưới nội dung; vertJc giữ phần chính trên đường chân chữ
    return `<m:groupChr><m:groupChrPr><m:chr m:val="${esc(chr)}"/><m:pos m:val="${pos}"/><m:vertJc m:val="${pos === 'top' ? 'bot' : 'top'}"/>${this.ctrl}</m:groupChrPr>${this.w('e', e)}</m:groupChr>`;
  }
  /** mũi tên có chữ trên/dưới, mũi tên luôn nằm giữa dòng ở mọi trình soạn thảo */
  private arrow(chr: string, pos: 'above' | 'below', label: string): string {
    const long: Record<string, string> = { '→': '⟶', '←': '⟵', '⇒': '⟹', '⇐': '⟸', '⇔': '⟺', '↔': '⟷' };
    const name = pos === 'above' ? 'limUpp' : 'limLow';
    return `<m:${name}><m:${name}Pr>${this.ctrl}</m:${name}Pr>${this.w('e', this.r(long[chr] || chr, 'i'))}${this.w('lim', label)}</m:${name}>`;
  }
  private bar(pos: 'top' | 'bot', e: string): string {
    return `<m:bar><m:barPr><m:pos m:val="${pos}"/>${this.ctrl}</m:barPr>${this.w('e', e)}</m:bar>`;
  }

  private table(el: Element, forceLines: boolean): string {
    const rows = Array.from(el.children).filter((r) => tag(r) === 'mtr').map((r) =>
      Array.from(r.children).filter((c) => tag(c) === 'mtd').map((c) => this.list(Array.from(c.children)))
    );
    const cols = Math.max(0, ...rows.map((r) => r.length));
    const aligned = /right/.test((el.getAttribute('columnalign') || '').split(' ')[0]);
    if (cols <= 1 || forceLines || aligned) {
      const gap = aligned ? '' : this.r('\u2003', 'p');
      // Ma trận một cột căn trái thay cho eqArr: eqArr cần dấu "&" để thẳng mép trái mà LibreOffice không hiểu
      return this.matrix(rows.map((r) => [r.filter(Boolean).join(gap)]), 1, 'left');
    }
    return this.matrix(rows, cols, 'center');
  }

  private matrix(rows: string[][], cols: number, jc: 'left' | 'center'): string {
    return (
      `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${cols}"/><m:mcJc m:val="${jc}"/></m:mcPr></m:mc></m:mcs>${this.ctrl}</m:mPr>` +
      rows.map((r) => this.w('mr', Array.from({ length: cols }, (_, k) => this.w('e', r[k] || '')).join(''))).join('') +
      '</m:m>'
    );
  }

  private one(n: Element): string {
    const t = tag(n), c = Array.from(n.children);
    switch (t) {
      case 'mi': {
        let s = this.restore(this.baseText(n));
        const v = n.getAttribute('mathvariant') || '';
        if (s === '∣') s = '|';
        if (v === 'double-struck') {
          const bb: Record<string, string> = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', P: 'ℙ' };
          return s in bb ? this.r(bb[s], 'p') : this.r(s, 'p', 'double-struck');
        }
        if (v === 'script') return this.r(s, 'p', 'script');
        if (v === 'fraktur') return this.r(s, 'p', 'fraktur');
        if (v === 'bold') return this.r(s, 'b');
        if (v === 'bold-italic') return this.r(s, 'bi');
        if (v === 'normal' || Array.from(s).length > 1) return this.r(s, 'p');
        return this.r(s, 'i');
      }
      case 'mn':
        return this.r(this.restore(this.baseText(n)), n.getAttribute('mathvariant') === 'bold' ? 'b' : 'i');
      case 'mo': {
        const s = txt(n).replace('∣', '|');
        return s ? this.r(s, 'i') : ''; // Word tự để số và dấu đứng thẳng trong run mặc định
      }
      case 'mtext':
        return this.nor(this.restore(n.textContent || ''));
      case 'mspace': {
        const w = parseFloat(n.getAttribute('width') || '0');
        return w >= 1 ? this.r('\u2003', 'p') : w >= 0.25 ? this.r('\u2005', 'p') : w > 0.1 ? this.r('\u2009', 'p') : '';
      }
      case 'mrow': {
        if (c.length && c.every((x) => tag(x) === 'mtext')) return this.nor(this.restore(n.textContent || ''));
        const first = c[0]?.getAttribute('fence') === 'true' ? c[0] : null;
        const last = c.length > 1 && c[c.length - 1].getAttribute('fence') === 'true' ? c[c.length - 1] : null;
        const inner = c.slice(first ? 1 : 0, last ? -1 : undefined);
        const ch = (e: Element | null) => (e ? txt(e).trim().replace('∣', '|').replace('∥', '‖') : '');
        const flat = this.flatten(inner);
        const onlyTable = flat.length === 1 && tag(flat[0]) === 'mtable';
        const body = onlyTable ? this.table(flat[0], ch(first) === '{' && !last) : this.list(inner);
        return this.delim(ch(first), ch(last), body);
      }
      case 'mfrac': {
        const none = /^0(px|em|pt)?$/.test(n.getAttribute('linethickness') || '');
        return `<m:f><m:fPr><m:type m:val="${none ? 'noBar' : 'bar'}"/>${this.ctrl}</m:fPr>${this.w('num', this.el(c[0]))}${this.w('den', this.el(c[1]))}</m:f>`;
      }
      case 'msqrt':
        return `<m:rad><m:radPr><m:degHide m:val="1"/>${this.ctrl}</m:radPr><m:deg/>${this.w('e', this.list(c))}</m:rad>`;
      case 'mroot':
        return `<m:rad><m:radPr>${this.ctrl}</m:radPr>${this.w('deg', this.el(c[1]))}${this.w('e', this.el(c[0]))}</m:rad>`;
      case 'msup':
      case 'msub':
      case 'msubsup':
        return this.scripts(n, this.el(c[0]));
      case 'mover':
      case 'munder': {
        const top = t === 'mover';
        const mark = txt(c[1]).trim();
        const baseChar = txt(c[0]).trim();
        if (/^[→←⇒⇐⇔↔⇌⇄⟶]$/.test(baseChar)) return this.arrow(baseChar, top ? 'above' : 'below', this.el(c[1]));
        const e = this.el(c[0]);
        if (tag(c[1]) === 'mo' || c[1].querySelector('mo')) {
          if (/^[‾¯ˉ_]$/.test(mark)) return this.bar(top ? 'top' : 'bot', e);
          if (top && mark in ACCENT) return `<m:acc><m:accPr><m:chr m:val="${ACCENT[mark]}"/>${this.ctrl}</m:accPr>${this.w('e', e)}</m:acc>`;
          if (top && /^[⌢⏜]$/.test(mark)) return this.groupChr('⏜', 'top', e);
          if (/^[⏞⏟]$/.test(mark)) return this.groupChr(mark, top ? 'top' : 'bot', e);
        }
        const name = top ? 'limUpp' : 'limLow';
        return `<m:${name}><m:${name}Pr>${this.ctrl}</m:${name}Pr>${this.w('e', e)}${this.w('lim', this.el(c[1]))}</m:${name}>`;
      }
      case 'munderover': {
        const baseChar = txt(c[0]).trim();
        const low = /^[→←⇒⇌⇄]$/.test(baseChar) ? this.arrow(baseChar, 'above', this.el(c[2])) : `<m:limUpp><m:limUppPr>${this.ctrl}</m:limUppPr>${this.w('e', this.el(c[0]))}${this.w('lim', this.el(c[2]))}</m:limUpp>`;
        return `<m:limLow><m:limLowPr>${this.ctrl}</m:limLowPr>${this.w('e', low)}${this.w('lim', this.el(c[1]))}</m:limLow>`;
      }
      case 'mtable':
        return this.table(n, false);
      case 'menclose': {
        const nt = n.getAttribute('notation') || '';
        const e = this.list(c);
        if (/strike/.test(nt)) {
          const s = (/updiagonal/.test(nt) ? '<m:strikeBLTR m:val="1"/>' : '') + (/downdiagonal/.test(nt) ? '<m:strikeTLBR m:val="1"/>' : '');
          const h = /horizontal/.test(nt) ? '<m:strikeH m:val="1"/>' : '';
          return `<m:borderBox><m:borderBoxPr><m:hideTop m:val="1"/><m:hideBot m:val="1"/><m:hideLeft m:val="1"/><m:hideRight m:val="1"/>${h}${s}${this.ctrl}</m:borderBoxPr>${this.w('e', e)}</m:borderBox>`;
        }
        if (/^(top|bottom)$/.test(nt)) return this.bar(nt === 'top' ? 'top' : 'bot', e);
        return `<m:borderBox><m:borderBoxPr>${this.ctrl}</m:borderBoxPr>${this.w('e', e)}</m:borderBox>`;
      }
      default:
        return c.length ? this.list(c) : this.r(this.restore(txt(n)), 'p');
    }
  }
}

/** Trả về chuỗi <m:oMath>…</m:oMath>, hoặc null nếu LaTeX sai cú pháp. */
export function latexToOmmlXml(latex: string, style: MathRunStyle): string | null {
  // KaTeX tách dấu tiếng Việt trong \text{} thành từng ký hiệu rời, nên cất phần chữ đi rồi trả lại sau.
  const texts: string[] = [];
  const src = latex.trim().replace(/\\(?:text|textrm|textnormal|mbox)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g, (_, t: string) => {
    texts.push(t.replace(/\\([{}#%&_$])/g, '$1').replace(/\\,/g, ' ').replace(/~/g, ' '));
    return `\\text{KTXT${texts.length - 1}Z}`;
  }).replace(/[À-ÖØ-öø-ɏẠ-ỹ][\p{L}\p{M}]*/gu, (t) => {
    texts.push(t);
    return `\\text{KTXT${texts.length - 1}Z}`;
  });
  if (!src) return null;
  let mathml: string;
  try {
    mathml = katex.renderToString(src, {
      displayMode: true,
      output: 'mathml',
      throwOnError: true,
      strict: false,
      macros: { '\\prescript': '{}^{#1}_{#2}{#3}' },
    });
  } catch {
    return null;
  }
  const doc = new DOMParser().parseFromString(mathml, 'text/html');
  const math = doc.querySelector('math');
  if (!math) return null;
  math.querySelectorAll('annotation').forEach((a) => a.remove());
  const root = math.querySelector('semantics') || math;
  const body = new Builder(texts, style).list(Array.from(root.children));
  return body ? `<m:oMath>${body}</m:oMath>` : null;
}

/** Công thức sẵn sàng đặt vào Paragraph của thư viện docx, nằm cùng dòng với chữ. */
export function latexToDocxMath(latex: string, style: MathRunStyle): ParagraphChild | null {
  const xml = latexToOmmlXml(latex, style);
  if (!xml) return null;
  const imported = ImportedXmlComponent.fromXmlString(xml) as unknown as { root: unknown[] };
  // fromXmlString bọc thêm một lớp không tên; lấy đúng phần tử m:oMath bên trong
  const inner = imported.root.find((x) => x && typeof x === 'object' && (x as { rootKey?: string }).rootKey === 'm:oMath');
  return (inner || imported) as ParagraphChild;
}

/** $...$, $$...$$, \(...\), \[...\] */
export const MATH_TOKEN = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/g;
export function stripMathDelimiters(token: string): string | null {
  if (/^\$\$[\s\S]+\$\$$/.test(token)) return token.slice(2, -2).trim();
  if (/^\$[^$]+\$$/.test(token)) return token.slice(1, -1).trim();
  if (/^\\\([\s\S]+\\\)$/.test(token) || /^\\\[[\s\S]+\\\]$/.test(token)) return token.slice(2, -2).trim();
  return null;
}
