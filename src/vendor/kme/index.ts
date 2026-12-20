// Thứ tự nạp giống index.html của plugin KBIS Math Editor; mỗi tệp gắn thêm vào window.KME.
import './engine/metrics.js';
import './engine/base.js';
import './engine/text.js';
import './engine/row.js';
import './engine/rowcontainer.js';
import './engine/signs.js';
import './engine/structures.js';
import './engine/root.js';
import './convert/unicode2latex.js';
import './convert/latex-export.js';
import './convert/latex-import.js';
import './convert/cfb.js';
import './convert/mtef.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const KME: any = (window as any).KME;
