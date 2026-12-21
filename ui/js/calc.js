/** Sums typed into a number field: "16*2", "(100 - 24) / 3", "50px + 8". Anything else is null. */
export function calc(text) {
  const s = String(text).replace(/px\b/gi, '').replace(/[×x](?=\s*[\d(])/gi, '*').replace(/÷/g, '/').replace(/\s+/g, '');
  if (!/^[\d.+\-*/()]+$/.test(s) || !/[\d)][+\-*/]/.test(s)) return null;
  let i = 0;
  const atom = () => {
    if (s[i] === '-') return i++, -atom();
    if (s[i] === '+') return i++, atom();
    if (s[i] === '(') {
      i++;
      const v = sum();
      if (s[i++] !== ')') throw 0;
      return v;
    }
    const m = /^(?:\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (!m) throw 0;
    i += m[0].length;
    return +m[0];
  };
  const product = () => {
    let v = atom();
    while (s[i] === '*' || s[i] === '/') v = s[i++] === '*' ? v * atom() : v / atom();
    return v;
  };
  function sum() {
    let v = product();
    while (s[i] === '+' || s[i] === '-') v = s[i++] === '+' ? v + product() : v - product();
    return v;
  }
  try {
    const v = sum();
    return i === s.length && Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
  } catch {
    return null;
  }
}
