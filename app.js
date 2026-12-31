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

// Dispara uma rotina do agente (workflow_dispatch). Exige a permissão "Actions: Read and write" na chave.
async function disparar(arquivo, inputs) {
  const r = await fetch(`${API}/repos/${cfg.repo}/actions/workflows/${arquivo}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + cfg.token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ref: RAMO, inputs }),
  });
  if (r.status === 204) return;
  if (r.status === 401) throw new ErroGitHub("A chave foi recusada pelo GitHub (expirou ou foi revogada). Gere outra em Ajustes.");
  if (r.status === 403 || r.status === 404) throw new ErroGitHub("A chave não tem permissão para acionar o agente. No GitHub, edite a chave e acrescente “Actions: Read and write” (veja Ajustes).");
  if (r.status === 422) throw new ErroGitHub("O GitHub não aceitou o pedido (a rotina pode ainda não existir no ramo main). Tente de novo depois do merge.");
  throw new ErroGitHub(`O GitHub respondeu ${r.status}. Tente de novo em instantes.`);
}
const linkAcoes = (arquivo) => `https://github.com/${cfg.repo}/actions/workflows/${arquivo}`;

// registro (só neste aparelho) do último pedido enviado por peça, para mostrar "em andamento"
const chaveEnvio = (id) => `agente.envio.${cfg.marca}.${id}`;
const lerEnvio = (id) => { try { return JSON.parse(localStorage.getItem(chaveEnvio(id)) || "null"); } catch { return null; } };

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
  revisar_texto: ["Revisar texto", "atencao"], aguardando_aprovacao: ["Para aprovar", "atencao"], aprovado: ["Aprovado", "ok"],
  agendado: ["Agendado", "ok"], publicado: ["Publicado", "feito"], cancelado: ["Cancelado", "feito"],
};
// Destino pelo ID: "AD-MX-01" é criativo de anúncio (o proprietário sobe no Gerenciador); "MX-01" é post do feed.
const ehAnuncio = (id) => /^AD-/i.test(id || "");
const seloDestino = (id) => ehAnuncio(id) ? '<span class="selo selo-anuncio">📣 Anúncio</span>' : '<span class="selo selo-feed">Feed</span>';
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

// marca.json: nome da página e tipo. Página com "video3d" recebe o vídeo pronto, sem etapa de texto.
async function info(slug = cfg.marca) {
  const c = await texto(`marcas/${slug}/marca.json`).then((t) => (t ? JSON.parse(t) : {})).catch(() => ({}));
  return { ...c, slug, nome: c.nome || slug, video: c.video3d != null };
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
  // vídeo ainda só no cronograma: mostra o tema (primeira parte das notas), sem tela própria
  if (r.status === "planejado" && !r.content_id) return `<li><div class="item planejado"><span class="item-topo"><strong>${esc((r.notes || r.slot_id).split(" | ")[0].replace(/^I\d+ · /, ""))}</strong>${selo(r.status)}</span><span class="item-sub">${esc(r.q.texto)}</span></div></li>`;
  const aguardandoConfirmacao = r.status !== "publicado" && lerCheck(r.content_id).postado;
  return `<li><button class="item" data-peca="${esc(r.content_id)}">` +
    `<span class="item-topo"><strong>${esc(r.content_id || r.slot_id)}</strong><span class="selos">${seloDestino(r.content_id)}${r.voz === null || r.status === "publicado" || r.status === "cancelado" ? "" : r.voz ? '<span class="selo selo-ok">🎙 com voz</span>' : '<span class="selo selo-atencao">sem voz</span>'}${aguardandoConfirmacao ? '<span class="selo selo-neutro">postado ✓ (confirmando)</span>' : selo(r.status)}</span></span>` +
    `<span class="item-sub">${esc(r.q.texto)}</span>` +
    `<span class="item-sub">${esc(r.format)} · ${esc(r.market)}${r.hypothesis_id ? " · testa " + esc(r.hypothesis_id) : ""}</span></button></li>`;
}

function ligarPecas() {
  tela.querySelectorAll("[data-peca]").forEach((b) => (b.onclick = () => (location.hash = "#peca/" + encodeURIComponent(b.dataset.peca))));
}

async function telaInicio() {
  const [mk, ideias, cal, rot, pausa, log] = await Promise.all([
    info(),
    texto(`${base()}/memory/content_ideas.csv`).then(csv),
    calendario(),
    texto(`${base()}/memory/_rotinas.json`).then((t) => (t ? JSON.parse(t) : {})).catch(() => ({})),
    pausada(),
    texto(`${base()}/memory/decisions_log.md`),
  ]);
  const agora = Date.now() - 6 * 3600e3;
  const textos = cal.filter((r) => r.status === "revisar_texto");
  const esperando = cal.filter((r) => r.status === "aguardando_aprovacao");
  const proximas = cal.filter((r) => !ehAnuncio(r.content_id) && ["aprovado", "agendado"].includes(r.status) && r.q.data.getTime() >= agora).slice(0, 5);
  const anunciosProntos = cal.filter((r) => ehAnuncio(r.content_id) && r.status === "aprovado" && !lerCheck(r.content_id).postado);
  const decisoes = log.split("\n").filter((l) => l.startsWith("- ") && l.includes("aguardando_aprovacao"));
  const fazendo = mk.video ? cal.filter((r) => r.status === "em_producao") : [];
  const planejados = mk.cronograma ? cal.filter((r) => r.status === "planejado").slice(0, 4) : [];
  const nomes = { video: "Vídeo", postagem: "Postagem no TikTok", coleta: "Coleta de números", producao: "Produção de peças", pesquisa: "Pesquisa", semanal: "Relatório semanal", mensal: "Relatório mensal" };
  const rotinas = Object.entries(rot).map(([k, v]) =>
    `<li><span>${esc(nomes[k] || k)}</span><span class="${v.ok ? "ok" : "alerta"}">${v.ok ? "✓" : "⚠"} ${esc(v.quando.replace("T", " ").replace("Z", " UTC"))}</span>` +
    (v.ok ? "" : `<small>${esc(v.detalhe)}</small>`) + "</li>").join("");

  tela.innerHTML =
    (pausa ? '<div class="cartao aviso"><strong>⏸ Agente pausado.</strong> Nada é produzido até você retomar (Ajustes → Controle no GitHub).</div>' : "") +
    (mk.video ?
      `<section class="cartao"><h2>${esc(mk.nome)}</h2><p>Você escolhe a ideia; o agente cria tudo e entrega o vídeo pronto.</p>` +
      `<p><a class="botao" href="#ideias">💡 Ideias <span class="contador">${ideias.filter((i) => i.status === "nova").length}</span></a> <a class="botao secundario" href="#pedir">+ Criar vídeo agora</a></p>` +
      (fazendo.length ? `<h3>Ainda sem vídeo</h3><ul class="lista">${fazendo.map(linhaPeca).join("")}</ul>` : "") + `</section>` :
      `<section class="cartao"><h2>Textos para revisar <span class="contador">${textos.length}</span></h2>` +
      (textos.length ? `<ul class="lista">${textos.map(linhaPeca).join("")}</ul>` : '<p class="vazio">Nenhuma proposta de texto esperando você.</p>') +
      `<p><a class="botao secundario" href="#pedir">+ Pedir uma peça</a></p></section>`) +
    `<section class="cartao"><h2>${mk.video ? "Vídeos prontos para aprovar" : "Visual para aprovar"} <span class="contador">${esperando.length}</span></h2>` +
    (esperando.length ? `<ul class="lista">${esperando.map(linhaPeca).join("")}</ul>` : '<p class="vazio">Nada esperando você.</p>') + "</section>" +
    `<section class="cartao"><h2>Próximas postagens no feed</h2>` +
    (proximas.length ? `<ul class="lista">${proximas.map(linhaPeca).join("")}</ul>` : '<p class="vazio">Nenhum post aprovado para os próximos dias.</p>') + "</section>" +
    (planejados.length ? `<section class="cartao"><h2>Próximos vídeos do cronograma</h2><ul class="lista">${planejados.map(linhaPeca).join("")}</ul><p class="nota">O agente faz cada um até 2 dias antes. Com 2 vídeos esperando sua aprovação, ele para e espera você.</p></section>` : "") +
    (anunciosProntos.length ? `<section class="cartao"><h2>Criativos prontos para subir no anúncio <span class="contador">${anunciosProntos.length}</span></h2><ul class="lista">${anunciosProntos.map(linhaPeca).join("")}</ul></section>` : "") +
    `<section class="cartao"><h2>Decisões pendentes <span class="contador">${decisoes.length}</span></h2>` +
    (decisoes.length ? `<ul class="decisoes">${decisoes.map((d) => { const t = d.slice(2); const curto = t.length > 170 ? t.slice(0, 165).replace(/\s+\S*$/, "") + "…" : t; return `<li>${MD.render(curto).replace(/^<p>|<\/p>$/g, "")}</li>`; }).join("")}</ul>` : '<p class="vazio">Nenhuma.</p>') + "</section>" +
    `<section class="cartao"><h2>Últimas rotinas</h2>${rotinas ? `<ul class="rotinas">${rotinas}</ul>` : '<p class="vazio">Nenhuma rotina registrada.</p>'}</section>`;
  ligarPecas();
}

async function telaCalendario() {
  const cal = await calendario();
  const agora = Date.now() - 6 * 3600e3;
  const anuncios = cal.filter((r) => ehAnuncio(r.content_id) && r.status !== "cancelado").reverse();
  const feed = cal.filter((r) => !ehAnuncio(r.content_id));
  const futuras = feed.filter((r) => r.q.data.getTime() >= agora || ["revisar_texto", "aguardando_aprovacao"].includes(r.status));
  const passadas = cal.filter((r) => !futuras.includes(r) && !anuncios.includes(r)).reverse();
  tela.innerHTML =
    `<section class="cartao"><h2>Posts do feed</h2>${futuras.length ? `<ul class="lista">${futuras.map(linhaPeca).join("")}</ul>` : '<p class="vazio">Nenhum post programado.</p>'}</section>` +
    `<section class="cartao"><h2>Criativos para anúncio</h2>${anuncios.length ? `<ul class="lista">${anuncios.map(linhaPeca).join("")}</ul>` : '<p class="vazio">Nenhum ainda. Peça um em Início → “+ Pedir uma peça” → Criativo para anúncio.</p>'}<p class="nota">Você sobe no Gerenciador de Anúncios; o agente nunca publica anúncio.</p></section>` +
    (passadas.length ? `<section class="cartao"><details><summary><h2>Anteriores (${passadas.length})</h2></summary><ul class="lista">${passadas.map(linhaPeca).join("")}</ul></details></section>` : "");
  ligarPecas();
}

// ---------- checklist de postagem (salvo só neste aparelho) ----------

const chaveCheck = (id) => `agente.check.${cfg.marca}.${id}`;
const lerCheck = (id) => { try { return JSON.parse(localStorage.getItem(chaveCheck(id)) || "{}"); } catch { return {}; } };
const gravarCheck = (id, k, v) => { const c = lerCheck(id); c[k] = v; localStorage.setItem(chaveCheck(id), JSON.stringify(c)); };

function passosPostagem(slot, temVoz, rede = "Instagram") {
  const reels = slot && slot.format === "reels";
  if (slot && ehAnuncio(slot.content_id)) {
    const p = [
      ["midia", reels ? "Baixar o vídeo" : "Baixar as imagens"],
      ["legenda", "Copiar os textos do anúncio (texto principal, título, botão e destino)"],
      ["nome", `Dar ao anúncio um nome que comece com ${slot.content_id}, para o agente ligar os resultados`],
    ];
    if (reels && temVoz) p.push(["ia", "Marcar que o anúncio usa IA, se o Gerenciador pedir (a voz é de IA)"]);
    p.push(["postado", "Subi no Gerenciador de Anúncios"]);
    return p;
  }
  const p = [
    ["midia", reels ? "Baixar o vídeo" : "Baixar as imagens (na ordem 01, 02, 03…)"],
    ["legenda", `Copiar a legenda + hashtags e colar no ${rede}`],
  ];
  if (reels && temVoz) p.push(["ia", rede === "TikTok" ? "Ativar “Conteúdo gerado por IA” (em Mais opções)" : "Ativar a etiqueta de IA (Configurações avançadas), porque a voz é de IA"]);
  if (slot) p.push(["horario", `Postar perto do horário: ${slot.q.texto}`]);
  p.push(["postado", `Publiquei no ${rede}`]);
  return p;
}

// seção "## Título" do markdown, com o título exato (para editar e devolver igual)
function secaoCompleta(doc, nomes) {
  const L = doc.replace(/\r/g, "").split("\n");
  const ini = L.findIndex((l) => nomes.some((n) => new RegExp("^##\\s+" + n, "i").test(l)));
  if (ini < 0) return null;
  let fim = L.findIndex((l, k) => k > ini && /^##\s/.test(l));
  if (fim < 0) fim = L.length;
  return { titulo: L[ini].replace(/^##\s+/, "").trim(), corpo: L.slice(ini + 1, fim).join("\n").trim() };
}

// "## Tradução para revisão (PT)": tradução que o agente faz para o proprietário (não é publicada)
function traducao(doc) {
  const t = secaoCompleta(doc, ["Tradução para revisão"]);
  if (!t) return null;
  const notas = [], partes = [];
  let atual = null;
  for (const l of t.corpo.split("\n")) {
    const m = l.match(/^###\s+(.+)$/);
    if (m) { atual = { titulo: m[1].trim(), linhas: [] }; partes.push(atual); continue; }
    const n = l.match(/^_Notas de idioma:?_?\s*:?\s*(.*?)_?$/i);
    if (n) { notas.push(n[1].replace(/^:\s*/, "")); continue; }
    if (atual) atual.linhas.push(l);
  }
  const secoes = partes.map((p) => ({ titulo: p.titulo, corpo: p.linhas.join("\n").trim() })).filter((p) => p.corpo);
  return secoes.length ? { secoes, notas: notas.join(" ") } : null;
}

const SECOES_EDITAVEIS = [
  ["Roteiro", "Slides", "Telas", "Pantallas", "Screens"],
  ["Texto para voz"],
  ["Textos do anúncio"],
  ["Legenda", "Leyenda", "Caption"],
];

// refazer um vídeo 3D demora bem mais do que as outras ações
const tempoEspera = (oque) => ["mudanças no vídeo", "gerar o vídeo"].includes(oque) ? "Pode levar até 1 hora; depois toque em ↻." : "O agente leva de 2 a 10 minutos; depois toque em ↻.";

function blocoRevisao(slot, doc, controle, video) {
  const envio = lerEnvio(slot.content_id);
  const tempo = tempoEspera(video && envio?.oque);
  const recente = envio && Date.now() - envio.em < 30 * 60e3;
  // evita aprovar duas vezes enquanto o agente trabalha (15 min; depois disso o botão volta)
  const travado = (oque) => envio && envio.oque === oque && Date.now() - envio.em < 15 * 60e3;
  const aviso = recente ?
    `<p class="enviado" id="enviado">⏳ Você enviou “${esc(envio.oque)}” às ${new Date(envio.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}. ` +
    `${tempo} <a href="${esc(linkAcoes(envio.arquivo))}" target="_blank" rel="noopener noreferrer">Acompanhar no GitHub</a></p>` :
    '<p class="enviado" id="enviado" hidden></p>';
  if (video) {
    const pronto = slot.status === "aguardando_aprovacao";
    return `<div class="revisao" id="revisao"><h3>${pronto ? "O vídeo está pronto" : "O vídeo ainda não ficou pronto"}</h3>` +
      `<p class="nota">${pronto ? "Assista com som. Se gostou, aprove; se quer mudar algo, diga com suas palavras." : "Se o agente ainda está trabalhando, espere. Se faz mais de uma hora, algo falhou: toque em “Tentar de novo”. O roteiro já está salvo."}</p>` + aviso +
      `<div class="acoes">` + (pronto ? `<button class="botao" data-acao="aprovar"${travado("aprovar vídeo") ? " disabled" : ""}>${travado("aprovar vídeo") ? "Aprovação enviada ✓" : "Aprovar vídeo"}</button>` : `<button class="botao" data-acao="gerar">Tentar de novo</button>`) +
      `<button class="botao secundario" data-acao="abrir-sugerir">Pedir mudanças</button>` +
      (pronto ? `<button class="botao secundario" data-acao="abrir-rejeitar">Rejeitar</button>` : "") + `</div>` +
      `<form class="form-revisao" id="f-sugerir" hidden><label>O que você quer mudar?<textarea name="texto" rows="4" required maxlength="4000" placeholder="Ex.: a casa podia ter piscina; explicar melhor a conta no fim"></textarea></label>` +
      `<p class="nota">O agente refaz o vídeo e ele volta para cá. Se a fala mudar, usa créditos de voz do ElevenLabs.</p>` +
      `<button class="botao" type="submit">Enviar mudanças</button></form>` + (pronto ? formRejeitar() : "") + `</div>`;
  }
  if (slot.status === "aguardando_aprovacao") {
    return `<div class="revisao" id="revisao"><h3>Aprovar o visual</h3>` +
      `<p class="nota">O texto já foi aprovado por você e as imagens foram geradas. Confira as imagens acima.</p>` + aviso +
      `<div class="acoes"><button class="botao" data-acao="aprovar"${travado("aprovar visual") ? " disabled" : ""}>${travado("aprovar visual") ? "Aprovação enviada ✓" : "Aprovar visual"}</button>` +
      `<button class="botao secundario" data-acao="abrir-rejeitar">Rejeitar</button></div>` +
      formRejeitar() + `</div>`;
  }
  const tr = traducao(doc);
  const secoes = tr ? tr.secoes.map((x) => ({ titulo: `${x.titulo} (PT)`, corpo: x.corpo })) : SECOES_EDITAVEIS.map((n) => secaoCompleta(doc, n)).filter(Boolean);
  return `<div class="revisao" id="revisao"><h3>Sua revisão do texto</h3>` +
    `<p class="nota">Esta é uma proposta: nada foi gerado nem publicado. Leia a ideia, as telas, a legenda e a revisão do crítico abaixo. As imagens só são geradas depois que você aprovar o texto.</p>` + aviso +
    `<div class="acoes"><button class="botao" data-acao="aprovar-texto"${travado("aprovar texto") ? " disabled" : ""}>${travado("aprovar texto") ? "Aprovação enviada ✓" : "Aprovar texto"}</button>` +
    `<button class="botao secundario" data-acao="abrir-sugerir">Sugerir mudanças</button>` +
    `<button class="botao secundario" data-acao="abrir-editar">Editar o texto</button>` +
    `<button class="botao secundario" data-acao="abrir-rejeitar">Rejeitar</button></div>` +
    `<form class="form-revisao" id="f-sugerir" hidden><label>O que você quer mudar?<textarea name="texto" rows="4" required maxlength="4000" placeholder="Escreva em português. Ex.: hook mais curto; trocar a receita da tela 3; legenda sem emoji"></textarea></label>` +
    `<p class="nota">O agente reescreve seguindo suas sugestões, o crítico revisa de novo e a peça volta para você.</p>` +
    `<button class="botao" type="submit">Enviar sugestões</button></form>` +
    `<form class="form-revisao" id="f-editar" hidden>` +
    secoes.map((s, i) => `<label>${esc(s.titulo)}<textarea name="s${i}" data-titulo="${esc(s.titulo)}" rows="${Math.min(14, Math.max(4, s.corpo.split("\n").length + 2))}">${esc(s.corpo)}</textarea></label>`).join("") +
    (tr ? `<p class="nota">Edite em português. O agente passa o seu texto para o idioma da peça de forma natural e fiel, sem acrescentar ideias, e a tradução volta para você conferir. O crítico só confere fatos e regras; se algo não puder ser dito, ele avisa na revisão.</p>` :
      `<p class="nota">O agente troca essas partes pelo seu texto, sem reescrever. O crítico só confere fatos e regras; se algo não puder ser dito, ele avisa na revisão.</p>`) +
    `<button class="botao" type="submit">Enviar meu texto</button></form>` +
    formRejeitar() + `</div>`;
}

const formRejeitar = () =>
  `<form class="form-revisao" id="f-rejeitar" hidden><label>Por que rejeitar?<textarea name="motivo" rows="3" required maxlength="1000" placeholder="O motivo vira aprendizado para as próximas peças"></textarea></label>` +
  `<button class="botao perigo" type="submit">Rejeitar a peça</button></form>`;

function ligarRevisao(slot, doc, video, auto = false) {
  const id = slot.content_id, caixa = $("#revisao");
  if (!caixa) return;
  const travar = (sim) => caixa.querySelectorAll("button").forEach((b) => (b.disabled = sim));
  const enviar = async (oque, arquivo, inputs, botao) => {
    const tempo = tempoEspera(video && oque);
    const rot = botao.textContent;
    travar(true); botao.textContent = "Enviando…";
    try {
      await disparar(arquivo, { marca: cfg.marca, peca: id, ...inputs });
      localStorage.setItem(chaveEnvio(id), JSON.stringify({ oque, arquivo, em: Date.now() }));
      caixa.querySelectorAll("form").forEach((f) => (f.hidden = true));
      const av = $("#enviado");
      av.hidden = false;
      av.innerHTML = `✅ Enviado: “${esc(oque)}”. ${tempo} <a href="${esc(linkAcoes(arquivo))}" target="_blank" rel="noopener noreferrer">Acompanhar no GitHub</a>`;
      botao.textContent = "Enviado ✓";
    } catch (e) {
      botao.textContent = rot;
      travar(false);
      alert(e.message);
    }
  };
  const mostrar = (fid) => caixa.querySelectorAll("form").forEach((f) => { f.hidden = f.id !== fid || !f.hidden; if (!f.hidden) f.querySelector("textarea")?.focus(); });
  caixa.querySelectorAll("[data-acao]").forEach((b) => (b.onclick = () => {
    const a = b.dataset.acao;
    if (a === "aprovar-texto") {
      if (confirm(`Aprovar o texto de ${id}? O agente gera as imagens e a peça volta para você aprovar o visual.`)) enviar("aprovar texto", "controle.yml", { acao: "aprovar_texto" }, b);
    } else if (a === "gerar") {
      enviar("gerar o vídeo", "controle.yml", { acao: "gerar_voz" }, b);
    } else if (a === "aprovar" && video) {
      if (confirm(`Aprovar o vídeo ${id}? ${auto ? "Com o Buffer ligado, o agente posta sozinho no TikTok, na hora do calendário." : "Ele fica pronto para postar."}`)) enviar("aprovar vídeo", "controle.yml", { acao: "aprovar" }, b);
    } else if (a === "aprovar") {
      if (confirm(`Aprovar o visual de ${id}? Ela fica pronta para postar.`)) enviar("aprovar visual", "controle.yml", { acao: "aprovar" }, b);
    } else mostrar("f-" + a.replace("abrir-", ""));
  }));
  const fS = $("#f-sugerir"), fE = $("#f-editar"), fR = $("#f-rejeitar");
  if (fS) fS.onsubmit = (ev) => { ev.preventDefault(); const t = fS.texto.value.trim(); if (t) enviar(video ? "mudanças no vídeo" : "sugestões", "agente-claude.yml", { rotina: "revisar", texto: t }, fS.querySelector("button")); };
  if (fE) fE.onsubmit = (ev) => {
    ev.preventDefault();
    const partes = [...fE.querySelectorAll("textarea")];
    const original = Object.fromEntries(partes.map((t) => [t.dataset.titulo, t.defaultValue.trim()]));
    const mudou = partes.filter((t) => t.value.trim() !== (original[t.dataset.titulo] || ""));
    if (!mudou.length) { alert("Você não mudou nada no texto."); return; }
    const md = mudou.map((t) => `## ${t.dataset.titulo}\n${t.value.trim()}`).join("\n\n");
    enviar("meu texto", "agente-claude.yml", { rotina: "editar", texto: md }, fE.querySelector("button"));
  };
  if (fR) fR.onsubmit = (ev) => { ev.preventDefault(); const m = fR.motivo.value.trim(); if (m) enviar("rejeitar", "controle.yml", { acao: "rejeitar", motivo: m }, fR.querySelector("button")); };
}

// nome do arquivo baixado: diz o destino (ES-03_feed_reel.mp4 · AD-MX-01_anuncio_01.jpg)
const nomeArquivo = (id, nome) => `${id}_${ehAnuncio(id) ? "anuncio" : "feed"}_${nome}`;

async function telaPeca(id) {
  const [mk, cal, achado] = await Promise.all([info(), calendario(), acharPeca(id)]);
  const slot = cal.find((r) => r.content_id === id);
  if (!achado) { tela.innerHTML = `<div class="cartao"><p>Não achei o arquivo da peça ${esc(id)}.</p></div>`; return; }
  const doc = await texto(achado.md);
  const anuncio = ehAnuncio(id);
  const vozNome = esc((mk.voz?.nome || "ElevenLabs").split(" - ")[0]);
  const emRevisao = slot && ([...(mk.video ? ["em_producao"] : []), "revisar_texto", "aguardando_aprovacao"].includes(slot.status));
  const podeGerarVoz = !mk.video && slot && slot.format === "reels" && ["aguardando_aprovacao", "aprovado", "agendado"].includes(slot.status);
  const envioVoz = lerEnvio("voz:" + id);
  const vozRecente = envioVoz && Date.now() - envioVoz.em < 15 * 60e3;
  const legenda = anuncio ? MD.secao(doc, ["Textos do anúncio"]) : MD.secao(doc, ["Legenda", "Leyenda", "Caption"]);
  const hashtags = anuncio ? "" : (doc.match(/\|\s*10\.\s*Hashtags\s*\|\s*([^|]+)\|/i) || [])[1]?.trim() || "";
  const paraCopiar = [legenda, hashtags].filter(Boolean).join("\n\n");
  // texto para o gerador de voz: só o 1º parágrafo da seção (a linha "Duração estimada" fica de fora)
  const vozSecao = MD.secao(doc, ["Texto para voz"]);
  const voz = vozSecao.split(/\n\s*\n/)[0].trim();
  const vozDur = (vozSecao.match(/Duração estimada:\s*([^.(\n]+)/) || [])[1]?.trim() || "";
  const controle = linkAcoes("controle.yml");
  const telas = secaoCompleta(doc, ["Roteiro", "Slides", "Telas", "Pantallas", "Screens"]);
  const tr = traducao(doc);
  const idioma = { es: "espanhol", en: "inglês" }[((doc.match(/\|\s*3\.\s*Idioma\s*\|\s*([^|]+)\|/i) || [])[1] || "").trim().slice(0, 2).toLowerCase()] || "";
  const publicados = csv(await texto(`${base()}/memory/published_posts.csv`)).filter((r) => r.content_id === id && r.status === "publicado");
  const pub = publicados[0];
  const confirmado = (slot && slot.status === "publicado") || !!pub;
  const noBuffer = mk.postagem ? (JSON.parse((await texto(`${base()}/memory/posts_agendados.json`)) || "{}")[id] || {}) : {};
  const sozinho = slot?.status === "agendado" && noBuffer.quando;
  const envioHorario = lerEnvio("horario:" + id), horarioRecente = envioHorario && Date.now() - envioHorario.em < 15 * 60e3;
  const passos = passosPostagem(slot, !!slot?.voz, mk.video ? "TikTok" : "Instagram");
  const marcados = lerCheck(id);
  const mostrarChecklist = slot && !["cancelado"].includes(slot.status) && !emRevisao;
  const quandoPub = pub ? new Date(pub.published_at).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const blocoChecklist = !mostrarChecklist ? "" :
    `<div class="checklist" id="checklist"><h3>${anuncio ? "Checklist para subir o anúncio" : sozinho ? "Postagem automática" : "Checklist para postar"}</h3>` +
    (sozinho ?
      `<p class="confirmado">🗓 O agente posta sozinho no TikTok em <strong>${esc(new Date(noBuffer.quando).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }))}</strong>. Você não precisa fazer nada.</p>` +
      `<form class="form-revisao" id="f-horario"><button class="botao" type="button" id="postar-agora">Postar agora</button><label>Ou escolha outro horário<input type="datetime-local" name="quando" required></label><button class="botao secundario" type="submit">Mudar o horário</button></form>` +
      `<p class="enviado" id="horario-enviado"${horarioRecente ? "" : " hidden"}>${horarioRecente ? "⏳ Pedido enviado às " + new Date(envioHorario.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) + ". Toque em ↻ para conferir." : ""}</p>` +
      `<p class="nota">Se este vídeo sair um dia ou mais antes, os próximos andam junto no calendário. Desistiu dele? Apague o post no aplicativo do Buffer; o vídeo volta para cá.</p>` :
      confirmado && mk.postagem ?
      `<p class="confirmado">✅ <strong>Publicado no TikTok.</strong>${/^https:\/\/(www\.)?tiktok\.com\//.test(noBuffer.link || "") ? ` <a href="${esc(noBuffer.link)}" target="_blank" rel="noopener noreferrer">Ver no TikTok</a>` : ""}</p>` :
      confirmado ?
      `<p class="confirmado">✅ <strong>Publicado</strong>${quandoPub ? ` em ${esc(quandoPub)}` : ""}, confirmado pela coleta.` +
      (pub?.permalink && /^https:\/\/www\.instagram\.com\//.test(pub.permalink) ? ` <a href="${esc(pub.permalink)}" target="_blank" rel="noopener noreferrer">Ver no Instagram</a>` : "") + `</p>` :
      (noBuffer.erro ? `<p class="alerta">⚠ Não saiu sozinho: ${esc(noBuffer.erro)} Poste à mão.</p>` : "") + `<ul>${passos.map(([k, t]) => `<li><label><input type="checkbox" data-passo="${k}"${marcados[k] ? " checked" : ""}> ${esc(t)}</label></li>`).join("")}</ul>` +
      `<p class="nota" id="aviso-postado"${marcados.postado ? "" : " hidden"}>${anuncio ? "Marcado como enviado ao Gerenciador neste aparelho. Os resultados aparecem em Números, junto com os outros anúncios." : mk.video ? "Marcado como postado neste aparelho." : "Marcado como postado neste aparelho. A coleta confirma sozinha na manhã seguinte (ela reconhece o post pela legenda)."}</p>`) +
    `</div>`;

  tela.innerHTML =
    `<p><a href="#calendario" class="voltar">← Calendário</a></p>` +
    `<section class="cartao"><h2>${esc(id)} ${seloDestino(id)} ${slot ? selo(slot.status) : ""}</h2>` +
    `<p class="destino">${anuncio ? "📣 <strong>Criativo para anúncio.</strong> Você sobe no Gerenciador de Anúncios; o agente não publica." : "<strong>Post do feed</strong> (orgânico, no perfil)."}</p>` +
    (slot ? `<p class="item-sub">${esc(slot.q.texto)} · ${esc(slot.format)} · ${esc(slot.market)}</p>` : "") +
    (podeGerarVoz ?
      `<div class="${slot.voz ? "voz-box" : "cartao-interno"}" id="caixa-voz">` +
      (slot.voz ? `<p><strong>🎙 Com voz (${vozNome}).</strong> Se quiser outra leitura, gere de novo: o vídeo é refeito e volta para você aprovar o visual.</p>` :
        `<p><strong>Este Reels ainda não tem voz.</strong> O agente pede a voz ao ElevenLabs (${vozNome}), sincroniza com as telas e refaz o vídeo. Sem voz, o agente não publica.</p>`) +
      `<p><button class="botao${slot.voz ? " secundario" : ""}" id="gerar-voz">${slot.voz ? "Gerar a voz de novo" : "Gerar voz"}</button></p>` +
      `<p class="enviado" id="voz-enviada"${vozRecente ? "" : " hidden"}>${vozRecente ? "⏳ Voz pedida às " + new Date(envioVoz.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) + ". Leva de 2 a 5 minutos; depois toque em ↻." : ""}</p></div>` : "") +
    `<div class="midias" id="midias">${achado.midias.length ? `<p class="carregando">${mk.video ? "Carregando o vídeo…" : "Carregando imagens…"}</p>` : `<p class="vazio">${mk.video ? "O vídeo ainda não está pronto." : "Sem imagens renderizadas."}</p>`}</div>` +
    `<div class="acoes">` +
    (achado.midias.length ? `<button class="botao" id="compartilhar">Salvar / compartilhar mídia</button>` : "") +
    (paraCopiar ? `<button class="botao secundario" id="copiar">${anuncio ? "Copiar textos do anúncio" : "Copiar legenda + hashtags"}</button>` : "") +
    (voz && !mk.video ? `<button class="botao secundario" id="copiar-voz">Copiar texto para voz</button>` : "") +
    `</div>` +
    blocoChecklist +
    (emRevisao ? blocoRevisao(slot, doc, controle, mk.video) : "") +
    (tr ? `<div class="traducao"><h3>Em português <small>(tradução para você; o que vai ao ar é o original abaixo)</small></h3>` +
      tr.secoes.map((x) => `<h4>${esc(x.titulo)}</h4><div class="md">${MD.render(x.corpo)}</div>`).join("") +
      (tr.notas ? `<p class="nota"><strong>Palavras locais:</strong> ${esc(tr.notas)}</p>` : "") + `</div>` : "") +
    (tr ? `<h3 class="original">Original${idioma ? ` em ${esc(idioma)}` : ""} <small>(é o que vai ser publicado)</small></h3>` : "") +
    (slot?.status === "revisar_texto" && telas ? `<h3>${esc(telas.titulo)}</h3><div class="md">${MD.render(telas.corpo)}</div>` : "") +
    (voz ? `<h3>${mk.video ? "O que a voz fala" : "Texto para voz"}${vozDur ? ` <small>(${esc(vozDur)})</small>` : ""}</h3><pre class="legenda">${esc(voz)}</pre>` : "") +
    (legenda ? `<h3>${anuncio ? "Textos do anúncio" : "Legenda"}</h3><pre class="legenda">${esc(paraCopiar)}</pre>` : "") +
    `</section>` +
    `<section class="cartao"><details${slot?.status === "revisar_texto" ? " open" : ""}><summary><h2>Peça completa (ideia, briefing e revisão do crítico)</h2></summary><div class="md">${MD.render(doc)}</div></details></section>`;

  if (emRevisao) ligarRevisao(slot, doc, mk.video, !!mk.postagem);

  const marcar = (k) => { gravarCheck(id, k, true); const cb = tela.querySelector(`[data-passo="${k}"]`); if (cb) cb.checked = true; };
  tela.querySelectorAll("[data-passo]").forEach((cb) => (cb.onchange = () => {
    gravarCheck(id, cb.dataset.passo, cb.checked);
    if (cb.dataset.passo === "postado") $("#aviso-postado").hidden = !cb.checked;
  }));
  if (sozinho) {
    const pedir = async (b, quando, texto) => {
      const rot = b.textContent;
      b.disabled = true; b.textContent = "Enviando…";
      try {
        await disparar("controle.yml", { acao: "postar_antes", marca: cfg.marca, peca: id, quando });
        localStorage.setItem(chaveEnvio("horario:" + id), JSON.stringify({ oque: "horário", arquivo: "controle.yml", em: Date.now() }));
        b.textContent = "Enviado ✓";
        const av = $("#horario-enviado"); av.hidden = false; av.textContent = `✅ Pedido enviado. ${texto}`;
      } catch (e) { b.disabled = false; b.textContent = rot; alert(e.message); }
    };
    $("#postar-agora").onclick = () => { if (confirm("Postar este vídeo no TikTok agora?")) pedir($("#postar-agora"), "agora", "O vídeo sai em uns 15 minutos. Se o agente estiver fazendo outro vídeo, ele termina primeiro."); };
    $("#f-horario").onsubmit = (ev) => {
      ev.preventDefault();
      const v = ev.target.quando.value;
      if (new Date(v).getTime() < Date.now() + 20 * 60e3) { alert("Escolha um horário daqui a pelo menos 20 minutos, ou toque em Postar agora."); return; }
      pedir(ev.target.querySelector("[type=submit]"), v, "O horário muda em uns 2 minutos (toque em ↻).");
    };
  }
  if (podeGerarVoz) $("#gerar-voz").onclick = async () => {
    const b = $("#gerar-voz");
    if (slot.voz && !confirm(`Gerar a voz de ${id} de novo? Usa créditos do ElevenLabs e o vídeo volta para você aprovar.`)) return;
    b.disabled = true; b.textContent = "Enviando…";
    try {
      await disparar("controle.yml", { acao: "gerar_voz", marca: cfg.marca, peca: id });
      localStorage.setItem(chaveEnvio("voz:" + id), JSON.stringify({ oque: "gerar voz", arquivo: "controle.yml", em: Date.now() }));
      b.textContent = "Enviado ✓";
      const av = $("#voz-enviada"); av.hidden = false;
      av.innerHTML = `✅ Pedido enviado. Em 2 a 5 minutos o vídeo com voz aparece aqui (toque em ↻). <a href="${esc(linkAcoes("controle.yml"))}" target="_blank" rel="noopener noreferrer">Acompanhar no GitHub</a>`;
    } catch (e) { b.disabled = false; b.textContent = slot.voz ? "Gerar a voz de novo" : "Gerar voz"; alert(e.message); }
  };
  if (voz && !mk.video) $("#copiar-voz").onclick = async () => {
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
    if (mk.video) achado.midias.sort((a, b) => b.endsWith(".mp4") - a.endsWith(".mp4"));   // o vídeo vem antes da capa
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
      const a = document.createElement("a"); a.href = it.url; a.download = nomeArquivo(id, nome); a.textContent = `${nome} ↓`; a.addEventListener("click", () => marcar("midia"));
      cap.append(a); fig.append(cap); caixa.append(fig);
    }
    $("#compartilhar").onclick = async () => {
      const arquivos = itens.map((it) => new File([it.blob], nomeArquivo(id, it.p.split("/").pop()), { type: it.blob.type }));
      if (navigator.canShare && navigator.canShare({ files: arquivos })) {
        try { await navigator.share({ files: arquivos }); marcar("midia"); } catch (e) { if (e.name !== "AbortError") alert("Não deu para compartilhar: " + e.message); }
      } else {
        alert("Este navegador não compartilha arquivos. Toque no nome de cada arquivo (↓) para baixar, ou segure a imagem para salvar.");
      }
    };
  } catch (e) { caixa.innerHTML = `<p class="alerta">${esc(e.message)}</p>`; }
}

// ---------- ideias de vídeo: o agente propõe, você escolhe; você manda uma ideia, ele opina ----------

const MARCADOR_ROTEIRO = "=== ROTEIRO EDITADO ===";   // igual ao src/roteiros.py do agente
function lerRoteiro(t) {
  const sec = (nome) => { const l = t.split("\n"), i = l.findIndex((x) => x.trim() === "## " + nome); if (i < 0) return ""; const f = l.findIndex((x, j) => j > i && x.startsWith("## ")); return l.slice(i + 1, f < 0 ? undefined : f).join("\n").trim(); };
  if (!t || !sec("Roteiro")) return null;
  return { nota: Number(t.match(/^Nota: (\d+)/m)?.[1]) || null, hist: (t.match(/^Histórico: (.+)$/m)?.[1] || "").trim(), porque: sec("Por que essa nota"), subir: sec("Para subir a nota"),
    capa: sec("Capa"), texto: sec("Roteiro"), tela: sec("Na tela"), sugestao: sec("Minha sugestão"), fontes: sec("Fontes e contas") };
}
const tempoFala = (t) => { const novela = /^[A-ZÀ-Ú]{3,}: /m.test(t), n = t.replace(/^[A-ZÀ-Ú]{3,}: |\[[^\]]*\]|^---$/gm, " ").trim().split(/\s+/).filter(Boolean).length, s = Math.round(n / 2.6), [min, max] = novela ? [300, 450] : [155, 190]; return `${n} palavras, uns ${s} segundos de vídeo` + (n > max ? `. Está comprido: tente até ${max} palavras.` : n < min ? (novela ? ". Está curto: novela pede de 300 a 450 palavras." : ". Está curto: precisa passar de 1 minuto.") : "."); };
// observação da ideia: "Conflito: … | Solução: …" vira uma linha por campo; texto antigo continua igual
const fichaIdeia = (n) => { const p = n.split(" | "); return p.length < 2 ? `<p class="nota">${esc(n)}</p>` : `<dl class="ficha">${p.map((x) => { const i = x.indexOf(": "), v = x.slice(i + 2), u = v.match(/https:\/\/[^\s<>"]+/)?.[0]; return i < 0 ? `<dd>${esc(x)}</dd>` : `<dt>${esc(x.slice(0, i))}</dt><dd>${esc(u ? v.replace(u, "").trim() : v)}${u ? ` <a href="${esc(u)}" target="_blank" rel="noopener">ver a fonte</a>` : ""}</dd>`; }).join("")}</dl>`; };
const chaveRascunho = (id) => `agente.rascunho.${cfg.marca}.${id}`;
const lerRascunho = (id, original) => { try { const x = JSON.parse(localStorage.getItem(chaveRascunho(id)) || "null"); return x && x.de === original ? x.texto : null; } catch { return null; } };

// o que pedir ao agente: [botão, orientação que vai no pedido ("" = ele varia os assuntos)]
const TIPOS_IDEIA = [
  ["Geral", ""],
  ["Histórias de cidades", "Só histórias verdadeiras de cidades brasileiras (assunto cidade), de regiões diferentes."],
  ["Curiosidades", "Só curiosidades reais com narrador, de áreas diferentes. Sem novela, sem polêmica e sem história de cidade."],
  ["Mais de 1 personagem", "Só histórias com dois ou três personagens conversando (assunto novela), com conflitos, lugares e estruturas diferentes entre si."],
];

async function telaIdeias() {
  const lista = csv(await texto(`${base()}/memory/content_ideas.csv`)).reverse();
  const ler = async (fim) => Object.fromEntries(await Promise.all(lista.map(async (i) => [i.idea_id, await texto(`${base()}/memory/ideias/${i.idea_id}${fim}`)])));
  const conversa = await ler(".md"), rot = await ler(".roteiro.md");
  for (const k in rot) rot[k] = lerRoteiro(rot[k]);
  const novas = lista.filter((i) => i.status === "nova");
  const minhas = novas.filter((i) => conversa[i.idea_id]), propostas = novas.filter((i) => !conversa[i.idea_id]);
  const aprovadas = lista.filter((i) => ["aprovada", "selecionada"].includes(i.status));
  const hora = (e) => new Date(e.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const aviso = (k, t) => { const e = lerEnvio(k), on = e && Date.now() - e.em < 20 * 60e3; return `<p class="enviado" data-aviso="${k}"${on ? "" : " hidden"}>${on ? `⏳ Enviado às ${hora(e)}. ${t}` : ""}</p>`; };
  const fila = " Se o agente estiver fazendo um vídeo, ele termina primeiro.";
  const T = { _opiniao: "A resposta, com o roteiro e a nota, chega em 5 a 15 minutos (toque em ↻)." + fila, _escolhas: "O calendário muda em uns 2 minutos (toque em ↻)." + fila, _mais: "As ideias novas chegam em 5 a 15 minutos (toque em ↻)." + fila };
  const bloco = (nome, t) => (t ? `<details><summary>${nome}</summary><div class="md">${MD.render(t)}</div></details>` : "");
  const roteiro = (id, x) => {
    const rasc = lerRascunho(id, x.texto), atual = rasc ?? x.texto;
    return `<div class="nota-agente ${x.nota >= 7 ? "boa" : ""}"><span class="nota-num">${x.nota ?? "—"}</span><span>Nota do agente, de 1 a 10${x.hist.includes("→") ? `<small>Suas versões: ${esc(x.hist)}</small>` : ""}</span></div>` +
      bloco("Por que essa nota", x.porque) + bloco("O que faria a nota subir", x.subir) +
      `<form class="form-revisao roteiro" data-roteiro="${esc(id)}"><label>Roteiro (pode mudar o que quiser)<textarea name="roteiro" rows="14" required maxlength="4000">${esc(atual)}</textarea></label><p class="nota" data-tempo>${tempoFala(atual)}</p>` +
      `<label>Recado para o agente (opcional)<textarea name="texto" rows="2" maxlength="1500" placeholder="Ex.: deixa o final mais engraçado"></textarea></label>` +
      `<button class="botao" type="submit">Enviar e receber nova nota</button><button class="botao secundario" type="button" data-voltar${atual === x.texto ? " hidden" : ""}>Desfazer minhas mudanças</button></form>` +
      (x.sugestao ? `<details><summary>Versão sugerida pelo agente</summary><div class="md">${MD.render(x.sugestao)}</div><button class="botao secundario" type="button" data-usar="${esc(id)}">Usar esta versão</button></details>` : "") +
      bloco("Título da capa", x.capa) + bloco("O que aparece na tela", x.tela) + bloco("Fontes e contas", x.fontes);
  };
  const cartao = (i) => { const id = i.idea_id, x = rot[id]; return `<li class="ideia"><strong>${esc(i.angle)}</strong>` +
    (i.hook_draft ? `<p class="gancho">“${esc(i.hook_draft)}”</p>` : "") + (i.notes ? fichaIdeia(i.notes) : "") +
    (x ? roteiro(id, x) : "") +
    (conversa[i.idea_id] ? `<details${x ? "" : " open"}><summary>Conversa com o agente</summary><div class="md">${MD.render(conversa[i.idea_id])}</div></details>` : "") +
    (i.status === "selecionada" ? "" : `<div class="escolha">${i.status === "aprovada" ? "" : `<label><input type="radio" name="${esc(i.idea_id)}" value="+"> 👍 Quero</label>`}<label><input type="radio" name="${esc(i.idea_id)}" value="-"> 👎 ${i.status === "aprovada" ? "Desistir desta ideia" : "Não quero"}</label></div><label class="motivo" data-motivo="${esc(id)}" hidden>Por que não? (opcional, ajuda o agente)<input type="text" maxlength="200" placeholder="Ex.: já vi muito, não faz sentido"></label>`) +
    (x ? "</li>" : `<p><button class="botao secundario" type="button" data-pedir="${esc(id)}">Ver o roteiro e a nota</button></p><details class="responder"><summary>${conversa[i.idea_id] ? "Responder" : "Comentar esta ideia"}</summary><form class="form-revisao" data-ideia="${esc(i.idea_id)}"><label>Sua mensagem<textarea name="texto" rows="3" required maxlength="1500"></textarea></label><button class="botao secundario" type="submit">Enviar</button></form></details></li>`); };
  tela.innerHTML =
    `<p><a href="#inicio" class="voltar">← Início</a></p>` +
    `<section class="cartao"><h2>Tenho uma ideia</h2><form class="form-revisao" data-ideia=""><label>Conte do seu jeito<textarea name="texto" rows="4" required maxlength="1500" placeholder="Ex.: e se a gente mostrasse…? O que você acha?"></textarea></label>` +
    `<p class="nota">O agente pesquisa se a ideia já está batida, escreve um roteiro para você editar e dá uma nota de 1 a 10. Nada vira vídeo sem você aprovar.</p><button class="botao" type="submit">Pedir opinião</button></form>${aviso("_opiniao", T._opiniao)}</section>` +
    (minhas.length ? `<section class="cartao"><h2>Em conversa <span class="contador">${minhas.length}</span></h2><ul class="lista">${minhas.map(cartao).join("")}</ul></section>` : "") +
    `<section class="cartao"><h2>Ideias do agente <span class="contador">${propostas.length}</span></h2>` +
    (propostas.length ? `<ul class="lista">${propostas.map(cartao).join("")}</ul>` : '<p class="vazio">Nenhuma ideia esperando você.</p>') +
    `<form class="form-revisao" id="pedir-ideias"><h3>Pedir mais ideias</h3><div class="tipos" role="radiogroup" aria-label="Tipo de ideia">${TIPOS_IDEIA.map(([n], k) => `<label><input type="radio" name="tipo" value="${k}"${k ? "" : " checked"}> ${esc(n)}</label>`).join("")}</div>` +
    `<label>Quer dizer mais alguma coisa? (opcional)<input type="text" name="extra" maxlength="300" placeholder="Ex.: cidades do Nordeste"></label><button class="botao secundario" type="submit">Pedir 6 ideias</button></form>${aviso("_mais", T._mais)}</section>` +
    (aprovadas.length ? `<section class="cartao"><h2>Aprovadas <span class="contador">${aprovadas.length}</span></h2><ul class="lista">${aprovadas.map((i) => `<li><details class="ideia aprovada"><summary><strong>${esc(i.angle)}</strong><span class="item-sub">${i.status === "selecionada" ? "Já está no calendário" : "Na fila"} · ${rot[i.idea_id] ? `nota ${rot[i.idea_id].nota}, toque para ver o roteiro` : "toque para pedir o roteiro"}</span></summary><ul class="lista">${cartao(i)}</ul></details></li>`).join("")}</ul></section>` : "") +
    (novas.length || aprovadas.length ? `<div class="barra-escolhas"><button class="botao" id="enviar-escolhas" hidden></button>${aviso("_escolhas", T._escolhas)}</div>` : "");

  const mandar = async (k, botao, arquivo, inputs) => {
    const rot = botao.textContent;
    botao.disabled = true; botao.textContent = "Enviando…";
    try {
      await disparar(arquivo, { marca: cfg.marca, ...inputs });
      localStorage.setItem(chaveEnvio(k), JSON.stringify({ oque: k, arquivo, em: Date.now() }));
      botao.textContent = "Enviado ✓";
      const av = tela.querySelector(`[data-aviso="${k}"]`); av.hidden = false; av.textContent = `✅ Enviado. ${T[k]}`;
      return true;
    } catch (e) { botao.disabled = false; botao.textContent = rot; alert(e.message); return false; }
  };
  tela.querySelectorAll("form[data-ideia]").forEach((f) => (f.onsubmit = async (ev) => {
    ev.preventDefault();
    const t = f.texto.value.trim(), peca = f.dataset.ideia;
    if (t && await mandar("_opiniao", f.querySelector("button"), "agente-claude.yml", { rotina: "opiniao", texto: t, ...(peca ? { peca } : {}) })) f.texto.value = "";
  }));
  tela.querySelectorAll("[data-pedir]").forEach((b) => (b.onclick = () => mandar("_opiniao", b, "agente-claude.yml", { rotina: "opiniao", peca: b.dataset.pedir, texto: "Quero ver o roteiro completo desta ideia e a sua nota." })));
  tela.querySelectorAll("form[data-roteiro]").forEach((f) => {
    const id = f.dataset.roteiro, original = rot[id].texto, campo = f.roteiro, voltar = f.querySelector("[data-voltar]");
    const mudou = () => {
      f.querySelector("[data-tempo]").textContent = tempoFala(campo.value); voltar.hidden = campo.value === original;
      if (campo.value === original) localStorage.removeItem(chaveRascunho(id)); else localStorage.setItem(chaveRascunho(id), JSON.stringify({ de: original, texto: campo.value }));
    };
    campo.oninput = mudou;
    voltar.onclick = () => { campo.value = original; mudou(); };
    const usar = tela.querySelector(`[data-usar="${id}"]`);
    if (usar) usar.onclick = () => { campo.value = rot[id].sugestao; mudou(); campo.scrollIntoView({ block: "center" }); };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const novo = campo.value.trim(), recado = f.texto.value.trim(), editou = novo !== original;
      if (!editou && !recado) { alert("Mude alguma coisa no roteiro ou escreva um recado para o agente."); return; }
      await mandar("_opiniao", f.querySelector("button"), "agente-claude.yml", { rotina: "opiniao", peca: id, texto: editou ? `${recado || "Editei o roteiro."}\n${MARCADOR_ROTEIRO}\n${novo}` : recado });
    };
  });
  $("#pedir-ideias").onsubmit = (ev) => {
    ev.preventDefault();
    const f = ev.target, tipo = TIPOS_IDEIA[f.tipo.value][1], extra = f.extra.value.trim();
    const pedido = tipo && extra ? `${tipo} Ele também escreveu, e isto vale mais: ${extra}` : tipo || extra;
    return mandar("_mais", f.querySelector("button"), "agente-claude.yml", { rotina: "ideias", ...(pedido ? { pedido } : {}) });
  };
  const be = $("#enviar-escolhas");
  if (!be) return;
  const marcadas = () => [...tela.querySelectorAll(".escolha input:checked")].map((x) => x.value + x.name);
  tela.querySelectorAll(".escolha input").forEach((x) => (x.onchange = () => { const n = marcadas().length, m = tela.querySelector(`[data-motivo="${x.name}"]`); if (m) m.hidden = x.value !== "-"; be.disabled = false; be.hidden = !n; be.textContent = `Enviar ${n} escolha${n > 1 ? "s" : ""}`; }));
  be.onclick = () => {
    const soltas = marcadas().filter((v) => v[0] === "+" && rot[v.slice(1)] && lerRascunho(v.slice(1), rot[v.slice(1)].texto) !== null);
    if (soltas.length && !confirm("Você mudou o roteiro e ainda não recebeu a resposta. O vídeo vai usar a última versão que o agente respondeu, sem essas mudanças. Aprovar assim mesmo?")) return;
    const motivos = marcadas().filter((v) => v[0] === "-").map((v) => [v.slice(1), tela.querySelector(`[data-motivo="${v.slice(1)}"] input`)?.value.trim()]).filter((x) => x[1]).map((x) => x.join(": ")).join("\n");
    return mandar("_escolhas", be, "controle.yml", { acao: "ideias", peca: marcadas().join(","), ...(motivos ? { motivo: motivos } : {}) });
  };
}

async function telaPedir() {
  const mk = await info();
  const paginas = await Promise.all((await marcas()).map((m) => info(m)));
  const mercados = Object.entries(mk.mercados || {}).filter(([, v]) => v && v.ativo).map(([k]) => k);
  const envio = lerEnvio("_pedido");
  tela.innerHTML =
    `<p><a href="#inicio" class="voltar">← Início</a></p>` +
    `<section class="cartao"><h2>${mk.video ? "Criar vídeo" : "Pedir uma peça"}</h2>` +
    `<form class="form-revisao" id="f-pedir">` +
    (paginas.length > 1 ? `<label>Para qual página?<select id="pagina">${paginas.map((p) => `<option value="${esc(p.slug)}"${p.slug === cfg.marca ? " selected" : ""}>${esc(p.nome)}</option>`).join("")}</select></label>` : "") +
    (mk.video ?
    `<label>Sobre o que é o vídeo?<textarea name="pedido" rows="4" maxlength="1500" placeholder="Escreva o tema do vídeo. Em branco, o agente usa uma ideia que você já aprovou."></textarea></label>` +
    `<p class="nota">O agente pesquisa, escreve, faz a voz, a animação e a música, e entrega o vídeo pronto com a legenda. Cada vídeo usa perto de 1.000 créditos de voz do ElevenLabs. Nada é publicado sozinho.</p>` +
    `<button class="botao" type="submit">Criar vídeo</button></form>` :
    `<fieldset class="destinos"><legend>Para onde é?</legend>` +
    `<label class="opcao"><input type="radio" name="destino" value="feed" checked> <span><strong>Post do feed</strong><small>Orgânico, no perfil. Legenda e hashtags.</small></span></label>` +
    `<label class="opcao"><input type="radio" name="destino" value="anuncio"> <span><strong>Criativo para anúncio</strong><small>Você sobe no Gerenciador de Anúncios. Textos de anúncio e botão de compra. O ID começa com AD-.</small></span></label>` +
    `</fieldset>` +
    `<label>Formato<select name="formato"><option value="">O agente escolhe</option><option>Reels</option><option>Carrossel</option><option>Imagem</option><option>Stories</option></select></label>` +
    (mercados.length ? `<label>Mercado<select name="mercado"><option value="">O agente escolhe</option>${mercados.map((m) => `<option>${esc(m)}</option>`).join("")}</select></label>` : "") +
    `<label>O que você quer?<textarea name="pedido" rows="4" maxlength="1500" placeholder="Ex.: carrossel sobre café da manhã rápido para quem sai cedo"></textarea></label>` +
    `<p class="nota">O agente cria a ideia e o texto (sem imagens) e manda para você revisar em “Textos para revisar”. Nada é publicado. Ele segue os fatos do produto e as regras da marca; se o pedido pedir algo que não pode ser dito, ele explica na revisão.</p>` +
    `<button class="botao" type="submit">Enviar pedido</button></form>`) +
    `<p class="enviado" id="enviado"${envio && Date.now() - envio.em < 60 * 60e3 ? "" : " hidden"}>${envio ? `⏳ Último pedido enviado às ${new Date(envio.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}. ${mk.video ? "O vídeo leva de 30 minutos a 1 hora para aparecer no Início." : "A proposta leva de 5 a 15 minutos para aparecer."}` : ""}</p>` +
    `</section>`;
  const f = $("#f-pedir");
  const pagina = $("#pagina");
  if (pagina) pagina.onchange = () => { trocarMarca(pagina.value); telaPedir().catch(erro); };
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const partes = [f.formato?.value, f.mercado?.value ? "para " + f.mercado.value : "", f.pedido.value.trim()].filter(Boolean);
    const pedido = partes.join(" · ");
    if (!pedido && !mk.video && f.destino.value !== "anuncio") { alert("Escreva o que você quer ou escolha formato/mercado."); return; }
    const b = f.querySelector("button"), rotulo = b.textContent;
    b.disabled = true; b.textContent = "Enviando…";
    try {
      const destino = mk.video ? "feed" : f.destino.value;
      await disparar("agente-claude.yml", { rotina: "producao", marca: cfg.marca, pedido, destino });
      localStorage.setItem(chaveEnvio("_pedido"), JSON.stringify({ oque: pedido, arquivo: "agente-claude.yml", em: Date.now() }));
      b.textContent = "Enviado ✓";
      const av = $("#enviado"); av.hidden = false;
      av.innerHTML = `✅ Pedido enviado. ${mk.video ? "O vídeo aparece no Início em 30 minutos a 1 hora" : "Em 5 a 15 minutos a proposta aparece em “Textos para revisar” no Início"} (toque em ↻). <a href="${esc(linkAcoes("agente-claude.yml"))}" target="_blank" rel="noopener noreferrer">Acompanhar no GitHub</a>`;
    } catch (e) { b.disabled = false; b.textContent = rotulo; alert(e.message); }
  };
}

async function telaNumerosVideos(mk) {
  const [cal, reg, rot] = await Promise.all([calendario(),
    texto(`${base()}/memory/posts_agendados.json`).then((t) => JSON.parse(t || "{}")),
    texto(`${base()}/memory/_rotinas.json`).then((t) => JSON.parse(t || "{}"))]);
  const saiu = Object.entries(reg).filter(([, x]) => x.saiu).sort((a, b) => b[1].saiu.localeCompare(a[1].saiu))
    .map(([id, x]) => ({ id, ...x, n: x.numeros, tema: (cal.find((c) => c.content_id === id)?.notes || "").split(" | ")[0].replace(/^I\d+ · /, "") }));
  const com = saiu.filter((v) => v.n), soma = (k) => com.reduce((t, v) => t + (v.n[k] || 0), 0);
  const falha = rot.numeros && !rot.numeros.ok;
  tela.innerHTML = `<section class="cartao"><h2>Números no TikTok</h2>` +
    (falha ? `<p class="alerta">⚠ Não consegui ler os números: ${esc(rot.numeros.detalhe)}</p>` : "") +
    (com.length ? `<div class="destaques">` + [["views", "visualizações"], ["likes", "curtidas"], ["comments", "comentários"], ["shares", "compartilhamentos"]]
      .map(([k, nome]) => `<div class="destaque"><span class="destaque-num">${fmtInt(soma(k))}</span><span class="destaque-rot">${nome}</span></div>`).join("") + `</div>` :
      `<p class="vazio">Ainda sem números. O Buffer leva até um dia para mostrar os de um vídeo novo.</p>`) +
    `<p class="nota">Atualiza uma vez por dia, então pode estar atrás do que o TikTok mostra.</p></section>` +
    (saiu.length ? `<section class="cartao"><h2>Cada vídeo</h2><ul class="lista">` + saiu.map((v) =>
      `<li><a class="item" href="#peca/${esc(v.id)}"><strong>${esc(v.tema || v.id)}</strong><span class="item-sub">${v.n ?
        `${fmtInt(v.n.views || 0)} visualizações · ${fmtInt(v.n.likes || 0)} curtidas · ${fmtInt(v.n.comments || 0)} comentários` + (v.n.avg_watch_time_s ? ` · ${String(v.n.avg_watch_time_s).replace(".", ",")} s assistidos em média` : "") :
        "esperando os primeiros números"}</span></a></li>`).join("") + `</ul></section>` : "") +
    `<section class="cartao"><h2>O que o agente está aprendendo</h2><p>${com.length < 10 ? `Com ${com.length} vídeo${com.length === 1 ? "" : "s"}, ele só observa. A partir de 10, passa a seguir mais o que funciona.` : "Ele já compara os vídeos e segue mais o que funciona."}</p><p><a class="botao secundario" href="#relatorios">Ver resumos da semana</a></p></section>`;
}

async function telaNumeros() {
  const mk = await info();
  if (mk.postagem) return telaNumerosVideos(mk);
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
    <p class="nota">A chave fica salva só neste aparelho e vai só para o GitHub. Use uma chave <strong>fine-grained</strong>, apenas para o repositório do agente, com <strong>Contents: Read-only</strong> e <strong>Actions: Read and write</strong>. A segunda permissão é o que deixa os botões (aprovar, sugerir, editar, rejeitar, pedir criativo) acionarem o agente; sem ela o app só mostra.</p>
    ${temToken ? '<p><button class="botao secundario" id="sair">Apagar a chave deste aparelho</button></p>' : ""}</section>` +
    `<section class="cartao"><h2>Controle</h2><p>Aprovar, sugerir, editar e rejeitar ficam na tela de cada peça. Pausar e retomar o agente continuam no GitHub (Actions → Controle do agente → Run workflow).</p>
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

const ROTAS = { inicio: telaInicio, calendario: telaCalendario, numeros: telaNumeros, relatorios: telaRelatorios, pedir: telaPedir, ideias: telaIdeias };

async function rotear() {
  const [aba, arg, pagina] = location.hash.replace(/^#/, "").split("/");
  // link dos avisos: #peca/BR-02/curiosidades abre já na página certa
  if (["peca", "ideias", "relatorios"].includes(aba) && /^[a-z0-9][a-z0-9-]*$/.test(pagina || "") && pagina !== cfg.marca && cfg.token && (await marcas().catch(() => [])).includes(pagina)) trocarMarca(pagina);
  const atual = aba === "peca" ? "calendario" : aba === "relatorio" ? "relatorios" : ["pedir", "ideias"].includes(aba) ? "inicio" : (aba || "inicio");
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
    const ps = await Promise.all(ms.map((m) => info(m)));
    sel.innerHTML = ps.map((p) => `<option value="${esc(p.slug)}"${p.slug === cfg.marca ? " selected" : ""}>${esc(p.nome)}</option>`).join("");
    sel.hidden = ms.length < 2;
    $("#titulo").textContent = ms.length < 2 ? cfg.marca : "Agente";
  } catch (e) { erro(e); return; }
  rotear();
}

function trocarMarca(m) { localStorage.setItem(CHAVES.marca, m); $("#marca").value = m; }
$("#marca").onchange = (ev) => { trocarMarca(ev.target.value); limparCache(); location.hash = "#inicio"; rotear(); };
$("#atualizar").onclick = () => { limparCache(); rotear(); };
document.querySelectorAll("#abas button").forEach((b) => (b.onclick = () => { location.hash = "#" + b.dataset.aba; }));
window.addEventListener("hashchange", rotear);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
iniciar();
