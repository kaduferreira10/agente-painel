// Painel do agente de marketing: lê o repositório PRIVADO do agente pela API do GitHub,
// com uma chave (token) que fica salva só neste aparelho. Nenhum dado fica neste repositório.
"use strict";

const API = "https://api.github.com";
const CHAVES = { repo: "agente.repo", token: "agente.token", marca: "agente.marca" };
const REPO_PADRAO = "kaduferreira10/Agente-de-Marketing";
const RAMO = "main";

const $ = (s, r = document) => r.querySelector(s);
const tela = $("#tela");
const esc = MD.esc;

const cfg = {
  get repo() { return localStorage.getItem(CHAVES.repo) || REPO_PADRAO; },
  get token() { return localStorage.getItem(CHAVES.token) || ""; },
  get marca() { return localStorage.getItem(CHAVES.marca) || ""; },
};

// ---------- acesso ao GitHub ----------

class ErroGitHub extends Error {}

async function gh(caminho, { tipo = "json" } = {}) {
  const r = await fetch(API + caminho, {
    headers: {
      Authorization: "Bearer " + cfg.token,
      Accept: tipo === "json" ? "application/vnd.github+json" : "application/vnd.github.raw",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
  });
  if (r.status === 401) throw new ErroGitHub("A chave foi recusada pelo GitHub (expirou ou foi revogada). Gere outra em Ajustes.");
  if (r.status === 403 || r.status === 404) throw new ErroGitHub("Sem acesso ao repositório. Confira o nome do repositório e se a chave tem leitura de conteúdo nele.");
  if (!r.ok) throw new ErroGitHub(`O GitHub respondeu ${r.status}. Tente de novo em instantes.`);
  if (tipo === "texto") return r.text();
  if (tipo === "blob") return r.blob();
  return r.json();
}

const cache = { arvore: null, textos: new Map(), blobs: new Map() };

async function arvore() {
  if (!cache.arvore) {
    const d = await gh(`/repos/${cfg.repo}/git/trees/${RAMO}?recursive=1`);
    cache.arvore = d.tree.filter((t) => t.type === "blob").map((t) => t.path);
  }
  return cache.arvore;
}

async function texto(caminho) {
  if (!cache.textos.has(caminho)) {
    const arv = await arvore();
    if (!arv.includes(caminho)) return "";
    cache.textos.set(caminho, await gh(`/repos/${cfg.repo}/contents/${encodeURI(caminho)}?ref=${RAMO}`, { tipo: "texto" }));
  }
  return cache.textos.get(caminho);
}

async function blobURL(caminho) {
  if (!cache.blobs.has(caminho)) {
    const b = await gh(`/repos/${cfg.repo}/contents/${encodeURI(caminho)}?ref=${RAMO}`, { tipo: "blob" });
    const tipo = caminho.endsWith(".mp4") ? "video/mp4" : caminho.endsWith(".png") ? "image/png" : "image/jpeg";
    const blob = new Blob([b], { type: tipo });
    cache.blobs.set(caminho, { url: URL.createObjectURL(blob), blob });
  }
  return cache.blobs.get(caminho);
}

function limparCache() {
  for (const { url } of cache.blobs.values()) URL.revokeObjectURL(url);
  cache.arvore = null; cache.textos.clear(); cache.blobs.clear();
}

// ---------- utilidades ----------

function csv(txt) {
  const linhas = [];
  let campo = "", linha = [], aspas = false;
  const t = txt.replace(/\r/g, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c === '"' && t[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ",") { linha.push(campo); campo = ""; }
    else if (c === "\n") { linha.push(campo); linhas.push(linha); linha = []; campo = ""; }
    else campo += c;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  const [cab, ...resto] = linhas.filter((l) => l.some((c) => c.trim()));
  if (!cab) return [];
  return resto.map((l) => Object.fromEntries(cab.map((k, j) => [k, l[j] ?? ""])));
}

const num = (v) => (v === "" || v == null ? NaN : Number(v));
const fmtInt = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString("pt-BR") : "—");
const fmtMoeda = (moeda) => (v) => Number.isFinite(v) ? v.toLocaleString("pt-BR", { style: "currency", currency: moeda || "BRL" }) : "—";
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

// "2026-12-19T07:30-06:00" -> {data: Date, texto: "sáb 19/12 · 07:30 (MX) · 10:30 aqui"}
function quando(iso, mercado) {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (!m) return { data: new Date(NaN), texto: iso };
  const data = new Date(iso.length > 10 ? iso : iso + "T12:00");
  const dLocalMercado = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  let t = `${DIAS[dLocalMercado.getUTCDay()]} ${m[3]}/${m[2]}`;
  if (m[4]) {
    t += ` · ${m[4]}:${m[5]} (${mercado})`;
    if (/[+-]\d{2}:?\d{2}|Z$/.test(iso) && !isNaN(data)) {
      t += ` · ${data.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} aqui`;
    }
  }
  return { data, texto: t };
}

const STATUS = {
  planejado: ["Planejado", "neutro"], em_producao: ["Em produção", "neutro"],
  aguardando_aprovacao: ["Esperando você", "atencao"], aprovado: ["Aprovado", "ok"],
  agendado: ["Agendado", "ok"], publicado: ["Publicado", "feito"], cancelado: ["Cancelado", "feito"],
};
const selo = (s) => { const [t, c] = STATUS[s] || [s, "neutro"]; return `<span class="selo selo-${c}">${esc(t)}</span>`; };

function carregando(msg = "Carregando…") { tela.innerHTML = `<p class="carregando">${esc(msg)}</p>`; }
function erro(e) {
  tela.innerHTML = `<div class="cartao erro"><h2>Não deu para carregar</h2><p>${esc(e.message || String(e))}</p>` +
    `<p><button class="botao" id="tentar">Tentar de novo</button></p></div>`;
  $("#tentar").onclick = () => { limparCache(); rotear(); };
}

// ---------- dados da marca ----------

const base = () => `marcas/${cfg.marca}`;

async function marcas() {
  const arv = await arvore();
  return arv.map((p) => p.match(/^marcas\/([a-z0-9][a-z0-9-]*)\/marca\.json$/)).filter(Boolean).map((m) => m[1]).filter((s) => s !== "_modelo");
}

async function calendario() {
  const arv = await arvore();
  // Reels: tem voz se existe <lote>/audio/<ID>_voz.* (convenção do agente)
  const comVoz = (id) => arv.some((p) => p.startsWith(`${base()}/content/`) && p.includes(`/audio/${id}_voz.`));
  return csv(await texto(`${base()}/memory/editorial_calendar.csv`))
    .map((r) => ({ ...r, q: quando(r.planned_datetime, r.market), voz: r.format === "reels" ? comVoz(r.content_id) : null }))
    .sort((a, b) => a.q.data - b.q.data);
}

async function acharPeca(id) {
  const arv = await arvore();
  const md = arv.find((p) => p.startsWith(`${base()}/content/`) && p.split("/").pop().startsWith(id + "_") && p.endsWith(".md"));
  if (!md) return null;
  const pasta = md.slice(0, md.lastIndexOf("/"));
  const midias = arv.filter((p) => p.startsWith(`${pasta}/render/${id}/`) && /\.(jpe?g|png|mp4)$/i.test(p) && !p.split("/").pop().startsWith("_"))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return { md, midias };
}

async function pausada() {
  const arv = await arvore();
  return arv.includes("PAUSADO") || arv.includes(`${base()}/PAUSADO`);
}

// ---------- telas ----------

function linhaPeca(r) {
  const aguardandoConfirmacao = r.status !== "publicado" && lerCheck(r.content_id).postado;
  return `<li><button class="item" data-peca="${esc(r.content_id)}">` +
    `<span class="item-topo"><strong>${esc(r.content_id || r.slot_id)}</strong><span class="selos">${r.voz === null || r.status === "publicado" || r.status === "cancelado" ? "" : r.voz ? '<span class="selo selo-ok">🎙 com voz</span>' : '<span class="selo selo-atencao">sem voz</span>'}${aguardandoConfirmacao ? '<span class="selo selo-neutro">postado ✓ (confirmando)</span>' : selo(r.status)}</span></span>` +
    `<span class="item-sub">${esc(r.q.texto)}</span>` +
    `<span class="item-sub">${esc(r.format)} · ${esc(r.market)}${r.hypothesis_id ? " · testa " + esc(r.hypothesis_id) : ""}</span></button></li>`;
}

function ligarPecas() {
  tela.querySelectorAll("[data-peca]").forEach((b) => (b.onclick = () => (location.hash = "#peca/" + encodeURIComponent(b.dataset.peca))));
}

async function telaInicio() {
  const [cal, rot, pausa, log] = await Promise.all([
    calendario(),
    texto(`${base()}/memory/_rotinas.json`).then((t) => (t ? JSON.parse(t) : {})).catch(() => ({})),
    pausada(),
    texto(`${base()}/memory/decisions_log.md`),
  ]);
  const agora = Date.now() - 6 * 3600e3;
  const esperando = cal.filter((r) => r.status === "aguardando_aprovacao");
  const proximas = cal.filter((r) => ["aprovado", "agendado"].includes(r.status) && r.q.data.getTime() >= agora).slice(0, 5);
  const decisoes = log.split("\n").filter((l) => l.startsWith("- ") && l.includes("aguardando_aprovacao"));
  const nomes = { coleta: "Coleta de números", producao: "Produção de peças", pesquisa: "Pesquisa", semanal: "Relatório semanal", mensal: "Relatório mensal" };
  const rotinas = Object.entries(rot).map(([k, v]) =>
    `<li><span>${esc(nomes[k] || k)}</span><span class="${v.ok ? "ok" : "alerta"}">${v.ok ? "✓" : "⚠"} ${esc(v.quando.replace("T", " ").replace("Z", " UTC"))}</span>` +
    (v.ok ? "" : `<small>${esc(v.detalhe)}</small>`) + "</li>").join("");

  tela.innerHTML =
    (pausa ? '<div class="cartao aviso"><strong>⏸ Agente pausado.</strong> Nada é produzido até você retomar (Ajustes → Controle no GitHub).</div>' : "") +
    `<section class="cartao"><h2>Esperando sua aprovação <span class="contador">${esperando.length}</span></h2>` +
    (esperando.length ? `<ul class="lista">${esperando.map(linhaPeca).join("")}</ul>` : '<p class="vazio">Nada esperando você.</p>') + "</section>" +
    `<section class="cartao"><h2>Próximas postagens</h2>` +
    (proximas.length ? `<ul class="lista">${proximas.map(linhaPeca).join("")}</ul>` : '<p class="vazio">Nenhuma peça aprovada para os próximos dias.</p>') + "</section>" +
    `<section class="cartao"><h2>Decisões pendentes <span class="contador">${decisoes.length}</span></h2>` +
    (decisoes.length ? `<ul class="decisoes">${decisoes.map((d) => { const t = d.slice(2); const curto = t.length > 170 ? t.slice(0, 165).replace(/\s+\S*$/, "") + "…" : t; return `<li>${MD.render(curto).replace(/^<p>|<\/p>$/g, "")}</li>`; }).join("")}</ul>` : '<p class="vazio">Nenhuma.</p>') + "</section>" +
    `<section class="cartao"><h2>Últimas rotinas</h2>${rotinas ? `<ul class="rotinas">${rotinas}</ul>` : '<p class="vazio">Nenhuma rotina registrada.</p>'}</section>`;
  ligarPecas();
}

async function telaCalendario() {
  const cal = await calendario();
  const agora = Date.now() - 6 * 3600e3;
  const futuras = cal.filter((r) => r.q.data.getTime() >= agora || r.status === "aguardando_aprovacao");
  const passadas = cal.filter((r) => !futuras.includes(r)).reverse();
  tela.innerHTML =
    `<section class="cartao"><h2>Próximas</h2>${futuras.length ? `<ul class="lista">${futuras.map(linhaPeca).join("")}</ul>` : '<p class="vazio">Calendário vazio.</p>'}</section>` +
    (passadas.length ? `<section class="cartao"><details><summary><h2>Anteriores (${passadas.length})</h2></summary><ul class="lista">${passadas.map(linhaPeca).join("")}</ul></details></section>` : "");
  ligarPecas();
}

// ---------- checklist de postagem (salvo só neste aparelho) ----------

const chaveCheck = (id) => `agente.check.${cfg.marca}.${id}`;
const lerCheck = (id) => { try { return JSON.parse(localStorage.getItem(chaveCheck(id)) || "{}"); } catch { return {}; } };
const gravarCheck = (id, k, v) => { const c = lerCheck(id); c[k] = v; localStorage.setItem(chaveCheck(id), JSON.stringify(c)); };

function passosPostagem(slot, temVoz) {
  const reels = slot && slot.format === "reels";
  const p = [
    ["midia", reels ? "Baixar o vídeo" : "Baixar as imagens (na ordem 01, 02, 03…)"],
    ["legenda", "Copiar a legenda + hashtags e colar no Instagram"],
  ];
  if (reels && temVoz) p.push(["ia", "Ativar a etiqueta de IA (Configurações avançadas), porque a voz é de IA"]);
  if (slot) p.push(["horario", `Postar perto do horário: ${slot.q.texto}`]);
  p.push(["postado", "Publiquei no Instagram"]);
  return p;
}

async function telaPeca(id) {
  const [cal, achado] = await Promise.all([calendario(), acharPeca(id)]);
  const slot = cal.find((r) => r.content_id === id);
  if (!achado) { tela.innerHTML = `<div class="cartao"><p>Não achei o arquivo da peça ${esc(id)}.</p></div>`; return; }
  const doc = await texto(achado.md);
  const legenda = MD.secao(doc, ["Legenda", "Leyenda", "Caption"]);
  const hashtags = (doc.match(/\|\s*10\.\s*Hashtags\s*\|\s*([^|]+)\|/i) || [])[1]?.trim() || "";
  const paraCopiar = [legenda, hashtags].filter(Boolean).join("\n\n");
  // texto para o gerador de voz: só o 1º parágrafo da seção (a linha "Duração estimada" fica de fora)
  const vozSecao = MD.secao(doc, ["Texto para voz"]);
  const voz = vozSecao.split(/\n\s*\n/)[0].trim();
  const vozDur = (vozSecao.match(/Duração estimada:\s*([^.(\n]+)/) || [])[1]?.trim() || "";
  const controle = `https://github.com/${cfg.repo}/actions/workflows/controle.yml`;
  const publicados = csv(await texto(`${base()}/memory/published_posts.csv`)).filter((r) => r.content_id === id && r.status === "publicado");
  const pub = publicados[0];
  const confirmado = (slot && slot.status === "publicado") || !!pub;
  const passos = passosPostagem(slot, !!slot?.voz);
  const marcados = lerCheck(id);
  const mostrarChecklist = slot && !["cancelado"].includes(slot.status) && slot.status !== "aguardando_aprovacao";
  const quandoPub = pub ? new Date(pub.published_at).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const blocoChecklist = !mostrarChecklist ? "" :
    `<div class="checklist" id="checklist"><h3>Checklist para postar</h3>` +
    (confirmado ?
      `<p class="confirmado">✅ <strong>Publicado</strong>${quandoPub ? ` em ${esc(quandoPub)}` : ""}, confirmado pela coleta.` +
      (pub?.permalink && /^https:\/\/www\.instagram\.com\//.test(pub.permalink) ? ` <a href="${esc(pub.permalink)}" target="_blank" rel="noopener noreferrer">Ver no Instagram</a>` : "") + `</p>` :
      `<ul>${passos.map(([k, t]) => `<li><label><input type="checkbox" data-passo="${k}"${marcados[k] ? " checked" : ""}> ${esc(t)}</label></li>`).join("")}</ul>` +
      `<p class="nota" id="aviso-postado"${marcados.postado ? "" : " hidden"}>Marcado como postado neste aparelho. A coleta confirma sozinha na manhã seguinte (ela reconhece o post pela legenda).</p>`) +
    `</div>`;

  tela.innerHTML =
    `<p><a href="#calendario" class="voltar">← Calendário</a></p>` +
    `<section class="cartao"><h2>${esc(id)} ${slot ? selo(slot.status) : ""}</h2>` +
    (slot ? `<p class="item-sub">${esc(slot.q.texto)} · ${esc(slot.format)} · ${esc(slot.market)}</p>` : "") +
    (slot && slot.voz === false && !["publicado", "cancelado"].includes(slot.status) ?
      '<div class="cartao-interno"><strong>Este Reels ainda não tem voz.</strong> Toque em <em>Copiar texto para voz</em>, gere o áudio e mande para o Claude sincronizar. Sem voz, o agente não publica.</div>' : "") +
    `<div class="midias" id="midias">${achado.midias.length ? '<p class="carregando">Carregando imagens…</p>' : '<p class="vazio">Sem imagens renderizadas.</p>'}</div>` +
    `<div class="acoes">` +
    (achado.midias.length ? `<button class="botao" id="compartilhar">Salvar / compartilhar mídia</button>` : "") +
    (paraCopiar ? `<button class="botao secundario" id="copiar">Copiar legenda + hashtags</button>` : "") +
    (voz ? `<button class="botao secundario" id="copiar-voz">Copiar texto para voz</button>` : "") +
    `</div>` +
    blocoChecklist +
    (slot && slot.status === "aguardando_aprovacao" ?
      `<div class="cartao-interno"><p><strong>Para aprovar ou rejeitar:</strong> abra o Controle no GitHub → <em>Run workflow</em> → ação <code>aprovar</code> (ou <code>rejeitar</code> com o motivo), marca <code>${esc(cfg.marca)}</code>, peça <code>${esc(id)}</code>.</p>` +
      `<p><a class="botao" href="${esc(controle)}" target="_blank" rel="noopener noreferrer">Abrir o Controle no GitHub</a></p></div>` : "") +
    (voz ? `<h3>Texto para voz${vozDur ? ` <small>(${esc(vozDur)})</small>` : ""}</h3><pre class="legenda">${esc(voz)}</pre>` : "") +
    (legenda ? `<h3>Legenda</h3><pre class="legenda">${esc(paraCopiar)}</pre>` : "") +
    `</section>` +
    `<section class="cartao"><details><summary><h2>Peça completa (briefing e revisão)</h2></summary><div class="md">${MD.render(doc)}</div></details></section>`;

  const marcar = (k) => { gravarCheck(id, k, true); const cb = tela.querySelector(`[data-passo="${k}"]`); if (cb) cb.checked = true; };
  tela.querySelectorAll("[data-passo]").forEach((cb) => (cb.onchange = () => {
    gravarCheck(id, cb.dataset.passo, cb.checked);
    if (cb.dataset.passo === "postado") $("#aviso-postado").hidden = !cb.checked;
  }));
  if (voz) $("#copiar-voz").onclick = async () => {
    try { await navigator.clipboard.writeText(voz); $("#copiar-voz").textContent = "Copiado ✓"; }
    catch { $("#copiar-voz").textContent = "Não deu: selecione o texto abaixo"; }
  };
  if (paraCopiar) $("#copiar").onclick = async () => {
    try { await navigator.clipboard.writeText(paraCopiar); $("#copiar").textContent = "Copiado ✓"; marcar("legenda"); }
    catch { $("#copiar").textContent = "Não deu: selecione o texto abaixo"; }
  };

  if (!achado.midias.length) return;
  const caixa = $("#midias");
  try {
    const itens = await Promise.all(achado.midias.map(async (p) => ({ p, ...(await blobURL(p)) })));
    caixa.innerHTML = "";
    for (const it of itens) {
      const nome = it.p.split("/").pop();
      const fig = document.createElement("figure");
      if (nome.endsWith(".mp4")) {
        const v = document.createElement("video"); v.src = it.url; v.controls = true; v.playsInline = true; v.preload = "metadata"; fig.append(v);
      } else {
        const img = document.createElement("img"); img.src = it.url; img.alt = `${id} ${nome}`; img.loading = "lazy"; fig.append(img);
      }
      const cap = document.createElement("figcaption");
      const a = document.createElement("a"); a.href = it.url; a.download = `${id}_${nome}`; a.textContent = `${nome} ↓`; a.addEventListener("click", () => marcar("midia"));
      cap.append(a); fig.append(cap); caixa.append(fig);
    }
    $("#compartilhar").onclick = async () => {
      const arquivos = itens.map((it) => new File([it.blob], `${id}_${it.p.split("/").pop()}`, { type: it.blob.type }));
      if (navigator.canShare && navigator.canShare({ files: arquivos })) {
        try { await navigator.share({ files: arquivos }); marcar("midia"); } catch (e) { if (e.name !== "AbortError") alert("Não deu para compartilhar: " + e.message); }
      } else {
        alert("Este navegador não compartilha arquivos. Toque no nome de cada arquivo (↓) para baixar, ou segure a imagem para salvar.");
      }
    };
  } catch (e) { caixa.innerHTML = `<p class="alerta">${esc(e.message)}</p>`; }
}

async function telaNumeros() {
  const [conta, ads] = await Promise.all([
    texto(`${base()}/memory/account_metrics.csv`).then(csv),
    texto(`${base()}/memory/ads_metrics.csv`).then(csv),
  ]);
  conta.sort((a, b) => a.date.localeCompare(b.date));
  const ult = conta.slice(-30);
  const u = ult[ult.length - 1];
  const sete = ult.length > 7 ? ult[ult.length - 8] : ult[0];
  const dif = u && sete && sete !== u ? num(u.followers) - num(sete.followers) : NaN;
  const diasDif = u && sete ? Math.round((new Date(u.date) - new Date(sete.date)) / 864e5) : 0;
  const somaN = (rows, k) => rows.reduce((s, r) => s + (num(r[k]) || 0), 0);
  const ult7 = ult.slice(-7);

  // anúncios: últimos 7 dias com dados, por país
  const diasAds = [...new Set(ads.map((r) => r.date))].sort().slice(-7);
  const ads7 = ads.filter((r) => diasAds.includes(r.date));
  const moeda = ads7[0]?.currency || "BRL";
  const paises = [...new Set(ads7.map((r) => r.country))];
  const porPais = paises.map((c) => {
    const rs = ads7.filter((r) => r.country === c);
    const o = { pais: c };
    for (const k of ["spend", "link_clicks", "landing_page_views", "checkouts", "purchases", "revenue"]) o[k] = somaN(rs, k);
    return o;
  }).sort((a, b) => b.spend - a.spend);
  const tot = Object.fromEntries(["spend", "link_clicks", "landing_page_views", "checkouts", "purchases", "revenue"].map((k) => [k, porPais.reduce((s, p) => s + p[k], 0)]));
  const periodo = diasAds.length ? `${diasAds[0].slice(8)}/${diasAds[0].slice(5, 7)} a ${diasAds.at(-1).slice(8)}/${diasAds.at(-1).slice(5, 7)}` : "";

  tela.innerHTML =
    `<section class="cartao"><h2>Conta</h2>` +
    (u ? `<div class="destaques">` +
      `<div class="destaque"><span class="destaque-num">${fmtInt(num(u.followers))}</span><span class="destaque-rot">seguidores${Number.isFinite(dif) ? ` · ${dif >= 0 ? "+" : ""}${fmtInt(dif)} em ${diasDif} dia${diasDif === 1 ? "" : "s"}` : ""}</span></div>` +
      `<div class="destaque"><span class="destaque-num">${fmtInt(somaN(ult7, "reach"))}</span><span class="destaque-rot">alcance somado, últimos ${ult7.length} dias</span></div>` +
      `<div class="destaque"><span class="destaque-num">${fmtInt(somaN(ult7, "total_interactions"))}</span><span class="destaque-rot">interações, últimos ${ult7.length} dias</span></div>` +
      `<div class="destaque"><span class="destaque-num">${fmtInt(somaN(ult7, "profile_links_taps"))}</span><span class="destaque-rot">toques no link do perfil</span></div>` +
      `</div><p class="nota">Último dia coletado: ${esc(u.date.slice(8))}/${esc(u.date.slice(5, 7))}. A coleta roda todo dia de manhã.</p>`
      : '<p class="vazio">Ainda sem coleta.</p>') +
    `<h3>Alcance por dia</h3><div id="g-alcance"></div>` +
    `<h3>Seguidores</h3><div id="g-seguidores"></div></section>` +
    `<section class="cartao"><h2>Anúncios${periodo ? ` <small>${esc(periodo)}</small>` : ""}</h2>` +
    (porPais.length ?
      `<div class="destaques">` +
      `<div class="destaque"><span class="destaque-num">${fmtMoeda(moeda)(tot.spend)}</span><span class="destaque-rot">gasto</span></div>` +
      `<div class="destaque"><span class="destaque-num">${fmtInt(tot.checkouts)}</span><span class="destaque-rot">checkouts iniciados</span></div>` +
      `<div class="destaque"><span class="destaque-num">${fmtInt(tot.purchases)}</span><span class="destaque-rot">compras</span></div>` +
      `<div class="destaque"><span class="destaque-num">${tot.spend && tot.purchases ? fmtMoeda(moeda)(tot.spend / tot.purchases) : "—"}</span><span class="destaque-rot">custo por compra</span></div>` +
      `</div><h3>Gasto por país</h3><div id="g-paises"></div>` +
      `<div class="tabela-rolagem"><table><thead><tr><th>País</th><th>Gasto</th><th>Cliques</th><th>Visitas à página</th><th>Checkouts</th><th>Compras</th></tr></thead><tbody>` +
      porPais.map((p) => `<tr><td>${esc(p.pais)}</td><td>${fmtMoeda(moeda)(p.spend)}</td><td>${fmtInt(p.link_clicks)}</td><td>${fmtInt(p.landing_page_views)}</td><td>${fmtInt(p.checkouts)}</td><td>${fmtInt(p.purchases)}</td></tr>`).join("") +
      `</tbody></table></div><p class="nota">Somente leitura: o agente não mexe nas campanhas.</p>`
      : '<p class="vazio">Sem gasto registrado nos últimos dias.</p>') + "</section>";

  Graficos.linha($("#g-alcance"), ult.map((r) => ({ d: r.date, v: num(r.reach) })), { fmt: fmtInt, titulo: "Alcance" });
  Graficos.linha($("#g-seguidores"), ult.map((r) => ({ d: r.date, v: num(r.followers) })), { fmt: fmtInt, titulo: "Seguidores" });
  if (porPais.length) Graficos.barras($("#g-paises"), porPais.map((p) => ({ rotulo: p.pais, v: p.spend })), { fmt: fmtMoeda(moeda) });
}

async function telaRelatorios() {
  const arv = await arvore();
  const rel = arv.filter((p) => p.startsWith(`${base()}/reports/`) && p.endsWith(".md")).sort().reverse();
  const grupo = (tipo, nome) => {
    const l = rel.filter((p) => p.includes(`/reports/${tipo}/`));
    return `<section class="cartao"><h2>${nome}</h2>` + (l.length ?
      `<ul class="lista">${l.map((p) => `<li><button class="item" data-rel="${esc(p)}"><strong>${esc(p.split("/").pop().replace(".md", ""))}</strong></button></li>`).join("")}</ul>` :
      '<p class="vazio">Nenhum ainda.</p>') + "</section>";
  };
  tela.innerHTML = grupo("weekly", "Semanais") + grupo("monthly", "Mensais") +
    '<p class="nota">O semanal sai toda segunda; o mensal, no dia 1.</p>';
  tela.querySelectorAll("[data-rel]").forEach((b) => (b.onclick = () => (location.hash = "#relatorio/" + encodeURIComponent(b.dataset.rel))));
}

async function telaRelatorio(caminho) {
  if (!caminho.startsWith(`${base()}/reports/`)) { location.hash = "#relatorios"; return; }
  const doc = await texto(caminho);
  tela.innerHTML = `<p><a href="#relatorios" class="voltar">← Relatórios</a></p><article class="cartao md">${MD.render(doc)}</article>`;
}

function telaAjustes(msg = "") {
  const temToken = !!cfg.token;
  tela.innerHTML =
    (msg ? `<div class="cartao aviso">${esc(msg)}</div>` : "") +
    `<section class="cartao"><h2>Conexão com o GitHub</h2>
    <form id="form-ajustes" autocomplete="off">
      <label>Repositório do agente<input name="repo" value="${esc(cfg.repo)}" spellcheck="false" autocapitalize="off" required pattern="[A-Za-z0-9_.\\-]+/[A-Za-z0-9_.\\-]+"></label>
      <label>Chave de acesso (token)<input name="token" type="password" placeholder="${temToken ? "•••••• (salva neste aparelho)" : "github_pat_…"}" spellcheck="false" autocapitalize="off"></label>
      <button class="botao" type="submit">Salvar e testar</button>
    </form>
    <p class="nota">A chave fica salva só neste aparelho e vai só para o GitHub. Use uma chave <strong>fine-grained</strong>, apenas para o repositório do agente, com <strong>Contents: Read-only</strong>.</p>
    ${temToken ? '<p><button class="botao secundario" id="sair">Apagar a chave deste aparelho</button></p>' : ""}</section>` +
    `<section class="cartao"><h2>Controle</h2><p>Pausar, retomar, aprovar ou rejeitar peças é feito no GitHub (Actions → Controle do agente → Run workflow).</p>
    <p><a class="botao secundario" href="https://github.com/${esc(cfg.repo)}/actions/workflows/controle.yml" target="_blank" rel="noopener noreferrer">Abrir o Controle no GitHub</a></p></section>`;
  $("#form-ajustes").onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    localStorage.setItem(CHAVES.repo, String(f.get("repo")).trim());
    const t = String(f.get("token")).trim();
    if (t) localStorage.setItem(CHAVES.token, t);
    limparCache();
    try {
      const ms = await marcas();
      if (!ms.length) throw new ErroGitHub("Conectou, mas não achei nenhuma marca em marcas/.");
      if (!ms.includes(cfg.marca)) localStorage.setItem(CHAVES.marca, ms[0]);
      await iniciar();
      location.hash = "#inicio";
    } catch (e) { telaAjustes(e.message); }
  };
  const sair = $("#sair");
  if (sair) sair.onclick = () => { localStorage.removeItem(CHAVES.token); limparCache(); iniciar(); };
}

// ---------- navegação ----------

const ROTAS = { inicio: telaInicio, calendario: telaCalendario, numeros: telaNumeros, relatorios: telaRelatorios };

async function rotear() {
  const [aba, arg] = location.hash.replace(/^#/, "").split("/");
  const atual = aba === "peca" ? "calendario" : aba === "relatorio" ? "relatorios" : (aba || "inicio");
  document.querySelectorAll("#abas button").forEach((b) => {
    if (b.dataset.aba === atual) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  if (!cfg.token || aba === "ajustes") { telaAjustes(); return; }
  carregando();
  try {
    if (aba === "peca") await telaPeca(decodeURIComponent(arg || ""));
    else if (aba === "relatorio") await telaRelatorio(decodeURIComponent(arg || ""));
    else await (ROTAS[aba] || telaInicio)();
    $("#estado").textContent = `Atualizado às ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
  } catch (e) { erro(e); }
  tela.focus({ preventScroll: true });
}

async function iniciar() {
  const sel = $("#marca");
  if (!cfg.token) { $("#abas").hidden = true; sel.hidden = true; telaAjustes("Para começar, cole a chave de acesso do GitHub."); return; }
  $("#abas").hidden = false;
  try {
    const ms = await marcas();
    if (!ms.includes(cfg.marca) && ms.length) localStorage.setItem(CHAVES.marca, ms[0]);
    sel.innerHTML = ms.map((m) => `<option value="${esc(m)}"${m === cfg.marca ? " selected" : ""}>${esc(m)}</option>`).join("");
    sel.hidden = ms.length < 2;
    $("#titulo").textContent = ms.length < 2 ? cfg.marca : "Agente";
  } catch (e) { erro(e); return; }
  rotear();
}

$("#marca").onchange = (ev) => { localStorage.setItem(CHAVES.marca, ev.target.value); limparCache(); location.hash = "#inicio"; rotear(); };
$("#atualizar").onclick = () => { limparCache(); rotear(); };
document.querySelectorAll("#abas button").forEach((b) => (b.onclick = () => { location.hash = "#" + b.dataset.aba; }));
window.addEventListener("hashchange", rotear);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
iniciar();
