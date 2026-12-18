// Markdown -> HTML seguro. Tudo é escapado antes; só links http(s) viram <a>.
"use strict";
const MD = (() => {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function inline(t) {
    let s = esc(t);
    s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      (_, txt, url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${txt}</a>`);
    return s;
  }

  function tabela(linhas) {
    const cel = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    const cab = cel(linhas[0]);
    const corpo = linhas.slice(2).map(cel);
    return '<div class="tabela-rolagem"><table><thead><tr>' + cab.map((c) => `<th>${inline(c)}</th>`).join("") +
      "</tr></thead><tbody>" + corpo.map((r) => "<tr>" + r.map((c) => `<td>${inline(c)}</td>`).join("") + "</tr>").join("") +
      "</tbody></table></div>";
  }

  function render(texto) {
    const L = texto.replace(/\r/g, "").split("\n");
    const out = [];
    let i = 0;
    while (i < L.length) {
      const l = L[i];
      if (!l.trim()) { i++; continue; }
      let m;
      if ((m = l.match(/^(#{1,4})\s+(.*)$/))) {
        const n = Math.min(m[1].length + 1, 5);
        out.push(`<h${n}>${inline(m[2])}</h${n}>`); i++; continue;
      }
      if (l.trim().startsWith("|") && L[i + 1] && /^\s*\|?\s*:?-{2,}/.test(L[i + 1])) {
        const bloco = [];
        while (i < L.length && L[i].trim().startsWith("|")) bloco.push(L[i++]);
        out.push(tabela(bloco)); continue;
      }
      if (/^\s*>/.test(l)) {
        const bloco = [];
        while (i < L.length && /^\s*>/.test(L[i])) bloco.push(L[i++].replace(/^\s*>\s?/, ""));
        out.push(`<blockquote>${inline(bloco.join(" "))}</blockquote>`); continue;
      }
      if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
        const ord = /^\s*\d+\./.test(l);
        const itens = [];
        while (i < L.length && /^\s*([-*]|\d+\.)\s+/.test(L[i])) {
          itens.push(L[i].replace(/^\s*([-*]|\d+\.)\s+/, "").replace(/^\[( |x|~)\]\s*/, ""));
          i++;
          while (i < L.length && /^\s{2,}\S/.test(L[i]) && !/^\s*([-*]|\d+\.)\s+/.test(L[i])) itens[itens.length - 1] += " " + L[i++].trim();
        }
        const tag = ord ? "ol" : "ul";
        out.push(`<${tag}>` + itens.map((t) => `<li>${inline(t)}</li>`).join("") + `</${tag}>`); continue;
      }
      if (/^\s*(---|\*\*\*)\s*$/.test(l)) { out.push("<hr>"); i++; continue; }
      const par = [];
      while (i < L.length && L[i].trim() && !/^(#{1,4}\s|\s*\||\s*>|\s*([-*]|\d+\.)\s+)/.test(L[i])) par.push(L[i++]);
      if (!par.length) { par.push(L[i++]); }
      out.push(`<p>${par.map(inline).join("<br>")}</p>`);
    }
    return out.join("\n");
  }

  // Texto de uma seção "## <nome>" até o próximo "## ".
  function secao(texto, nomes) {
    const L = texto.replace(/\r/g, "").split("\n");
    const ini = L.findIndex((l) => nomes.some((n) => new RegExp("^##\\s+" + n, "i").test(l)));
    if (ini < 0) return "";
    let fim = L.findIndex((l, k) => k > ini && /^##\s/.test(l));
    if (fim < 0) fim = L.length;
    return L.slice(ini + 1, fim).join("\n").trim();
  }

  return { render, secao, esc };
})();
