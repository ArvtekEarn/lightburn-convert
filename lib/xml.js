// Small strict XML reader (elements, attributes, text, entities, CDATA; comments, PIs and DOCTYPE skipped). Enough for
// LightBurn project files, works the same in the browser and in Node (no DOMParser), and fails with XmlError on
// anything malformed instead of guessing.

export class XmlError extends Error {}

const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
function decode(s, at) {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);?/g, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!(n >= 0 && n <= 0x10ffff)) throw new XmlError(`bad character reference near ${at}`);
      return String.fromCodePoint(n);
    }
    if (!(e in ENT)) throw new XmlError(`unknown entity &${e}; near ${at}`);
    return ENT[e];
  });
}

/**
 * @param {string} src
 * @returns {{name:string, attrs:Record<string,string>, children:any[], text:string}} the root element
 */
export function parseXml(src) {
  const root = { name: '#doc', attrs: {}, children: [], text: '' };
  const stack = [root];
  const nameRe = /[A-Za-z_:][-\w.:]*/y;
  const attrRe = /\s*([A-Za-z_:][-\w.:]*)\s*=\s*("([^"]*)"|'([^']*)')/y;
  let i = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf('<', i);
    const top = stack[stack.length - 1];
    if (lt < 0) {
      if (src.slice(i).trim()) throw new XmlError('text after the root element');
      break;
    }
    if (lt > i && stack.length > 1) top.text += decode(src.slice(i, lt), i);
    else if (lt > i && src.slice(i, lt).trim() && !(i === 0 && src.charCodeAt(0) === 0xfeff && !src.slice(1, lt).trim())) throw new XmlError(`text outside the root near ${i}`);
    i = lt;
    if (src.startsWith('<?', i)) { const e = src.indexOf('?>', i); if (e < 0) throw new XmlError('unclosed <?'); i = e + 2; continue; }
    if (src.startsWith('<!--', i)) { const e = src.indexOf('-->', i); if (e < 0) throw new XmlError('unclosed comment'); i = e + 3; continue; }
    if (src.startsWith('<![CDATA[', i)) {
      const e = src.indexOf(']]>', i); if (e < 0) throw new XmlError('unclosed CDATA');
      if (stack.length < 2) throw new XmlError('CDATA outside the root');
      top.text += src.slice(i + 9, e); i = e + 3; continue;
    }
    if (src.startsWith('<!', i)) { const e = src.indexOf('>', i); if (e < 0) throw new XmlError('unclosed <!'); i = e + 1; continue; }
    if (src[i + 1] === '/') {
      nameRe.lastIndex = i + 2;
      const m = nameRe.exec(src);
      if (!m) throw new XmlError(`bad closing tag near ${i}`);
      const e = src.indexOf('>', nameRe.lastIndex);
      if (e < 0 || src.slice(nameRe.lastIndex, e).trim()) throw new XmlError(`bad closing tag near ${i}`);
      if (stack.length < 2 || top.name !== m[0]) throw new XmlError(`</${m[0]}> does not match <${top.name}> near ${i}`);
      stack.pop(); i = e + 1; continue;
    }
    nameRe.lastIndex = i + 1;
    const m = nameRe.exec(src);
    if (!m) throw new XmlError(`bad tag near ${i}`);
    if (stack.length === 1 && root.children.length) throw new XmlError('more than one root element');
    const el = { name: m[0], attrs: {}, children: [], text: '' };
    let j = nameRe.lastIndex;
    for (;;) {
      attrRe.lastIndex = j;
      const a = attrRe.exec(src);
      if (!a) break;
      if (!/^\s/.test(src[j]) ) throw new XmlError(`missing space before attribute near ${j}`);
      if (a[1] in el.attrs) throw new XmlError(`duplicate attribute ${a[1]} near ${j}`);
      const v = a[3] ?? a[4];
      if (v.indexOf('<') >= 0) throw new XmlError(`< in attribute near ${j}`);
      el.attrs[a[1]] = decode(v, j);
      j = attrRe.lastIndex;
    }
    while (j < n && /\s/.test(src[j])) j++;
    top.children.push(el);
    if (src.startsWith('/>', j)) { i = j + 2; continue; }
    if (src[j] !== '>') throw new XmlError(`bad tag <${el.name}> near ${j}`);
    stack.push(el); i = j + 1;
  }
  if (stack.length !== 1) throw new XmlError(`file ends inside <${stack[stack.length - 1].name}> (truncated?)`);
  if (root.children.length !== 1) throw new XmlError('no root element');
  return root.children[0];
}

export const child = (el, name) => el.children.find((c) => c.name === name) ?? null;
export const childrenNamed = (el, name) => el.children.filter((c) => c.name === name);
