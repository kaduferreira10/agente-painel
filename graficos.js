// Gráficos SVG simples: uma série por gráfico (sem legenda), linha de 2px, marcadores de 8px,
// grade discreta, cruz + dica ao tocar/passar, tabela de dados logo abaixo.
"use strict";
const Graficos = (() => {
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, at = {}) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
  const dataCurta = (iso) => { const [, m, d] = iso.split("-"); return `${d}/${m}`; };

  function linha(alvo, pontos, { fmt = (v) => String(v), titulo = "" } = {}) {
    alvo.innerHTML = "";
    const pts = pontos.filter((p) => Number.isFinite(p.v));
    if (pts.length < 2) { alvo.innerHTML = '<p class="vazio">Poucos dias de dados para um gráfico ainda.</p>'; return; }
    const W = 340, H = 180, ml = 40, mr = 14, mt = 26, mb = 26;
    const min = Math.min(0, ...pts.map((p) => p.v)), max = Math.max(...pts.map((p) => p.v)) || 1;
    const x = (i) => ml + (i * (W - ml - mr)) / (pts.length - 1);
    const y = (v) => mt + (H - mt - mb) * (1 - (v - min) / (max - min || 1));
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "grafico", role: "img", "aria-label": titulo });
    for (const f of [0, 0.5, 1]) {
      const v = min + (max - min) * f, yy = y(v);
      svg.append(el("line", { x1: ml, x2: W - mr, y1: yy, y2: yy, class: "grade" }));
      const t = el("text", { x: ml - 6, y: yy + 4, class: "eixo", "text-anchor": "end" }); t.textContent = fmt(Math.round(v)); svg.append(t);
    }
    const passo = Math.max(1, Math.ceil(pts.length / 5));
    pts.forEach((p, i) => {
      if (i % passo && i !== pts.length - 1) return;
      const t = el("text", { x: x(i), y: H - 8, class: "eixo", "text-anchor": "middle" }); t.textContent = dataCurta(p.d); svg.append(t);
    });
    svg.append(el("path", { d: pts.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.v)}`).join(" "), class: "serie" }));
    pts.forEach((p, i) => svg.append(el("circle", { cx: x(i), cy: y(p.v), r: 4, class: "marcador" })));
    // rótulo direto só no último ponto
    const u = pts[pts.length - 1];
    const tu = el("text", { x: x(pts.length - 1) - 6, y: y(u.v) - 9, class: "rotulo", "text-anchor": "end" }); tu.textContent = fmt(u.v); svg.append(tu);
    // camada de interação
    const cruz = el("line", { y1: mt, y2: H - mb, class: "cruz", visibility: "hidden" });
    const dica = el("g", { visibility: "hidden" });
    const caixa = el("rect", { rx: 6, class: "dica-caixa", height: 22 });
    const txt = el("text", { class: "dica-texto", y: 15 });
    dica.append(caixa, txt); svg.append(cruz, dica);
    const area = el("rect", { x: ml, y: 0, width: W - ml - mr, height: H, fill: "transparent" });
    const mostrar = (ev) => {
      const r = svg.getBoundingClientRect();
      const px = ((ev.clientX - r.left) / r.width) * W;
      const i = Math.max(0, Math.min(pts.length - 1, Math.round(((px - ml) / (W - ml - mr)) * (pts.length - 1))));
      const p = pts[i];
      cruz.setAttribute("x1", x(i)); cruz.setAttribute("x2", x(i)); cruz.setAttribute("visibility", "visible");
      txt.textContent = `${dataCurta(p.d)}: ${fmt(p.v)}`;
      const w = txt.getComputedTextLength() + 14;
      const dx = Math.min(Math.max(x(i) - w / 2, 2), W - w - 2);
      caixa.setAttribute("width", w); txt.setAttribute("x", 7);
      dica.setAttribute("transform", `translate(${dx},0)`); dica.setAttribute("visibility", "visible");
    };
    area.addEventListener("pointermove", mostrar);
    area.addEventListener("pointerdown", mostrar);
    area.addEventListener("pointerleave", () => { cruz.setAttribute("visibility", "hidden"); dica.setAttribute("visibility", "hidden"); });
    svg.append(area);
    alvo.append(svg);
    const det = document.createElement("details");
    det.innerHTML = "<summary>Ver tabela</summary>" +
      '<div class="tabela-rolagem"><table><thead><tr><th>Dia</th><th>' + MD.esc(titulo) + "</th></tr></thead><tbody>" +
      pts.slice().reverse().map((p) => `<tr><td>${dataCurta(p.d)}</td><td>${MD.esc(fmt(p.v))}</td></tr>`).join("") + "</tbody></table></div>";
    alvo.append(det);
  }

  // Barras horizontais com rótulo direto (uma cor; a identidade vem do texto).
  function barras(alvo, linhas, { fmt = (v) => String(v) } = {}) {
    const max = Math.max(...linhas.map((l) => l.v), 0) || 1;
    alvo.innerHTML = "";
    for (const l of linhas) {
      const linhaEl = document.createElement("div"); linhaEl.className = "barra-linha";
      linhaEl.innerHTML = `<span class="barra-nome">${MD.esc(l.rotulo)}</span><span class="barra-trilho"><span class="barra"></span></span>` +
        `<span class="barra-valor">${MD.esc(fmt(l.v))}</span>`;
      // largura pelo CSSOM (a CSP não permite atributo style no HTML)
      linhaEl.querySelector(".barra").style.width = Math.max(2, (l.v / max) * 100).toFixed(1) + "%";
      alvo.append(linhaEl);
    }
  }

  return { linha, barras };
})();
