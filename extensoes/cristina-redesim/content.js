// Cristina – Viabilidade Redesim SP (ASAP)
// Roda nas páginas *.sp.gov.br (VRE | REDESIM). Três modos:
//  1) GRAVAR (aula): você preenche a viabilidade normalmente e ela anota cada campo e cada clique,
//     ligando o valor que você digitou ao dado do portal (CEP, CNAE, IPTU...).
//  2) PREENCHER: repete a aula com os dados de outra empresa. Para ANTES de transmitir/enviar.
//  3) Sempre: quando aparece um número de viabilidade (ex.: SPN2633893093), oferece lançar no portal.
(() => {
  // Se já tem uma Cristina viva nesta página, não roda duas. Uma cópia "órfã" (de antes de atualizar a extensão) não conta.
  if (window.__cristina && typeof window.__cristinaViva === "function" && window.__cristinaViva()) return;
  window.__cristina = true;
  const TOPO = window.top === window;
  const PROIBIDOS = /transmitir|enviar|protocolar|finalizar|concluir pedido|confirmar envio|assinar|pagar|gerar (guia|darf|boleto)/i;
  const REGEX_VIAB = /\b([A-Z]{3}\d{10})\b/;

  // ---------------- utilitários ----------------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const vis = (e) => { if (!e || !e.getBoundingClientRect) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  const digits = (v) => String(v ?? "").replace(/\D/g, "");
  const norm = (v) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  const pagina = () => location.host + location.pathname.toLowerCase();
  // Depois de atualizar/recarregar a extensão, esta cópia fica órfã: ela para em silêncio
  // (a extensão nova se injeta de novo nas abas abertas e continua o trabalho).
  let morta = false;
  const viva = () => { try { return !morta && !!(chrome.runtime && chrome.runtime.id); } catch (_) { return false; } };
  window.__cristinaViva = viva;
  const nunca = () => new Promise(() => {});
  function morrer() {
    if (morta) return; morta = true;
    try { clearInterval(timerNumero); } catch (_) {}
    try { document.removeEventListener("change", onChange, true); document.removeEventListener("click", onClick, true); } catch (_) {}
    try { const pn = document.getElementById("cristina-painel"); if (pn) pn.remove(); } catch (_) {}
  }
  const store = {
    get: (k) => { if (!viva()) { morrer(); return nunca(); } return new Promise((r) => { try { chrome.storage.local.get(k, r); } catch (_) { morrer(); } }); },
    set: (o) => { if (!viva()) { morrer(); return nunca(); } return new Promise((r) => { try { chrome.storage.local.set(o, r); } catch (_) { morrer(); } }); }
  };
  function msg(m) {
    if (!viva()) { morrer(); return nunca(); }
    return new Promise((res) => { try { chrome.runtime.sendMessage(m, (r) => { void chrome.runtime.lastError; res(r || { ok: false }); }); } catch (_) { morrer(); } });
  }
  // Digita como teclado de verdade NO CAMPO: seleciona só o conteúdo dele (nunca Ctrl+A na página).
  // Se o cursor não estiver no campo, não digita nada (devolve false).
  async function teclar(el, texto, tecla) {
    try { el.scrollIntoView({ block: "center" }); el.focus(); if (el.select) el.select(); } catch (_) {}
    if (document.activeElement !== el) return false;
    await msg({ type: "realType", text: String(texto), tecla, semSelecionarTudo: true });
    try { const s = window.getSelection(); if (s && s.type === "Range" && !el.contains(s.anchorNode)) s.removeAllRanges(); } catch (_) {}
    return true;
  }
  // Preenche um campo de texto (inclusive dos sites em Angular) e confere; se não pegar, digita como teclado
  async function escrever(el, texto, tab = false) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    try { el.focus(); Object.getOwnPropertyDescriptor(proto, "value").set.call(el, texto); } catch (_) { el.value = texto; }
    fire(el, "input", "keyup", "change");
    await sleep(200);
    if (norm(el.value) !== norm(texto) && digits(el.value) !== digits(texto)) await teclar(el, texto);
    if (tab) { el.blur(); fire(el, "blur", "focusout"); }
    await sleep(200);
  }
  async function waitFor(fn, ms = 12000, step = 250) {
    const t0 = Date.now();
    // espera também condições assíncronas (antes, uma condição "async" era aceita na primeira olhada, sem esperar)
    while (Date.now() - t0 < ms) { try { const v = await fn(); if (v) return v; } catch (_) {} await sleep(step); }
    return null;
  }
  const fire = (el, ...tipos) => tipos.forEach((t) => el.dispatchEvent(new Event(t, { bubbles: true })));
  // id gerado automaticamente (muda a cada visita) não serve para achar o campo de novo
  const idEstavel = (id) => id && !/\d{5,}|^ext-|^gen|^ember|^react|^mui|^:r/i.test(id);

  // Texto do rótulo de um campo: <label for>, label em volta, aria-label, ou o texto logo antes dele
  function rotuloDe(el) {
    if (el.id) { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l && l.innerText.trim()) return l.innerText.trim(); }
    const lp = el.closest("label"); if (lp && lp.innerText.trim()) return lp.innerText.trim();
    const aria = el.getAttribute("aria-label") || el.getAttribute("title"); if (aria) return aria.trim();
    if (el.getAttribute("aria-labelledby")) { const l = document.getElementById(el.getAttribute("aria-labelledby")); if (l) return l.innerText.trim(); }
    let c = el;
    for (let i = 0; i < 4 && c; i++) {
      let s = c.previousElementSibling;
      while (s) { const t = (s.innerText || "").trim(); if (t && t.length < 80) return t; s = s.previousElementSibling; }
      c = c.parentElement;
    }
    return el.placeholder || el.name || "";
  }
  const limpaRotulo = (t) => String(t || "").replace(/[*:]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);

  function descrever(el) {
    const tag = el.tagName.toLowerCase();
    const rotulo = limpaRotulo(rotuloDe(el));
    const mesmos = [...document.querySelectorAll(tag)].filter((x) => limpaRotulo(rotuloDe(x)) === rotulo);
    return { tag, tipo: (el.type || "").toLowerCase(), id: idEstavel(el.id) ? el.id : "", name: el.name || "", rotulo, placeholder: el.placeholder || "", indice: Math.max(0, mesmos.indexOf(el)) };
  }
  function acharCampo(d) {
    const ok = (e) => e && vis(e) && !e.disabled;
    if (d.id) { const e = document.getElementById(d.id); if (ok(e)) return e; }
    if (d.name) {
      const es = [...document.getElementsByName(d.name)].filter(ok);
      if (d.tipo === "radio" || d.tipo === "checkbox") return es.length ? es : null;
      if (es.length) return es[Math.min(d.indice || 0, es.length - 1)];
    }
    if (d.rotulo) {
      const es = [...document.querySelectorAll(d.tag || "input,select,textarea")].filter((e) => ok(e) && limpaRotulo(rotuloDe(e)) === d.rotulo);
      if (es.length) return es[Math.min(d.indice || 0, es.length - 1)];
    }
    if (d.placeholder) { const e = [...document.querySelectorAll(`[placeholder="${CSS.escape(d.placeholder)}"]`)].find(ok); if (e) return e; }
    return null;
  }
  const clicaveis = () => [...document.querySelectorAll("button,a,input[type=button],input[type=submit],[role=button],[role=option],[role=menuitem],[role=tab],li,td,span.ui-button-text")].filter(vis);
  const textoDe = (e) => (e.innerText || e.value || e.getAttribute("aria-label") || e.title || "").replace(/\s+/g, " ").trim();

  // Liga o valor digitado a um dado do portal (CEP, CNAE...), para trocar pela empresa da vez
  function acharFonte(valor, dic, contem = false) {
    const v = norm(valor), vd = digits(valor);
    if (!v) return null;
    let melhor = null;
    for (const it of dic || []) {
      const iv = norm(it.valor), id = digits(it.valor);
      if (iv === v) return it.chave;
      if (!melhor && vd.length >= 4 && id === vd && /^[\d\s.\-/,()]+$/.test(String(valor))) melhor = it.chave;
      if (!melhor && contem && iv.length >= 5 && v.includes(iv)) melhor = it.chave;
    }
    return melhor;
  }

  // ---------------- painel (só na janela principal) ----------------
  let painel = null;
  // Páginas com quadros (frameset, como o coletor da Receita): o painel vai no maior quadro
  function ondePainel() {
    const frameset = (d) => { try { return !!(d && d.body && d.body.tagName === "FRAMESET"); } catch (_) { return false; } };
    if (TOPO) return !frameset(document);
    let topDoc = null; try { topDoc = window.top.document; } catch (_) { return false; }
    if (!frameset(topDoc)) return false;
    const area = (w) => { try { return w.innerWidth * w.innerHeight; } catch (_) { return 0; } };
    const minha = area(window);
    for (let i = 0; i < window.top.frames.length; i++) if (window.top.frames[i] !== window && area(window.top.frames[i]) > minha) return false;
    return true;
  }
  function mostrarPainel(html, cor = "#ad1457") {
    if (!ondePainel()) return;
    if (!painel) {
      painel = document.createElement("div");
      painel.id = "cristina-painel";
      painel.style.cssText = "position:fixed;left:14px;bottom:14px;z-index:2147483647;max-width:360px;font:13px/1.4 system-ui,sans-serif;color:#fff;border-radius:12px;padding:10px 12px;box-shadow:0 6px 24px #0005";
      document.documentElement.appendChild(painel);
    }
    painel.style.background = cor;
    painel.innerHTML = `<div style="font-weight:700;margin-bottom:4px">Cristina · ASAP</div>${html}`;
    painel.querySelectorAll("button").forEach((b) => (b.style.cssText = "margin:6px 6px 0 0;padding:5px 9px;border:0;border-radius:7px;background:#fff;color:#ad1457;font-weight:600;cursor:pointer"));
    return painel;
  }
  function esconderPainel() { if (painel) { painel.remove(); painel = null; } }
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // =====================================================================
  // 1) GRAVAR A AULA
  // =====================================================================
  let gravando = null;
  // Cada trabalho fica preso à sua aba: a aba que está preenchendo não grava aula,
  // e a aula só é gravada na aba onde você começou a mexer.
  let MEU_TAB = null;
  const meuTab = async () => { if (MEU_TAB == null) { const r = await msg({ type: "meuTab" }); MEU_TAB = r && r.ok ? r.data : -1; } return MEU_TAB; };
  async function abaDoRobo() { const { job } = await store.get("job"); return !!(job && job.ativo && job.tabId === (await meuTab())); }
  async function podeGravarAqui(g) { if (!g || !g.ativo || (await abaDoRobo())) return false; return !g.tabId || g.tabId === (await meuTab()); }
  // as anotações entram em fila (digitar e clicar logo em seguida não pode apagar uma delas)
  let filaPassos = Promise.resolve();
  const addPasso = (p) => (filaPassos = filaPassos.then(() => addPassoAgora(p)).catch(() => {}));
  async function addPassoAgora(p) {
    const { gravando: g } = await store.get("gravando");
    if (!(await podeGravarAqui(g))) return;
    if (!g.tabId) g.tabId = await meuTab(); // a aula fica com esta aba
    p.pagina = pagina(); p.quando = Date.now();
    const ult = g.passos[g.passos.length - 1];
    // o mesmo campo alterado de novo em seguida: fica só o último valor
    if (ult && p.tipo === "campo" && ult.tipo === "campo" && ult.pagina === p.pagina && JSON.stringify(ult.campo) === JSON.stringify(p.campo)) g.passos[g.passos.length - 1] = p;
    else g.passos.push(p);
    // mapa da página (estrutura dos campos, sem valores) para eu entender a tela depois
    g.mapas = g.mapas || {};
    if (!g.mapas[p.pagina]) g.mapas[p.pagina] = mapaDaPagina();
    await store.set({ gravando: g });
  }
  function mapaDaPagina() {
    return [...document.querySelectorAll("input,select,textarea")].filter((e) => vis(e) && e.type !== "hidden" && e.type !== "password").slice(0, 120).map((e) => {
      const d = descrever(e);
      if (e.tagName === "SELECT") d.opcoes = [...e.options].slice(0, 40).map((o) => o.text.trim());
      return d;
    });
  }
  function onChange(ev) {
    const el = ev.target;
    if (!gravando || !el || !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
    if (el.type === "password" || el.type === "hidden" || el.type === "file") return;
    const campo = descrever(el);
    let valor, texto = "";
    if (el.type === "checkbox") valor = el.checked;
    else if (el.type === "radio") { if (!el.checked) return; valor = el.value; texto = limpaRotulo(rotuloDe(el)); }
    else if (el.tagName === "SELECT") { const o = el.options[el.selectedIndex]; valor = el.value; texto = o ? o.text.trim() : ""; }
    else valor = el.value;
    const fonte = typeof valor === "string" ? acharFonte(texto || valor, gravando.dic) : null;
    addPasso({ tipo: "campo", campo, valor, texto, fonte }).then(atualizarPainelGravacao);
  }
  function onClick(ev) {
    if (!gravando) return;
    if (painel && painel.contains(ev.target)) return;
    const el = ev.target.closest("button,a,input[type=button],input[type=submit],[role=button],[role=option],[role=menuitem],[role=tab],li,td");
    if (!el || /^(INPUT|SELECT|TEXTAREA)$/.test(ev.target.tagName) && !/button|submit/.test(ev.target.type)) return;
    const texto = textoDe(el).slice(0, 120);
    if (!texto && !el.id) return;
    const fonte = acharFonte(texto, gravando.dic, true);
    addPasso({ tipo: "clique", alvo: { tag: el.tagName.toLowerCase(), id: idEstavel(el.id) ? el.id : "", texto }, fonte }).then(atualizarPainelGravacao);
  }
  async function atualizarPainelGravacao() {
    const { gravando: g } = await store.get("gravando");
    if (!(await podeGravarAqui(g))) return;
    const ult = g.passos[g.passos.length - 1];
    const ligados = g.passos.filter((p) => p.fonte).length;
    const rot = (k) => ((g.dic || []).find((x) => x.chave === k) || {}).rotulo || k;
    mostrarPainel(`🔴 Gravando a aula com <b>${esc(g.processo.razao)}</b><br>${g.passos.length} passo(s) · ${ligados} ligado(s) a dados do portal` +
      (ult ? `<br><small>Último: ${ult.tipo === "campo" ? esc(ult.campo.rotulo || ult.campo.name) + " = " + esc(ult.texto || String(ult.valor)).slice(0, 40) + (ult.fonte ? " ← <b>" + esc(rot(ult.fonte)) + "</b>" : " (fixo)") : "clique em “" + esc(ult.alvo.texto).slice(0, 40) + "”"}</small>` : "<br><small>Preencha a viabilidade normalmente. Eu só observo.</small>") +
      `<br><button id="cr-parar-grav">Terminei: salvar a aula</button>`);
    const b = document.getElementById("cr-parar-grav");
    if (b) b.onclick = async () => { const r = await msg({ type: "pararGravacao" }); gravando = null; mostrarPainel(r.ok && r.data ? `Aula salva: ${r.data.passos} passos (${r.data.ligados || 0} ligados ao portal).<br>No ícone da Cristina: “Baixar aula” para mandar ao Claude revisar.` : "Nada foi gravado.", "#2e7d32"); setTimeout(esconderPainel, 9000); };
  }

  // =====================================================================
  // 2) PREENCHER COM O QUE APRENDEU
  // =====================================================================
  let executando = false;
  async function setCampo(el, valor, passo) {
    if (Array.isArray(el)) { // grupo de radio/checkbox com o mesmo name
      const alvo = el.find((r) => r.value === String(valor) || norm(limpaRotulo(rotuloDe(r))) === norm(passo.texto));
      if (!alvo) throw new Error(`opção “${passo.texto || valor}” não existe em “${passo.campo.rotulo}”`);
      if (passo.campo.tipo === "checkbox" ? alvo.checked !== !!valor : !alvo.checked) alvo.click();
      return;
    }
    el.scrollIntoView({ block: "center" });
    if (el.type === "checkbox") { if (el.checked !== !!valor) el.click(); return; }
    if (el.type === "radio") { if (!el.checked) el.click(); return; }
    if (el.tagName === "SELECT") {
      const txt = passo.fonte ? valor : (passo.texto || valor);
      const o = [...el.options].find((o) => norm(o.text) === norm(txt) || o.value === String(valor)) ||
        [...el.options].find((o) => norm(o.text).startsWith(norm(txt)) || (digits(txt).length >= 4 && digits(o.text).startsWith(digits(txt))));
      if (!o) throw new Error(`opção “${txt}” não existe em “${passo.campo.rotulo}”`);
      el.value = o.value; fire(el, "input", "change"); return;
    }
    el.focus(); el.value = valor; fire(el, "input", "keyup", "change"); el.blur(); fire(el, "blur", "focusout");
    await sleep(150);
    // campo com máscara que não aceitou: digita como teclado
    if (norm(el.value) !== norm(valor) && digits(el.value) !== digits(valor)) {
      await teclar(el, valor, "Tab"); await sleep(300);
    }
  }

  async function executar() {
    if (executando) return; executando = true;
    try {
      { const { job } = await store.get("job"); if (!job || !job.ativo) return; if (job.roteiro) return await executarRoteiro(); if (job.tabId && job.tabId !== (await meuTab())) return; }
      for (;;) {
        const { job, aula } = await store.get(["job", "aula"]);
        if (!job || !job.ativo || !aula) return;
        const total = aula.passos.length;
        if (job.passo >= total) {
          if (TOPO) { await msg({ type: "soltar" }); await msg({ type: "fim", status: "revisar", texto: `${job.processo.razao}: preenchi todos os ${total} passos. Revise e envie você.` }); mostrarPainel(`✅ Preenchi tudo de <b>${esc(job.processo.razao)}</b>.<br>Revise a tela e transmita você mesmo.`, "#2e7d32"); }
          return;
        }
        const p = aula.passos[job.passo];
        if (p.pagina !== pagina()) {
          // passo de outra página/quadro: quem está na página certa faz. A janela principal vigia se travou.
          if (TOPO) {
            mostrarPainel(`Preenchendo <b>${esc(job.processo.razao)}</b><br>Passo ${job.passo + 1} de ${total}: esperando a página <small>${esc(p.pagina)}</small>`);
            const t0 = job.passo;
            // espera até 25 s outro quadro/página avançar o passo
            const andou = await waitFor(async () => { const { job: j } = await store.get("job"); return !j || !j.ativo || j.passo !== t0 || pagina() === p.pagina; }, 25000, 1000);
            const { job: j2 } = await store.get("job");
            if (!andou && j2 && j2.ativo && j2.passo === t0) {
              mostrarPainel(`⏸️ Travei no passo ${t0 + 1} de ${total}: não cheguei na página <small>${esc(p.pagina)}</small>.<br>Vá até essa tela e clique em Continuar, ou pare.<br><button id="cr-cont">Continuar</button><button id="cr-parar">Parar</button>`, "#e65100");
              document.getElementById("cr-cont").onclick = () => { executando = false; executar(); };
              document.getElementById("cr-parar").onclick = async () => { await msg({ type: "parar" }); esconderPainel(); };
              return;
            }
            continue;
          }
          return;
        }
        const dic = job.dic || [];
        const valorDe = (fonte, padrao) => { if (!fonte) return padrao; const it = dic.find((x) => x.chave === fonte); return it ? it.valor : undefined; };
        const rot = (k) => ((aula.dicExemplo || dic).find((x) => x.chave === k) || {}).rotulo || k;
        mostrarPainel(`Preenchendo <b>${esc(job.processo.razao)}</b><br>Passo ${job.passo + 1} de ${total}<br><button id="cr-parar">Parar</button>`);
        const bp = document.getElementById("cr-parar"); if (bp) bp.onclick = async () => { await msg({ type: "parar" }); esconderPainel(); };
        try {
          if (p.tipo === "campo") {
            const valor = valorDe(p.fonte, p.valor);
            if (valor === undefined) {
              // a empresa da vez não tem esse dado no portal: deixa em branco e segue, avisando no fim
              job.log.push(`Sem “${rot(p.fonte)}” no portal (campo ${p.campo.rotulo}).`);
            } else {
              const el = await waitFor(() => acharCampo(p.campo));
              if (!el) throw new Error(`não achei o campo “${p.campo.rotulo || p.campo.name}”`);
              await setCampo(el, valor, p);
            }
            job.passo++; await store.set({ job }); await sleep(400);
          } else {
            const texto = p.fonte ? valorDe(p.fonte) : p.alvo.texto;
            if (PROIBIDOS.test(p.alvo.texto)) {
              await msg({ type: "soltar" });
              await msg({ type: "fim", status: "revisar", texto: `${job.processo.razao}: preenchi até o botão “${p.alvo.texto}”. Revise e clique você.` + (job.log.length ? " Avisos: " + job.log.join(" ") : "") });
              mostrarPainel(`✋ Parei antes de <b>“${esc(p.alvo.texto)}”</b>.<br>Revise tudo e clique você.` + (job.log.length ? `<br><small>${job.log.map(esc).join("<br>")}</small>` : ""), "#2e7d32");
              return;
            }
            const alvo = await waitFor(() => {
              if (p.alvo.id) { const e = document.getElementById(p.alvo.id); if (vis(e)) return e; }
              const cands = clicaveis();
              const n = norm(texto);
              return cands.find((e) => norm(textoDe(e)) === n) || (p.fonte && cands.find((e) => norm(textoDe(e)).includes(n))) || (p.fonte && digits(texto).length >= 4 && cands.find((e) => digits(textoDe(e)).includes(digits(texto))));
            });
            if (!alvo) throw new Error(`não achei o botão/opção “${texto}”`);
            job.passo++; await store.set({ job }); // antes do clique: a página pode recarregar
            alvo.scrollIntoView({ block: "center" }); alvo.click();
            await sleep(1200);
          }
        } catch (e) {
          await msg({ type: "soltar" });
          await msg({ type: "fim", status: "erro", texto: `${job.processo.razao}: parei no passo ${job.passo + 1} – ${e.message}.` });
          mostrarPainel(`⚠️ Parei no passo ${job.passo + 1} de ${total}:<br>${esc(e.message)}.<br><small>Termine à mão. Se a tela mudou, grave uma aula nova.</small>`, "#c62828");
          return;
        }
      }
    } finally { executando = false; }
  }

  // =====================================================================
  // 2b) ROTEIRO DA JUCESP – VIABILIDADE DE ABERTURA
  // Aprendido da aula do Gustavo (27/11/2026, SUPERA COMÉRCIO). Tudo que varia vem do card do processo:
  // enquadramento, órgão, natureza, CEP, número, complemento, áreas, IPTU, tipo de unidade, TODOS os
  // CNAEs (principal + quantos secundários houver), nome empresarial e objeto social.
  // Fixo (não existe no card): evento 101, "terá estabelecimento = Sim", atividade auxiliar "Sede",
  // forma de atuação (a mesma da aula), declarações do passo 3.
  // =====================================================================
  const byId = (id) => { const e = document.getElementById(id); return vis(e) ? e : null; };
  async function campoId(id, ms = 15000) { const e = await waitFor(() => byId(id), ms); if (!e) throw new Error(`não achei o campo ${id} na tela`); return e; }
  async function escolherOpcao(id, testes, rotulo) {
    const el = await campoId(id);
    await waitFor(() => el.options.length > 1, 15000); // a natureza carrega depois do órgão
    const opts = [...el.options].filter((o) => o.value !== "");
    const ts = testes.filter(Boolean).map(norm);
    const o = ts.map((t) => opts.find((x) => norm(x.text) === t)).find(Boolean) ||
      ts.map((t) => opts.find((x) => norm(x.text).startsWith(t) || norm(x.text).endsWith(t))).find(Boolean) ||
      ts.map((t) => t.length >= 4 && opts.find((x) => norm(x.text).includes(t))).find(Boolean);
    if (!o) throw new Error(`a opção “${testes.filter(Boolean)[0]}” (${rotulo}) não existe na JUCESP. Opções: ${opts.map((x) => x.text.trim()).slice(0, 8).join(", ")}`);
    if (el.value !== o.value) { el.value = o.value; fire(el, "input", "change"); }
    await sleep(500);
    return o.text.trim();
  }
  async function preencherId(id, valor) {
    const el = await campoId(id);
    el.scrollIntoView({ block: "center" });
    el.focus(); el.value = valor; fire(el, "input", "keyup", "change"); el.blur(); fire(el, "blur", "focusout");
    await sleep(200);
    if (norm(el.value) !== norm(valor) && digits(el.value) !== digits(valor)) { await teclar(el, valor, "Tab"); await sleep(400); }
  }
  async function marcarId(id, ligado = true, opcional = false) {
    const el = opcional ? await waitFor(() => byId(id), 2500) : await campoId(id);
    if (!el) return false;
    if (el.checked !== ligado) el.click();
    await sleep(200); return true;
  }
  function botaoPerto(el, re) {
    let c = el.parentElement;
    for (let i = 0; i < 6 && c; i++, c = c.parentElement) {
      const b = [...c.querySelectorAll("button,a,input[type=button]")].find((x) => vis(x) && re.test(textoDe(x)));
      if (b) return b;
    }
    return null;
  }
  // Marca um rádio, mesmo quando a bolinha que aparece é um desenho por cima do <input> escondido
  // (é o caso do "Principal?" do IPTU e da lista de CNAEs na JUCESP). Confere se ficou marcado.
  async function marcarRadio(r) {
    if (!r) return false;
    if (r.checked) return true;
    const td = r.closest("td,label,li");
    const alvo = vis(r) ? r : [r.nextElementSibling, r.parentElement, td].find((e) => e && vis(e) && e.getBoundingClientRect().width < 300) || td;
    if (alvo) { alvo.scrollIntoView({ block: "center" }); alvo.click(); }
    await sleep(300);
    if (!r.checked && alvo) { // clique "de mouse" de verdade no centro da bolinha
      const b = (vis(r) ? r : alvo).getBoundingClientRect();
      await msg({ type: "realClick", x: b.left + b.width / 2, y: b.top + b.height / 2 });
      await sleep(400);
    }
    if (!r.checked) { r.click(); await sleep(200); }
    if (!r.checked) { r.checked = true; fire(r, "input", "change"); }
    return r.checked;
  }
  async function clicarTexto(re, sel = "button,a,input[type=button],input[type=submit]", ms = 15000) {
    const e = await waitFor(() => [...document.querySelectorAll(sel)].find((x) => vis(x) && re.test(textoDe(x))), ms);
    if (!e) throw new Error(`não achei o botão “${re.source}”`);
    e.scrollIntoView({ block: "center" }); e.click(); await sleep(800);
  }
  // "BOX 2059" -> [{tipo:"BOX", valor:"2059"}]; "SALA 12 ANDAR 3" -> 2 complementos
  const SINONIMOS = { APTO: "APARTAMENTO", AP: "APARTAMENTO", APT: "APARTAMENTO", CJ: "CONJUNTO", CONJ: "CONJUNTO", SL: "SALA", AND: "ANDAR", BL: "BLOCO", LJ: "LOJA", GALP: "GALPAO" };
  function partesComplemento(txt, opcoes) {
    const acharTipo = (tok) => { const t = norm(tok).replace(/[.\-º°]/g, ""); const s = SINONIMOS[t] || t; return opcoes.find((o) => norm(o) === s || norm(o) === t) || (s.length >= 4 && opcoes.find((o) => norm(o).startsWith(s))); };
    const partes = []; let atual = null;
    for (const tok of String(txt).replace(/[,;]/g, " ").split(/\s+/).filter(Boolean)) {
      const tipo = acharTipo(tok);
      if (tipo) { atual = { tipo, valor: "" }; partes.push(atual); }
      else if (atual) atual.valor = (atual.valor + " " + tok).trim();
      else return null; // começa com algo que não é tipo de complemento
    }
    return partes.length ? partes : null;
  }
  const ENQUADRAMENTO = (e) => /^MEI\b/i.test(e) ? "Microempreendedor Individual" : /^ME\b/i.test(e) ? "Microempresa" : /^EPP\b/i.test(e) ? "Empresa de Pequeno Porte" : "Demais";

  function etapasAbertura(D, avisos, auto) {
    const v = (k) => D[k] || "";
    const pg = (re) => () => re.test(location.host + location.pathname.toLowerCase());
    // Reconhece a tela pelo endereço OU pelo que tem nela (o endereço pode mudar, ex.: Portal Facilita)
    const tem = (fn) => { try { return !!fn(); } catch (_) { return false; } };
    const botaoVis = (re, sel = "button,a,input[type=button]") => [...document.querySelectorAll(sel)].some((x) => vis(x) && re.test(textoDe(x)));
    // Botão "Finalizar Solicitação": pelo id antigo ou pelo texto (no Portal Facilita fica na tela "Resumo da Solicitação")
    const botaoFinalizar = () => byId("btnFinalizar") || [...document.querySelectorAll("button,a,input[type=button],input[type=submit]")].find((x) => vis(x) && /^Finalizar Solicita[cç][aã]o$/i.test(textoDe(x))) || null;
    const noColetor = () => pg(/jucesp\.sp\.gov\.br\/integradorpaulista\/viabilidade\/coletor/)() ||
      tem(() => document.getElementById("Step2_EnquadramentoId") || document.getElementById("Step3_NomeEmpresarial") || botaoFinalizar());
    return [
      { nome: "Abrir Viabilidade no VRE", nav: true, aqui: () => pg(/vreredesim\.sp\.gov\.br\/integrador/)() || (!noColetor() && botaoVis(/^Viabilidade$/i) && !botaoVis(/^Nova Viabilidade/i, "a,button")), fn: () => clicarTexto(/^Viabilidade$/i) },
      { nome: "Nova Viabilidade", nav: true, aqui: () => pg(/jucesp\.sp\.gov\.br\/integradorpaulista\/?$/)() || botaoVis(/^Nova Viabilidade/i, "a,button"), fn: () => clicarTexto(/^Nova Viabilidade/i, "a,button") },
      { nome: "Evento 101 (abertura)", nav: true, aqui: () => pg(/viabilidade\/iniciarcoleta/)() || tem(() => document.getElementById("Step1_Eventos_0__Checked")), fn: async () => {
          const el = await campoId("Step1_Eventos_0__Checked");
          if (!/^101\b/.test(limpaRotulo(rotuloDe(el)))) throw new Error("o evento 101 mudou de lugar na tela");
          if (!el.checked) el.click(); await sleep(300); await clicarTexto(/^Avan[cç]ar$/i);
        } },
      { nome: "Enquadramento, órgão e natureza", aqui: noColetor, fn: async () => {
          await escolherOpcao("Step2_EnquadramentoId", [ENQUADRAMENTO(v("enquadramento"))], "enquadramento");
          await escolherOpcao("Step2_OrgaoRegistradorId", [v("orgao_registro") || "Junta Comercial"], "órgão registrador");
          const nat = v("natureza_juridica"); const nome = nat.replace(/^[\d\-\s]+-\s*/, "");
          await escolherOpcao("Step2_NaturezaJuridicaId", [nome, nat, v("natureza_codigo")], "natureza jurídica");
          await escolherOpcao("Step2_EmpresaTeraEstabelecimento", ["Sim"], "terá estabelecimento");
        } },
      { nome: "CEP e número", aqui: noColetor, fn: async () => {
          await preencherId("Step2_Endereco_Cep_Numero", v("cep"));
          await sleep(2500); // a JUCESP busca o logradouro pelo CEP
          await preencherId("Step2_Endereco_NumeroLogradouro", v("numero"));
        } },
      { nome: "Complemento", aqui: noColetor, fn: async () => {
          if (!v("complemento")) return;
          const sel = await campoId("Step2_SelecaoComplementoId");
          const partes = partesComplemento(v("complemento"), [...sel.options].filter((o) => o.value).map((o) => o.text.trim()));
          if (!partes) { avisos.push(`Complemento “${v("complemento")}” não começa com um tipo que a JUCESP conhece (BOX, SALA, CONJUNTO…): preencha à mão.`); return; }
          for (const p of partes) {
            await escolherOpcao("Step2_SelecaoComplementoId", [p.tipo], "tipo de complemento");
            const campo = await campoId("Step2_SelecaoComplementoValor");
            await preencherId("Step2_SelecaoComplementoValor", p.valor);
            const b = botaoPerto(campo, /^Adicionar$/i);
            if (!b) throw new Error("não achei o Adicionar do complemento");
            b.click(); await sleep(800);
          }
        } },
      { nome: "Áreas e IPTU", aqui: noColetor, fn: async () => {
          if (v("area_imovel_2c")) await preencherId("Step2_Area_AreaImovel", v("area_imovel_2c")); else avisos.push("Sem área do imóvel no card.");
          if (v("area_estabelecimento_2c")) await preencherId("Step2_Area_AreaEstabelecimento", v("area_estabelecimento_2c")); else avisos.push("Sem área do estabelecimento no card.");
          if (!v("iptu_sql")) { avisos.push("Sem IPTU no card: inscrição do imóvel ficou em branco."); return; }
          await escolherOpcao("Step2_SelecaoTipoInscricaoImovelId", ["IPTU"], "tipo de inscrição");
          await preencherId("Step2_SelecaoTipoInscricaoImovelValor", v("iptu_sql"));
          (await campoId("btnAddTipoInscricao")).click(); await sleep(1000);
          // "Principal?" na linha do IPTU que acabou de entrar na tabela (o rádio de verdade fica escondido)
          const dIptu = digits(v("iptu_sql"));
          const doIptu = () => { const rs = [...document.getElementsByName("Step2.SelecaoInscricaoImovelPrincipal")]; return rs.find((r) => { const tr = r.closest("tr"); return tr && digits(tr.innerText).includes(dIptu); }) || (rs.length === 1 ? rs[0] : null); };
          const rIptu = await waitFor(doIptu, 8000);
          if (!rIptu) throw new Error("o IPTU não entrou na tabela de inscrições depois do Adicionar");
          if (!(await marcarRadio(rIptu))) throw new Error("não consegui marcar o IPTU como Principal");
        } },
      { nome: "Tipo de unidade", aqui: noColetor, fn: () => escolherOpcao("Step2_SelecaoTipoUnidadeEmpreendimentoId", [v("tipo_unidade") || "Produtiva"], "tipo de unidade") },
      { nome: "CNAEs (principal e secundários)", aqui: noColetor, fn: async () => {
          const codigos = Object.keys(D).filter((k) => k === "cnae_principal" || /^cnae_sec_\d+$/.test(k)).sort((a, b) => (a === "cnae_principal" ? -1 : b === "cnae_principal" ? 1 : parseInt(a.slice(9)) - parseInt(b.slice(9)))).map((k) => ({ fmt: D[k], d: digits(D[k]) })).filter((c) => c.d.length === 7);
          if (!codigos.length) throw new Error("o card não tem CNAE principal");
          const busca = await waitFor(() => document.querySelector("#grdAtividadeEconomica_filter input") || [...document.querySelectorAll("input[type=search]")].filter(vis).pop());
          if (!busca) throw new Error("não achei a busca de atividades (CNAE)");
          const tabela = () => document.getElementById("grdAtividadeEconomica") || (busca.closest(".dataTables_wrapper") || document).querySelector("table");
          const linha = (d) => [...(tabela() || document).querySelectorAll("tbody tr")].find((tr) => vis(tr) && digits(tr.innerText).includes(d) && botaoPerto(tr.querySelector("td") || tr, /^Adicionar$/i));
          for (const c of codigos) {
            let tr = null;
            for (const termo of [c.d.slice(0, 4), c.d, c.fmt]) {
              busca.focus(); busca.value = termo; fire(busca, "input", "keyup", "change", "search");
              tr = await waitFor(() => linha(c.d), 5000, 250);
              if (tr) break;
            }
            if (!tr) { avisos.push(`CNAE ${c.fmt} não apareceu na lista da JUCESP.`); continue; }
            const b = [...tr.querySelectorAll("button,a,input[type=button]")].find((x) => /^Adicionar$/i.test(textoDe(x)));
            b.click(); await sleep(700);
          }
          busca.value = ""; fire(busca, "input", "keyup");
          // CNAE principal: o rádio da linha com o código principal do card
          const p = codigos[0].d;
          const radios = await waitFor(() => { const r = [...document.getElementsByName("Step2.SelecaoCnaePrincipal")]; return r.length ? r : null; }, 8000);
          if (!radios) throw new Error("a lista de atividades escolhidas não apareceu");
          const daLinha = radios.find((r) => { const tr = r.closest("tr"); return tr && digits(tr.innerText).includes(p); });
          if (!daLinha) avisos.push(`Confira o CNAE principal (${codigos[0].fmt}): marquei o primeiro da lista.`);
          if (!(await marcarRadio(daLinha || radios[0]))) throw new Error(`não consegui marcar o CNAE principal ${codigos[0].fmt}`);
        } },
      { nome: "Atividade auxiliar e forma de atuação", aqui: noColetor, fn: async () => {
          if (await marcarId("Step2_SelecaoAtividadeAuxiliar_0__Checked", true, true)) {
            const sede = await waitFor(() => [...document.getElementsByName("Step2.SelecaoAtividadeAuxiliarPrincipal")].find((r) => r.value === "1" || /sede/i.test(limpaRotulo(rotuloDe(r)))), 3000);
            if (sede && !(await marcarRadio(sede))) avisos.push("Não consegui marcar “Sede” na atividade auxiliar: marque à mão.");
          }
          if (!(await marcarId("Step2_SelecaoFormaAtuacao_1__Checked", true, true))) avisos.push("Não achei a forma de atuação: marque à mão.");
          await sleep(300);
          (await campoId("btnAvancar")).click();
        } },
      { nome: "Nome empresarial e objeto social", aqui: noColetor, fn: async () => {
          await marcarId("Step3_FlagDeclaracaoConsultaNome_Checked", true);
          await marcarId("Step3_DeclaroCiencia_Checked", true);
          await preencherId("Step3_NomeEmpresarial", v("razao_sem_acento"));
          await preencherId("Step3_ObjetoSocial", v("objeto_social"));
          const fin = botaoFinalizar(); if (fin) { fin.scrollIntoView({ block: "center" }); fin.style.outline = "4px solid #ad1457"; }
        } },
      // ---- Só com "Finalizar e lançar o número sozinha" ligado (popup). Assinar/pagar/gerar guia: nunca.
      ...(auto ? [
        { nome: "Finalizar Solicitação", nav: true, aqui: noColetor, fn: async () => {
            const fin = await waitFor(botaoFinalizar, 20000);
            if (!fin) throw new Error("não achei o botão “Finalizar Solicitação” na tela");
            const { job: j } = await store.get("job");
            j.antes = numerosNaTela(); j.errosAntes = errosNaTela(); await store.set({ job: j });
            await msg({ type: "aceitarConfirm" }); // "Deseja realmente finalizar?" do navegador -> Sim
            fin.scrollIntoView({ block: "center" }); fin.click();
            await confirmarModal(4000);
          } },
        { nome: "Pegar o número e lançar no portal", aqui: () => /\.sp\.gov\.br$/i.test(location.host), fn: async () => {
            const { job: j } = await store.get("job");
            const antes = new Set(j.antes || []), errosAntes = new Set(j.errosAntes || []);
            let numero = null, erro = null;
            await waitFor(async () => {
              await confirmarModal(0);
              numero = numerosNaTela().find((n) => !antes.has(n)) || null;
              erro = (errosNaTela().find((e) => !errosAntes.has(e)) || "").replace(/[.\s]+$/, "") || null;
              return numero || erro;
            }, 90000, 1000);
            if (!numero) throw new Error(erro ? `a JUCESP não aceitou: ${erro}` : "finalizei, mas o número do protocolo não apareceu na tela em 90 s (confira na JUCESP e lance pelo popup)");
            const r = await msg({ type: "salvarViabilidade", id: j.processo.id, numero });
            if (!r.ok) throw new Error(`protocolo ${numero} gerado, mas não consegui lançar no portal: ${r.error}. Lance pelo popup`);
            j.numero = r.data; await store.set({ job: j });
          } }
      ] : [])
    ];
  }

  // =====================================================================
  // 2c) ROTEIRO DO DBE DE ABERTURA – Coletor Nacional (Receita Federal)
  // Aprendido da aula do Gustavo (02/12/2026) + regras escritas por ele. Tudo vem do card do processo,
  // exceto o contabilista (ASAP), que é sempre o mesmo. O coletor da Receita usa quadros (menu à esquerda,
  // seção à direita): cada quadro só faz as etapas que estão nele.
  // =====================================================================
  const CONTABILISTA = {
    cnpj: "63843813000163", classif: "Escritório Individual", uf: "MG", seq: "019939", tipo: "Originário", nome: "ASAP ASSESSORIA CONTABIL LTDA",
    cpfResp: "157.179.916-81", classifResp: "Profissional", ufResp: "MG", seqResp: "134456", tipoResp: "Originário",
    cep: "31255720", numero: "410", complemento: "APARTAMENTO 102", ddd: "31", tel: "82306053", email: "legalizacao@asapcont.com"
  };
  const campoSel = (sel, doc = document) => [...doc.querySelectorAll(sel)].find((e) => vis(e) && !e.disabled) || null;
  async function achar(sel, rotulo, ms = 15000) { const e = await waitFor(() => campoSel(sel), ms); if (!e) throw new Error(`não achei o campo “${rotulo || sel}”`); return e; }
  async function preencherEl(el, valor, tab = false) {
    el.scrollIntoView({ block: "center" });
    el.focus(); el.value = valor; fire(el, "input", "keyup", "change");
    if (tab) { if (!(await teclar(el, valor, "Tab"))) { el.blur(); fire(el, "blur", "focusout"); } await sleep(400); return; }
    el.blur(); fire(el, "blur", "focusout"); await sleep(250);
    if (norm(el.value) !== norm(valor) && digits(el.value) !== digits(valor)) { await teclar(el, valor, "Tab"); await sleep(400); }
  }
  async function escolherEl(el, testes, rotulo) {
    await waitFor(() => el.options.length > 1, 10000);
    const opts = [...el.options].filter((o) => o.value !== "" || o.text.trim());
    const ts = testes.filter(Boolean).map(norm);
    const o = ts.map((t) => opts.find((x) => norm(x.text) === t)).find(Boolean) ||
      ts.map((t) => opts.find((x) => norm(x.text).endsWith(t) || norm(x.text).startsWith(t))).find(Boolean) ||
      ts.map((t) => t.length >= 4 && opts.find((x) => norm(x.text).includes(t))).find(Boolean);
    if (!o) throw new Error(`a opção “${testes.filter(Boolean)[0]}” (${rotulo}) não existe. Opções: ${opts.map((x) => x.text.trim()).filter(Boolean).slice(0, 8).join(", ")}`);
    if (el.value !== o.value) { el.value = o.value; fire(el, "input", "change"); }
    await sleep(400);
  }
  async function escolherSel(sel, testes, rotulo, opcional = false) {
    const el = opcional ? await waitFor(() => campoSel(sel), 2500) : await achar(sel, rotulo);
    if (!el) return false; await escolherEl(el, testes, rotulo); return true;
  }
  async function preencherSel(sel, valor, rotulo, tab = false) { if (valor === undefined || valor === null || valor === "") return; await preencherEl(await achar(sel, rotulo), valor, tab); }
  // Caixa de marcar que pode ser desenhada por cima do campo de verdade (como as do final do coletor)
  async function marcarCaixa(cb, ligado = true) {
    if (cb.checked === ligado) return true;
    const alvo = vis(cb) ? cb : [cb.nextElementSibling, cb.parentElement, cb.closest("label,td")].find((e) => e && vis(e)) || cb;
    alvo.click(); await sleep(250);
    if (cb.checked !== ligado) { cb.click(); await sleep(150); }
    if (cb.checked !== ligado) { cb.checked = ligado; fire(cb, "input", "change"); }
    return cb.checked === ligado;
  }
  // Complemento do card ("Apt. 73, Bloco B", "BL 03 AP64"...) → [{tipo:"BLOCO", valor:"B"}, {tipo:"APARTAMENTO", valor:"73"}]
  const TIPO_COMPL = { BLOCO: "BLOCO", BLOC: "BLOCO", BL: "BLOCO", TORRE: "TORRE", TR: "TORRE", QUADRA: "QUADRA", QD: "QUADRA", LOTE: "LOTE", LT: "LOTE",
    APARTAMENTO: "APARTAMENTO", APTO: "APARTAMENTO", APT: "APARTAMENTO", AP: "APARTAMENTO", CASA: "CASA", CS: "CASA", SALA: "SALA", SL: "SALA",
    CONJUNTO: "CONJUNTO", CONJ: "CONJUNTO", CJ: "CONJUNTO", ANDAR: "ANDAR", AND: "ANDAR", LOJA: "LOJA", LJ: "LOJA", BOX: "BOX", FUNDOS: "FUNDOS", FDS: "FUNDOS" };
  const ORDEM_COMPL = ["BLOCO", "TORRE", "QUADRA", "LOTE"];
  function partesComplementoDbe(txt) {
    const t = norm(txt).replace(/[,;]/g, " ");
    const re = /\b(BLOCO|BLOC|BL|TORRE|TR|QUADRA|QD|LOTE|LT|APARTAMENTO|APTO|APT|AP|CASA|CS|SALA|SL|CONJUNTO|CONJ|CJ|ANDAR|AND|LOJA|LJ|BOX|FUNDOS|FDS)\.?\s*([A-Z0-9][A-Z0-9\-\/]*)?/g;
    const out = []; let m;
    while ((m = re.exec(t))) out.push({ tipo: TIPO_COMPL[m[1]], valor: (m[2] || "").trim() });
    out.sort((a, b) => (ORDEM_COMPL.includes(b.tipo) ? 1 : 0) - (ORDEM_COMPL.includes(a.tipo) ? 1 : 0));
    return out.length ? out : null;
  }
  async function complementoDbe(txt, avisos, quem) {
    if (!txt) return;
    const partes = partesComplementoDbe(txt);
    if (!partes) { avisos.push(`Complemento “${txt}” (${quem}) não começa com APTO/BLOCO/SALA…: preencha à mão.`); return; }
    const btn = await achar("#btnComplemGroup", "botão … do complemento");
    btn.click();
    await waitFor(() => campoSel("[name=tipoComplemento]"), 8000);
    for (let i = 0; i < partes.length; i++) {
      let sels = [...document.getElementsByName("tipoComplemento")].filter(vis);
      if (i >= sels.length) {
        // procura um botão de adicionar outra linha no pop-up
        const pop = sels[0] && (sels[0].closest(".modal,[role=dialog],.ui-dialog,.popover") || sels[0].closest("form") || document);
        const add = pop && [...pop.querySelectorAll("button,a,input[type=button]")].find((b) => vis(b) && b.id !== "btnSaveComp" && /^\+$|adicionar|incluir|novo/i.test(textoDe(b) || b.title || ""));
        if (add) { add.click(); await waitFor(() => [...document.getElementsByName("tipoComplemento")].filter(vis).length > i, 4000); }
        sels = [...document.getElementsByName("tipoComplemento")].filter(vis);
      }
      const sel = sels[Math.min(i, sels.length - 1)];
      const descs = [...document.querySelectorAll("[name=descricaoComplemento],#descricaoComplemento")].filter(vis);
      const desc = descs[Math.min(i, descs.length - 1)];
      await escolherEl(sel, [partes[i].tipo], "tipo de complemento");
      if (desc && partes[i].valor) await preencherEl(desc, partes[i].valor);
    }
    const salvar = await achar("#btnSaveComp", "botão verde Salvar do complemento");
    salvar.click(); await sleep(900);
  }
  // CEP + Tab; se a Receita não trouxer o endereço, preenche pelo card
  async function enderecoDbe(suf, d, avisos, quem) {
    await preencherSel(`#cep${suf}`, digits(d.cep), `CEP (${quem})`, true);
    const logr = await waitFor(() => { const e = campoSel(`#logradouro${suf}`); return e && e.value.trim() ? e : null; }, 7000, 300);
    if (!logr) {
      avisos.push(`O CEP de ${quem} não trouxe o endereço: preenchi pelo card, confira.`);
      if (d.tipo) await escolherSel(`[name=descricaoTipoLogradouro${suf}]`, [d.tipo], "tipo de logradouro", true).catch(() => {});
      if (d.logradouro) await preencherSel(`#logradouro${suf}`, d.logradouro, "logradouro").catch(() => {});
      if (d.bairro) await preencherSel(`#bairro${suf}`, d.bairro, "bairro").catch(() => {});
      if (d.municipio) await preencherSel(`[name=nomeMunicipio${suf}]`, d.municipio, "município").catch(() => {});
    }
    await preencherSel(`#numero${suf}`, d.numero, `número (${quem})`);
    await complementoDbe(d.complemento, avisos, quem);
  }
  // Pendências vermelhas na tela (em qualquer quadro da página)
  function documentos() {
    const docs = [];
    const andar = (w) => { try { if (w.document) docs.push(w.document); } catch (_) { return; } for (let i = 0; i < w.frames.length; i++) andar(w.frames[i]); };
    try { andar(window.top); } catch (_) { andar(window); }
    return docs;
  }
  function pendenciasVermelhas() {
    const achadas = [];
    for (const doc of documentos()) {
      const win = doc.defaultView; if (!win || !doc.body) continue;
      for (const el of doc.querySelectorAll("img,i,span,svg,td,li,div,font")) {
        const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
        const marca = ((el.getAttribute("src") || "") + " " + (el.getAttribute("class") || "") + " " + (el.getAttribute("title") || "") + " " + (el.getAttribute("alt") || "")).toLowerCase();
        let vermelho = /erro|error|vermelh|impediment|bloque|danger|fa-times-circle|pendencia-grave/.test(marca) && !/advert|warning|alert-warning|amarel/.test(marca);
        if (!vermelho && el.childElementCount === 0 && (el.textContent || "").trim().length <= 3) {
          const m = (win.getComputedStyle(el).color || "").match(/(\d+),\s*(\d+),\s*(\d+)/);
          if (m && +m[1] > 170 && +m[2] < 80 && +m[3] < 80) vermelho = true;
        }
        if (!vermelho) continue;
        const linha = (el.closest("tr,li,p") || el.parentElement || el).innerText.replace(/\s+/g, " ").trim();
        if (linha && linha.length > 3 && !achadas.includes(linha)) achadas.push(linha.slice(0, 160));
      }
    }
    return achadas.slice(0, 6);
  }
  const textoTodos = () => documentos().map((d) => (d.body && d.body.innerText) || "").join("\n");
  class Pausa extends Error {}

  // Texto que vem DEPOIS de uma bolinha/caixa (até o próximo campo)
  function textoDepois(inp) {
    if (inp.id) { const ls = [...document.querySelectorAll(`label[for="${CSS.escape(inp.id)}"]`)]; if (ls.length === 1 && ls[0].innerText.trim()) return limpaRotulo(ls[0].innerText); }
    let t = "", n = inp.nextSibling;
    while (n && t.length < 80) {
      if (n.nodeType === 1 && (n.matches("input,select,textarea") || n.querySelector("input,select,textarea"))) break;
      t += " " + (n.textContent || ""); n = n.nextSibling;
    }
    t = t.replace(/\s+/g, " ").trim();
    if (!t && inp.parentElement && inp.parentElement.tagName === "LABEL") t = inp.parentElement.innerText.trim();
    return limpaRotulo(t);
  }
  // Sócio na lista do QSA: o elemento mais "fundo" com o nome (ou o CPF), sem a lixeira
  function socioNaLista(nome, cpf) {
    const n = norm(nome), d = digits(cpf);
    const cands = [...document.querySelectorAll("a,span,td,div,strong,b,p")].filter((e) => vis(e) && (e.innerText || "").length < 200 && !e.querySelector(".fa-trash,[class*=trash],[class*=lixeira],[title*=xclu]"));
    const porNome = n && cands.filter((e) => norm(e.innerText) === n || norm(e.innerText).startsWith(n + " ")).sort((a, b) => a.innerText.length - b.innerText.length)[0];
    const porCpf = d.length === 11 && cands.filter((e) => digits(e.innerText).includes(d)).sort((a, b) => a.innerText.length - b.innerText.length)[0];
    const alvo = porNome || porCpf;
    return alvo ? (alvo.closest("a") || alvo) : null;
  }

  // Listas de escolha do Coletor Nacional: acha o TEXTO do rótulo ("UF", "Município", "Natureza Jurídica")
  // e usa a caixa logo abaixo dele, com clique de mouse de verdade — funciona com qualquer tipo de lista.
  function rotuloNaTela(reRotulo) {
    return [...document.querySelectorAll("label,span,div,p,strong,b,legend,h4,h5")]
      .find((e) => vis(e) && reRotulo.test((e.textContent || "").trim()) && (e.textContent || "").trim().length < 40 && ![...e.children].some((f) => reRotulo.test((f.textContent || "").trim()))) || null;
  }
  function caixaAbaixo(lab) {
    if (lab.htmlFor && document.getElementById(lab.htmlFor)) return document.getElementById(lab.htmlFor);
    const r = lab.getBoundingClientRect();
    for (const dy of [14, 22, 30, 40]) {
      const el = document.elementFromPoint(r.left + 12, r.bottom + dy);
      if (el && el !== lab && !lab.contains(el) && el.tagName !== "BODY") {
        return el.closest("select,ng-select,.ng-select,p-dropdown,.p-dropdown,mat-select,.br-select,[role=combobox],.select,.dropdown") || el;
      }
    }
    return null;
  }
  const textoCaixa = (cx) => cx ? (cx.tagName === "SELECT" ? (cx.value && cx.selectedOptions[0] ? cx.selectedOptions[0].text : "") : ([...cx.querySelectorAll("input")].map((i) => i.value).join(" ") + " " + (cx.innerText || "")).trim()) : "";
  async function cliqueMouse(el) {
    el.scrollIntoView({ block: "center" }); await sleep(250);
    const r = el.getBoundingClientRect();
    let x = r.left + Math.min(r.width / 2, 60), y = r.top + r.height / 2, ok = null;
    // dentro de um quadro (iframe), a posição precisa ser somada à do quadro na tela inteira
    try {
      let w = window;
      while (w !== w.top) { const fe = w.frameElement; if (!fe) throw new Error("quadro de outro site"); const fr = fe.getBoundingClientRect(); x += fr.left + fe.clientLeft; y += fr.top + fe.clientTop; w = w.parent; }
      ok = await msg({ type: "realClick", x, y });
    } catch (_) { ok = null; }
    if (!ok || !ok.ok) el.click();
    await sleep(600);
  }
  // Links "javascript:funcao(...)" (ex.: Dados do Sócio → iniciaDetalheQsa('qsaDadosSocio', 0)): o Chrome
  // bloqueia esse clique vindo da extensão, então a função é chamada na própria página.
  let _seqClique = 0;
  async function clicarNaPagina(el) {
    const tag = "c" + Date.now() + "_" + (++_seqClique); el.setAttribute("data-cr-clique", tag);
    const r = await msg({ type: "chamarNaPagina", sel: `[data-cr-clique="${tag}"]` });
    if (!r || !r.ok) el.click();
    await sleep(900);
  }
  async function escolherLista(reRotulo, testes, rotulo, avisos = []) {
    const ts = testes.filter(Boolean).map(norm);
    const bate = (txt) => { const n = norm(txt); return ts.some((t) => n === t || n.startsWith(t + " ") || n.endsWith(" " + t) || (t.length >= 4 && n.includes(t))); };
    const lab = await waitFor(() => rotuloNaTela(reRotulo), 8000);
    if (!lab) throw new Error(`não achei o texto “${rotulo}” na primeira tela`);
    // a caixa pode estar bloqueada até escolher a anterior (ex.: Município depois da UF)
    const caixa = await waitFor(() => { const cx = caixaAbaixo(lab); return cx && !cx.disabled && !/disabled/i.test(cx.className || "") && cx.getAttribute("aria-disabled") !== "true" && !(cx.querySelector && cx.querySelector("input:disabled")) ? cx : null; }, 8000, 400);
    if (!caixa) throw new Error(`a caixa de “${rotulo}” não está disponível`);
    if (bate(textoCaixa(caixa))) return; // já está certo
    if (caixa.tagName === "SELECT") { await escolherEl(caixa, testes, rotulo); return; }
    const opcoes = () => [...document.querySelectorAll("[role=option],.br-item,mat-option,.ng-option,.p-dropdown-item,.dropdown-item,li")].filter((o) => vis(o) && (o.innerText || "").trim() && (o.innerText || "").length < 120 && !o.contains(caixa));
    const achaOpcao = () => opcoes().find((o) => ts.some((t) => norm(o.innerText) === t)) || opcoes().find((o) => bate(o.innerText));
    await cliqueMouse(caixa);
    let op = await waitFor(achaOpcao, 2500, 250);
    if (!op) { // lista grande: digita para filtrar no campo que ficou com o cursor
      const foco = document.activeElement;
      if (foco && /^(INPUT|TEXTAREA)$/.test(foco.tagName)) { await teclar(foco, testes.filter(Boolean)[0].split(" ")[0]); op = await waitFor(achaOpcao, 3000, 250); }
    }
    if (!op) throw new Error(`abri a lista “${rotulo}”, mas não achei “${testes.filter(Boolean)[0]}”. Escolha à mão e me mande um print com essa lista aberta`);
    await cliqueMouse(op.querySelector("label") || op);
    if (!bate(textoCaixa(caixaAbaixo(lab)))) { const op2 = achaOpcao(); if (op2) { op2.click(); await sleep(600); } }
    if (!bate(textoCaixa(caixaAbaixo(lab)))) avisos.push(`Confira a lista “${rotulo}” na primeira tela.`);
  }

  function etapasDbe(D, avisos, auto) {
    const v = (k) => D[k] || "";
    const noColetorNac = () => /redesimservicos\.rfb\.gov\.br/i.test(location.host);
    const noCad = () => /receita\.fazenda\.gov\.br$/i.test(location.host);
    const linkMenu = (re) => [...document.querySelectorAll("a")].find((a) => vis(a) && re.test(textoDe(a)));
    // Menu lateral do coletor (FCPJ: Eventos, Identificação… Contabilista; QSA: Quadro de Sócios)
    const temMenu = () => noCad() && !!linkMenu(/^(Identifica[cç][aã]o|Dados para Contato|Contabilista|Quadro de S[óo]cios|Porte da Empresa)$/i);
    // “Verificar Pendências” e “Finalizar Preenchimento” podem estar em qualquer lugar da tela (não no menu lateral)
    const acao = (id, re) => { const e = document.getElementById(id); if (e && vis(e)) return e; return [...document.querySelectorAll("a,button,input[type=button],input[type=submit]")].find((x) => vis(x) && re.test(textoDe(x))) || null; };
    const btVerificar = () => noCad() ? acao("verificarPendencias", /^Verificar Pend[eê]ncias$/i) : null;
    const btFinalizar = () => noCad() ? acao("finalizacao", /^Finalizar Preenchimento$/i) : null;
    const socio = (n) => ({ cep: v(`socio_${n}_cep`), numero: v(`socio_${n}_numero`), complemento: v(`socio_${n}_complemento`), tipo: v(`socio_${n}_tipo_logr`), logradouro: v(`socio_${n}_logradouro`), bairro: v(`socio_${n}_bairro`), municipio: v(`socio_${n}_municipio`) });
    const protocolo = () => [...document.querySelectorAll("input")].find((i) => vis(i) && /protocolo/i.test(limpaRotulo(rotuloDe(i)) + " " + (i.getAttribute("formcontrolname") || "") + " " + (i.placeholder || "")));
    // abre uma seção pelo menu (quadro do menu) e preenche (quadro da seção)
    const secao = (nome, reMenu, chave, preencher) => [
      { nome: `Abrir “${nome}”`, nav: true, menu: true, aqui: () => temMenu() && !campoSel(chave), fn: async () => { const a = await waitFor(() => linkMenu(reMenu), 10000); if (!a) throw new Error(`não achei “${nome}” no menu`); a.click(); } },
      { nome, aqui: () => noCad() && !!campoSel(chave), fn: async () => { await msg({ type: "aceitarAlerta" }); await preencher(); } }
    ];
    const qtd = parseInt(v("qtd_socios") || "1", 10) || 1;
    const botaoNovoSocio = () => document.getElementById("btNovoSocio") || [...document.querySelectorAll("a,button,input[type=button]")].find((x) => vis(x) && /novo s[óo]cio/i.test(textoDe(x) + " " + (x.value || ""))) || null;
    const botaoEnderecoSocio = () => [...document.querySelectorAll("a,button,input[type=button]")].find((x) => vis(x) && /endere[cç]o do s[óo]cio/i.test(textoDe(x))) || null;
    const campoPorRotulo = (re) => [...document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio])")].find((i) => vis(i) && !i.disabled && re.test(limpaRotulo(rotuloDe(i)))) || null;
    // Formulário "Identificação do Sócio/Administrador": natureza → (libera) qualificação 49 e participação
    const dadosSocioQsa = async (n, novo) => {
      await escolherSel("[name=naturezaEventoSocio]", ["Entrada de sócio/administrador", "Entrada de sócio"], "natureza do evento");
      if (novo) {
        const cpf = await achar("#cpfCnpjSocio", `CPF do sócio ${n}`); if (digits(cpf.value) !== digits(v(`socio_${n}_cpf`))) await preencherEl(cpf, v(`socio_${n}_cpf`), true);
        await sleep(800);
        const nome = await achar("#nomeSocio", `nome do sócio ${n}`); if (norm(nome.value) !== norm(v(`socio_${n}_nome`))) await preencherEl(nome, v(`socio_${n}_nome`));
      }
      await escolherSel("[name=qualificacaoSocio]", ["49 Sócio-Administrador", "49 - Sócio-Administrador", "Sócio-Administrador"], "qualificação do sócio");
      await preencherSel("#valorParticipacaoTotalSocio", v(`socio_${n}_participacao`) || v("capital_social_2c"), `participação do sócio ${n} (R$)`);
    };
    // Endereço do sócio novo: CEP + Tab, número, complemento e "não residente no exterior"
    const enderecoSocioQsa = async (n) => {
      const pausa = (o) => new Pausa(`Sócio ${n} (${v(`socio_${n}_nome`)}): ${o} Preencha à mão (CEP ${v(`socio_${n}_cep`)}, nº ${v(`socio_${n}_numero`)}${v(`socio_${n}_complemento`) ? ", " + v(`socio_${n}_complemento`) : ""}; não residente no exterior), salve e clique em Continuar aqui.`);
      const ext = [...document.querySelectorAll("input[type=radio],input[type=checkbox]")].filter((r) => vis(r) || (r.nextSibling && r.parentElement && vis(r.parentElement)));
      const naoExt = ext.find((r) => /^N[ãa]o$/i.test(textoDepois(r)) && /exterior/i.test((r.closest("div,fieldset,tr,td") || document.body).innerText));
      if (naoExt && !naoExt.checked) await marcarRadio(naoExt);
      const cep = campoPorRotulo(/^CEP$/i); if (!cep) throw pausa("não achei o CEP do endereço.");
      await preencherEl(cep, digits(v(`socio_${n}_cep`)), true);
      await waitFor(() => { const l = campoPorRotulo(/^Logradouro$/i); return l && l.value.trim(); }, 7000, 300);
      const num = campoPorRotulo(/^N[úu]mero$/i); if (!num) throw pausa("não achei o campo Número.");
      await preencherEl(num, v(`socio_${n}_numero`));
      if (v(`socio_${n}_complemento`)) { if (campoSel("#btnComplemGroup")) await complementoDbe(v(`socio_${n}_complemento`), avisos, `sócio ${n}`); else avisos.push(`Complemento do sócio ${n} não preenchido: confira.`); }
    };
    // botão que salva o endereço e volta para a lista (clicado numa etapa própria, porque troca de página)
    const botaoSalvarEndSocio = () => [...document.querySelectorAll("button,a,input[type=button],input[type=submit]")].find((b) => vis(b) && /^(salvar|gravar|confirmar|ir para lista de qsa)$/i.test(textoDe(b))) || null;
    const linkDados = () => [...document.querySelectorAll("a")].find((x) => vis(x) && (/qsaDadosSocio/.test(x.getAttribute("href") || "") || /^Dados do S[óo]cio$/i.test(textoDe(x)))) || null;
    return [
      { nome: "Início do DBE (UF, município, natureza e protocolo)", nav: true, aqui: () => noColetorNac() && !!protocolo(), fn: async () => {
          for (const id of ["certificado", "domiciliadaNoExterior"]) { const cb = document.getElementById(id); if (cb && cb.checked) await marcarCaixa(cb, false); }
          // UF e município do endereço da empresa no card ("Cidade/UF"; sem UF = São Paulo)
          const UFS = { AC: "ACRE", AL: "ALAGOAS", AP: "AMAPA", AM: "AMAZONAS", BA: "BAHIA", CE: "CEARA", DF: "DISTRITO FEDERAL", ES: "ESPIRITO SANTO", GO: "GOIAS", MA: "MARANHAO", MT: "MATO GROSSO", MS: "MATO GROSSO DO SUL", MG: "MINAS GERAIS", PA: "PARA", PB: "PARAIBA", PR: "PARANA", PE: "PERNAMBUCO", PI: "PIAUI", RJ: "RIO DE JANEIRO", RN: "RIO GRANDE DO NORTE", RS: "RIO GRANDE DO SUL", RO: "RONDONIA", RR: "RORAIMA", SC: "SANTA CATARINA", SP: "SAO PAULO", SE: "SERGIPE", TO: "TOCANTINS" };
          const [munNome, ufSig] = String(v("municipio") || "São Paulo").split("/").map((x) => norm(x));
          const uf = UFS[ufSig] ? ufSig : "SP";
          const mun = munNome || "SAO PAULO";
          await escolherLista(/^UF\b/i, [UFS[uf], uf], "UF", avisos);
          await escolherLista(/^Munic[ií]pio/i, [mun], "Município", avisos);
          await escolherLista(/^Natureza/i, [digits(v("natureza_codigo")), norm(String(v("natureza_juridica")).replace(/^[\d\-\s]+-\s*/, "")), "SOCIEDADE EMPRESARIA LIMITADA"], "Natureza Jurídica", avisos);
          const inp = protocolo(); await escrever(inp, v("numero_viabilidade"), true);
          if (inp.value.replace(/\s/g, "") !== v("numero_viabilidade")) throw new Error("não consegui escrever o protocolo da viabilidade");
          await clicarTexto(/^Continuar$/i, "button,a,input[type=button],input[type=submit]");
        } },
      { nome: "CPF do sócio 1 (responsável)", nav: true, aqui: () => noCad() && !!campoSel("#cpfResponsavel"), fn: async () => {
          await preencherSel("#cpfResponsavel", v("socio_1_cpf"), "CPF do responsável");
          (await achar("#btn_ok", "botão RECUPERAR")).click();
        } },
      ...secao("Identificação", /^Identifica[cç][aã]o$/i, "#capitalSocial", async () => {
        const nao = await waitFor(() => [...document.querySelectorAll("button,a,input[type=button]")].find((b) => vis(b) && /^N[ÃA]O$/i.test(textoDe(b))), 4000);
        if (nao) { nao.click(); await sleep(600); }
        // trava de segurança (principalmente quando continua um DBE já começado): a tela é desta empresa?
        const nomeTela = (document.getElementById("nomeEmpresarialEstab") || {}).value || "";
        const base = (t) => norm(t).replace(/\b(LTDA|EIRELI|ME|EPP|S\/?A|SOCIEDADE|LIMITADA)\b/g, "").replace(/[^A-Z0-9]/g, "");
        if (nomeTela && base(nomeTela) && base(v("razao_social")) && base(nomeTela) !== base(v("razao_social")))
          throw new Error(`a tela aberta é do DBE de “${nomeTela}”, não de “${v("razao_social")}”. Parei para não preencher a empresa errada`);
        await preencherSel("#capitalSocial", v("capital_social_2c"), "Capital Social");
        if (v("nome_fantasia_card")) await preencherSel("#nomeFantasiaEstab", v("nome_fantasia_card"), "Nome Fantasia");
      }),
      ...secao("Dados para Contato", /^Dados para Contato$/i, "#ddd1Estab", async () => {
        await preencherSel("#ddd1Estab", v("tel_ddd"), "DDD"); await preencherSel("#telefone1Estab", v("tel_8"), "Telefone 1");
        await preencherSel("#emailEstab", v("email"), "Correio Eletrônico");
        await enderecoDbe("Correspondencia", socio(1), avisos, "correspondência (endereço do sócio 1)");
      }),
      ...secao("Representante/Preposto", /^Representante\s*\/\s*Preposto$/i, "#nomeRespPj", async () => {
        const rep = [...document.getElementsByName("REPRESENTANTE_PREPOSTO")].find((r) => /^Representante$/i.test(limpaRotulo(rotuloDe(r))));
        if (rep && !rep.checked) await marcarRadio(rep);
        const cpf = campoSel("#cpfRespPj"); if (cpf && !digits(cpf.value)) await preencherEl(cpf, v("socio_1_cpf"));
        await preencherSel("#nomeRespPj", v("socio_1_nome"), "Nome do Representante");
        await escolherSel("[name=qualificacaoRespPj]", ["49 - Sócio-Administrador", "Sócio-Administrador"], "qualificação do representante");
      }),
      ...secao("Endereço do Representante", /^Endere[cç]o do Representante/i, "#cepRepresentante", async () => {
        await enderecoDbe("Representante", socio(1), avisos, "representante (sócio 1)");
        await preencherSel("#dddRepresentante", v("socio_1_tel_ddd"), "DDD do representante"); await preencherSel("#telefoneRepresentante", v("socio_1_tel_8"), "Telefone do representante");
        await preencherSel("#emailRepresentante", v("socio_1_email"), "e-mail do representante");
      }),
      ...secao("Porte da Empresa", /^Porte da Empresa$/i, "[name=porteSimples]", async () => {
        // no coletor o texto de cada opção vem DEPOIS da bolinha ("◯ Microempresa ◯ Empresa de Pequeno Porte")
        const quer = /^EPP\b/i.test(v("enquadramento")) ? /pequeno porte/i : /^micro\s*empresa$/i;
        const r = [...document.getElementsByName("porteSimples")].find((x) => quer.test(textoDepois(x)));
        if (!r) throw new Error("não achei a opção de porte " + (v("enquadramento") || "Microempresa"));
        if (!(await marcarRadio(r))) throw new Error("não consegui marcar o porte da empresa");
      }),
      ...secao("Contabilista", /^Contabilista$/i, "#cpfCnpjContab", async () => {
        const K = CONTABILISTA;
        await preencherSel("#cpfCnpjContab", K.cnpj, "CNPJ do contabilista");
        await escolherSel("#classifCrcContab,[name=classifCrcContab]", [K.classif], "classificação CRC");
        await escolherSel("[name=ufCrcContab]", [K.uf], "UF CRC");
        const ok = await waitFor(() => [...document.querySelectorAll("button,input[type=button]")].find((b) => vis(b) && /^OK$/i.test(textoDe(b))), 2500);
        if (ok) { ok.click(); await sleep(1200); }
        await preencherSel("#sequencialCrcContab", K.seq, "SEQ CRC"); await escolherSel("[name=tipoCrcContab]", [K.tipo], "tipo CRC");
        await preencherSel("#nomeEmpresarialContab", K.nome, "nome do contabilista");
        await preencherSel("#cpfRespContab", K.cpfResp, "CPF do contador responsável");
        await escolherSel("[name=classiCrcRespContab]", [K.classifResp], "classificação CRC (responsável)", true);
        await escolherSel("[name=ufCrcRespContab]", [K.ufResp], "UF CRC (responsável)");
        await preencherSel("#sequencialCrcRespContab", K.seqResp, "SEQ CRC (responsável)"); await escolherSel("[name=tipoCrcRespContab]", [K.tipoResp], "tipo CRC (responsável)");
      }),
      ...secao("Endereço do Contabilista", /^Endere[cç]o do Contabilista/i, "#cepContabilista", async () => {
        const K = CONTABILISTA;
        await enderecoDbe("Contabilista", { cep: K.cep, numero: K.numero, complemento: K.complemento }, avisos, "contabilista");
        await preencherSel("#dddContabilista", K.ddd, "DDD do contabilista"); await preencherSel("#telefoneContabilista", K.tel, "telefone do contabilista");
        await preencherSel("#emailContabilista", K.email, "e-mail do contabilista");
      }),
      { nome: "Abrir “Quadro de Sócios”", nav: true, menu: true, aqui: () => temMenu() && !campoSel("[name=naturezaEventoSocio]"), fn: async () => { const a = await waitFor(() => linkMenu(/^Quadro de S[óo]cios$/i), 10000); if (!a) throw new Error("não achei “Quadro de Sócios” no menu"); a.click(); } },
      // na lista de sócios, o clicável é o NOME (fica rosa ao passar o mouse); procura pelo nome ou pelo CPF
      // Clicar no nome do sócio abre, na própria tela, “Dados do Sócio”; depois disso vem o formulário
      { nome: "Abrir os dados do sócio 1", nav: true, aqui: () => noCad() && !campoSel("[name=naturezaEventoSocio]") && !!(linkDados() || socioNaLista(v("socio_1_nome"), v("socio_1_cpf"))), fn: async () => {
          if (!linkDados()) {
            const s = socioNaLista(v("socio_1_nome"), v("socio_1_cpf"));
            if (!s) throw new Error(`não achei ${v("socio_1_nome")} (${v("socio_1_cpf")}) na lista de sócios`);
            s.click(); // abre o painel recolhido do sócio (onde ficam “Dados do Sócio” e “Endereço do Sócio”)
            if (!(await waitFor(() => linkDados() || campoSel("[name=naturezaEventoSocio]"), 4000, 250))) { await cliqueMouse(s); await waitFor(() => linkDados() || campoSel("[name=naturezaEventoSocio]"), 5000, 250); }
          }
          const d = linkDados(); if (d) await clicarNaPagina(d);
        } },
      { nome: "Dados do Sócio 1", nav: true, aqui: () => noCad() && !campoSel("[name=naturezaEventoSocio]") && !!linkDados(), fn: async () => { await clicarNaPagina(linkDados()); } },
      { nome: "Sócio 1: entrada, qualificação e participação", aqui: () => noCad() && !!campoSel("[name=naturezaEventoSocio]"), fn: async () => {
          await dadosSocioQsa(1, false);
        } },
      // Mais sócios: Ir para lista de QSA → Novo sócio/administrador → dados → endereço (um por um)
      ...Array.from({ length: Math.max(0, qtd - 1) }, (_, k) => k + 2).flatMap((n) => [
        { nome: `Voltar para a lista de QSA (sócio ${n})`, nav: true, aqui: () => noCad() && !!campoSel("#botaoListaQsa"), fn: async () => { (await achar("#botaoListaQsa", "IR PARA LISTA DE QSA")).click(); } },
        { nome: `Novo sócio ${n}`, nav: true, aqui: () => noCad() && !campoSel("[name=naturezaEventoSocio]") && !!botaoNovoSocio(), fn: async () => { await clicarNaPagina(botaoNovoSocio()); } },
        { nome: `Sócio ${n}: dados (${v(`socio_${n}_nome`)})`, aqui: () => noCad() && !!campoSel("[name=naturezaEventoSocio]"), fn: async () => { await dadosSocioQsa(n, true); } },
        { nome: `Sócio ${n}: abrir endereço`, nav: true, aqui: () => noCad() && !!botaoEnderecoSocio(), fn: async () => { await clicarNaPagina(botaoEnderecoSocio()); } },
        { nome: `Sócio ${n}: endereço`, aqui: () => noCad() && !campoSel("[name=naturezaEventoSocio]") && !!campoPorRotulo(/^CEP$/i), fn: async () => { await enderecoSocioQsa(n); } },
        { nome: `Sócio ${n}: salvar e voltar para a lista`, nav: true, aqui: () => noCad() && !campoSel("[name=naturezaEventoSocio]") && !!campoPorRotulo(/^CEP$/i) && !!botaoSalvarEndSocio(), fn: async () => { await clicarNaPagina(botaoSalvarEndSocio()); } }
      ]),
      { nome: "Verificar Pendências", menu: true, aqui: () => !!btVerificar(), fn: async () => {
          const b = btVerificar();
          if (!b) throw new Error("não achei “Verificar Pendências”");
          b.click(); await sleep(4500);
          const vermelhas = pendenciasVermelhas();
          if (vermelhas.length) throw new Error("o coletor mostrou PENDÊNCIA (vermelho): " + vermelhas.join(" | ") + ". Parei sem transmitir");
          await fecharAvisosEsperar();
        } },
      { nome: "Finalizar Preenchimento", nav: true, menu: true, aqui: () => !!btFinalizar(), fn: async () => {
          btFinalizar().click();
        } },
      { nome: "Ciência e CNAEs", aqui: () => noCad() && !!(campoSel("#btTransmitir") || document.getElementsByName("condicaoAtividade").length || document.getElementsByName("condicaoEstabelecimento").length), fn: async () => {
          for (const cb of document.getElementsByName("condicaoEstabelecimento")) if (!(await marcarCaixa(cb, true))) throw new Error("não consegui marcar “Manifesto ciência… SIM”");
          const ativ = [...document.getElementsByName("condicaoAtividade")];
          for (const cb of ativ) await marcarCaixa(cb, true);
          const faltam = ativ.filter((cb) => !cb.checked).length;
          if (faltam) throw new Error(`${faltam} CNAE(s) ficaram sem marcar na finalização`);
          const t = campoSel("#btTransmitir"); if (t) { t.scrollIntoView({ block: "center" }); t.style.outline = "4px solid #ad1457"; }
        } },
      ...(auto ? [
        { nome: "Transmitir", nav: true, menu: true, aqui: () => noCad() && !!campoSel("#btTransmitir"), fn: async () => {
            const { job: j } = await store.get("job"); j.textoAntes = textoTodos().slice(0, 20000); await store.set({ job: j });
            await msg({ type: "aceitarConfirm" });
            (await achar("#btTransmitir", "TRANSMITIR")).click();
            await confirmarModal(4000);
          } },
        { nome: "Conferir transmissão e atualizar o portal", menu: true, aqui: () => noCad() && window === window.top, fn: async () => {
            let ok = false, erro = null;
            await waitFor(async () => {
              await confirmarModal(0);
              const t = textoTodos();
              ok = /transmitid[oa]|transmiss[aã]o (realizada|efetuada|conclu)|com sucesso|recibo de entrega|n[uú]mero do recibo|foi recebid/i.test(t);
              erro = (errosNaTela()[0] || null);
              return ok || erro;
            }, 90000, 1500);
            if (!ok) throw new Error(erro ? `a Receita não aceitou: ${erro}` : "cliquei em Transmitir, mas não vi a confirmação em 90 s. Confira no coletor e mude o DBE no portal à mão");
            const { job: j } = await store.get("job");
            const r = await msg({ type: "salvarDbe", id: j.processo.id });
            if (!r.ok) throw new Error(`DBE transmitido, mas não consegui atualizar o portal: ${r.error}. Mude o DBE para Em análise à mão`);
            j.concluidoTexto = `${j.processo.razao}: DBE transmitido e marcado como Em análise no portal.`; await store.set({ job: j });
          } }
      ] : [])
    ];
  }

  // Números de protocolo na tela (3 letras + 10 números, ex.: SPN2633893093); os "SP…" vêm primeiro
  function numerosNaTela() {
    const t = (document.body && document.body.innerText) || "";
    const todos = [...new Set(t.match(/\b[A-Z]{3}\d{10}\b/g) || [])];
    return todos.filter((n) => n.startsWith("SP")).concat(todos.filter((n) => !n.startsWith("SP")));
  }
  // Mensagens de erro/validação visíveis
  function errosNaTela() {
    return [...document.querySelectorAll(".validation-summary-errors li,.field-validation-error,.alert-danger,.toast-error,.swal2-html-container,.text-danger,.error,[role=alert]")]
      .filter(vis).map((e) => e.innerText.replace(/\s+/g, " ").trim()).filter((t) => t.length >= 8).slice(0, 5);
  }
  // Janela de confirmação da própria página ("Deseja finalizar?") -> Sim / Confirmar / OK
  // Avisos/comunicados por cima da tela (ex.: "Comunicado importante" do Portal Facilita/JUCESP):
  // clica em Fechar ou no ×. Não mexe em janelas que perguntam algo ("Deseja…?") nem em formulários.
  function fecharAvisos() {
    const modais = [...document.querySelectorAll(".modal.show,.modal.in,.modal[style*='display: block'],[role=dialog],.swal2-popup,.ui-dialog,.bootbox")]
      .filter((m) => vis(m) && !m.closest("#cristina-painel"));
    let fechou = false;
    for (const m of modais) {
      if (m.querySelector("input:not([type=hidden]):not([type=checkbox]),select,textarea")) continue;
      if (/deseja|confirma|tem certeza|aten[cç][aã]o:.*\?|\?\s*$/i.test((m.innerText || "").trim())) continue;
      const btn = [...m.querySelectorAll("button,a,input[type=button]")].find((b) => vis(b) && /^(fechar|ok,? entendi|entendi|×|x)$/i.test(textoDe(b)))
        || [...m.querySelectorAll(".close,.btn-close,[data-dismiss='modal'],[data-bs-dismiss='modal'],.ui-dialog-titlebar-close,[aria-label='Close'],[aria-label='Fechar']")].find(vis);
      if (btn) { btn.click(); fechou = true; }
    }
    return fechou;
  }
  async function fecharAvisosEsperar() { if (fecharAvisos()) await sleep(800); }
  async function confirmarModal(ms) {
    const achar = () => [...document.querySelectorAll(".modal.show button,.modal.in button,.swal2-confirm,.ui-dialog button,[role=dialog] button,.bootbox button")]
      .find((b) => vis(b) && /^(sim|confirmar|ok|finalizar|continuar)$/i.test(textoDe(b)));
    const b = ms ? await waitFor(achar, ms, 200) : achar();
    if (b) { b.click(); await sleep(800); return true; }
    return false;
  }

  async function executarRoteiro() {
    for (;;) {
      const { job } = await store.get("job");
      if (!job || !job.ativo) return;
      const D = Object.fromEntries((job.dic || []).map((x) => [x.chave, x.valor]));
      const avisos = job.log || [];
      const dbe = job.roteiro === "dbe_abertura";
      const etapas = dbe ? etapasDbe(D, avisos, !!job.autoFinalizar) : etapasAbertura(D, avisos, !!job.autoFinalizar);
      if (job.tabId && job.tabId !== (await meuTab())) {
        // Outra aba é a da Cristina. Se ESTA aba está na tela que ela precisa agora (ex.: o login do gov.br
        // abriu o Redesim numa aba nova), pede para assumir o trabalho. Quem decide é o background.
        const serve = job.passo < etapas.length && (etapas[job.passo].aqui() ||
          (() => { const prox = etapas.findIndex((e, i) => i > job.passo && e.aqui()); return prox > job.passo && etapas.slice(job.passo, prox).every((e) => e.nav); })());
        if (!serve) return;
        const r = await msg({ type: "assumir" });
        if (!r.ok || !r.data) return;
        continue; // agora esta aba é a dela
      }
      if (job.pausado) { // esperando o Gustavo fazer algo à mão (ex.: incluir outros sócios)
        {
          mostrarPainel(`⏸️ <b>${esc(job.processo.razao)}</b><br>${esc(job.pausado)}<br><button id="cr-cont">Continuar</button><button id="cr-parar">Parar</button>`, "#e65100");
          const bc = document.getElementById("cr-cont"); if (bc) bc.onclick = async () => { const { job: j } = await store.get("job"); if (j) { j.pausado = null; j.passo++; await store.set({ job: j }); } };
          const bp = document.getElementById("cr-parar"); if (bp) bp.onclick = async () => { await msg({ type: "parar" }); esconderPainel(); };
        }
        return;
      }
      if (job.passo >= etapas.length && job.concluidoTexto) {
        await msg({ type: "soltar" });
        const txt = job.concluidoTexto + (avisos.length ? " Atenção: " + avisos.join(" ") : "");
        await msg({ type: "fim", status: "concluida", texto: txt });
        mostrarPainel(`✅ ${esc(job.concluidoTexto)}` + (job.naFila ? "<br><small>Indo para a próxima da fila…</small>" : "") + (avisos.length ? `<br><small>⚠️ ${avisos.map(esc).join("<br>⚠️ ")}</small>` : ""), "#2e7d32");
        return;
      }
      if (job.passo >= etapas.length && job.numero) {
        await msg({ type: "soltar" });
        const txt = `${job.processo.razao}: viabilidade finalizada, protocolo ${job.numero} lançado no portal (Em análise).` + (avisos.length ? " Atenção: " + avisos.join(" ") : "");
        await msg({ type: "fim", status: "concluida", texto: txt });
        mostrarPainel(`✅ <b>${esc(job.processo.razao)}</b><br>Viabilidade finalizada. Protocolo <b>${esc(job.numero)}</b> lançado no portal (Em análise).` + (job.naFila ? "<br><small>Indo para a próxima da fila…</small>" : "") + (avisos.length ? `<br><small>⚠️ ${avisos.map(esc).join("<br>⚠️ ")}</small>` : ""), "#2e7d32");
        numeroOferecido = job.numero;
        return;
      }
      if (job.passo >= etapas.length) {
        await msg({ type: "soltar" });
        const botaoFinal = dbe ? "TRANSMITIR" : "Finalizar Solicitação";
        const txt = `${job.processo.razao}: preenchi ${dbe ? "o DBE" : "a viabilidade"} pelo card do processo. Revise e clique em “${botaoFinal}”.` + (avisos.length ? " Atenção: " + avisos.join(" ") : "");
        await msg({ type: "fim", status: "revisar", texto: txt });
        mostrarPainel(`✋ Preenchi <b>${esc(job.processo.razao)}</b> pelo card.<br>Revise e clique você em <b>${botaoFinal}</b> (contornei de rosa).` + (avisos.length ? `<br><small>⚠️ ${avisos.map(esc).join("<br>⚠️ ")}</small>` : "") +
          (job.naFila ? `<br><button id="cr-prox">Já finalizei: próxima da fila</button><button id="cr-parar-fila">Parar a fila</button>` : ""), "#2e7d32");
        if (job.naFila) {
          document.getElementById("cr-prox").onclick = async () => { mostrarPainel("Indo para a próxima…"); await msg({ type: "proximaFila" }); };
          document.getElementById("cr-parar-fila").onclick = async () => { await msg({ type: "parar" }); esconderPainel(); };
        }
        return;
      }
      await fecharAvisosEsperar(); // comunicado por cima da tela? fecha antes de continuar
      const et = etapas[job.passo];
      if (!et.aqui()) {
        // etapa de navegação já feita (você abriu a tela direto)? pula para a primeira etapa desta página
        const prox = etapas.findIndex((e, i) => i > job.passo && e.aqui());
        if (prox > job.passo && etapas.slice(job.passo, prox).every((e) => e.nav)) { job.passo = prox; await store.set({ job }); continue; }
        // tem uma etapa mais adiante que é ESTA tela? oferece continuar daqui (você decide pular)
        // (itens de menu/barra aparecem em todas as telas do coletor: não contam)
        const adiante = etapas.findIndex((e, i) => i > job.passo && !e.menu && e.aqui());
        if (adiante > job.passo && ondePainel()) {
          const pulos = etapas.slice(job.passo, adiante).map((e) => e.nome).join(", ");
          mostrarPainel(`${dbe ? "DBE" : "Viabilidade"} de <b>${esc(job.processo.razao)}</b><br>Etapa ${job.passo + 1}/${etapas.length}: ${esc(et.nome)}<br><small>Esperando a tela dessa etapa. Esta tela é da etapa ${adiante + 1}: “${esc(etapas[adiante].nome)}”.</small><br><button id="cr-pular">Continuar desta tela</button><button id="cr-parar">Parar</button><br><small>Pula: ${esc(pulos)}</small>`, "#e65100");
          const bpu = document.getElementById("cr-pular");
          if (bpu) bpu.onclick = async () => { const { job: j } = await store.get("job"); if (j && j.passo === job.passo) { j.passo = adiante; await store.set({ job: j }); } };
        } else if (TOPO && !window.frames.length) { mostrarPainel(`${dbe ? "DBE" : "Viabilidade"} de <b>${esc(job.processo.razao)}</b><br>Etapa ${job.passo + 1}/${etapas.length}: ${esc(et.nome)}<br><small>Esperando a tela certa (faça o login gov.br se pedir).</small><br><button id="cr-parar">Parar</button>`);
          store.set({ robo: { tabId: await meuTab(), etapa: `${job.passo + 1}/${etapas.length} ${et.nome}`, esperando: true, url: location.host + location.pathname } }); }
        const bp = document.getElementById("cr-parar"); if (bp) bp.onclick = async () => { await msg({ type: "parar" }); esconderPainel(); };
        // a tela pode ainda estar sendo montada pelo site: olha de novo daqui a pouco
        clearTimeout(window.__crRetry); window.__crRetry = setTimeout(() => { if (viva()) executar(); }, 2000);
        return; // outra aba/página continua
      }
      mostrarPainel(`${dbe ? "DBE" : "Viabilidade"} de <b>${esc(job.processo.razao)}</b><br>Etapa ${job.passo + 1}/${etapas.length}: ${esc(et.nome)}<br><button id="cr-parar">Parar</button>`);
      store.set({ robo: { tabId: await meuTab(), etapa: `${job.passo + 1}/${etapas.length} ${et.nome}`, esperando: false, url: location.host + location.pathname } });
      const bp = document.getElementById("cr-parar"); if (bp) bp.onclick = async () => { await msg({ type: "parar" }); esconderPainel(); };
      try {
        if (et.nav) { job.passo++; job.log = avisos; job.ultimoNav = Date.now(); await store.set({ job }); await et.fn(); await sleep(1500); }
        else {
          await et.fn();
          // relê o job: a etapa pode ter gravado coisas nele (ex.: o número do protocolo)
          const { job: atual } = await store.get("job");
          if (!atual || !atual.ativo) return;
          atual.passo = job.passo + 1; atual.log = avisos; await store.set({ job: atual });
        }
      } catch (e) {
        if (e instanceof Pausa) { // precisa de você (ex.: incluir outros sócios); o resto continua depois
          const { job: j } = await store.get("job"); if (j) { j.pausado = e.message; j.log = avisos; await store.set({ job: j }); }
          await msg({ type: "soltar" });
          await msg({ type: "pausa", texto: `${job.processo.razao}: ${e.message}` });
          continue;
        }
        await msg({ type: "soltar" });
        await msg({ type: "fim", status: "erro", texto: `${job.processo.razao}: parei em “${et.nome}” – ${e.message}.` });
        mostrarPainel(`⚠️ Parei em <b>${esc(et.nome)}</b>:<br>${esc(e.message)}.<br><small>Termine à mão ou corrija o card e peça de novo.</small>`, "#c62828");
        return;
      }
    }
  }

  // =====================================================================
  // 3) NÚMERO DA VIABILIDADE NA TELA -> LANÇAR NO PORTAL
  // =====================================================================
  let numeroOferecido = "";
  async function procurarNumero() {
    if (!TOPO) return;
    { const { job } = await store.get("job"); if (job && job.ativo && job.tabId !== (await meuTab())) return; }
    if (!/jucesp|vreredesim/i.test(location.host)) return; // o número da viabilidade só é lançado a partir da JUCESP/VRE
    const m = (document.body && document.body.innerText || "").match(REGEX_VIAB);
    if (!m || m[1] === numeroOferecido) return;
    const { ultimoProcesso, job, gravando: g } = await store.get(["ultimoProcesso", "job", "gravando"]);
    if ((job && job.ativo) || (g && g.ativo)) return;
    if (!ultimoProcesso) return;
    numeroOferecido = m[1];
    mostrarPainel(`Achei o número <b>${esc(m[1])}</b> nesta tela.<br>Lançar na viabilidade de <b>${esc(ultimoProcesso.razao)}</b> no portal?<br><button id="cr-lancar">Lançar no portal</button><button id="cr-nao">Agora não</button>`);
    document.getElementById("cr-nao").onclick = esconderPainel;
    document.getElementById("cr-lancar").onclick = async () => {
      const r = await msg({ type: "salvarViabilidade", id: ultimoProcesso.id, numero: m[1] });
      mostrarPainel(r.ok ? `✅ ${esc(r.data)} lançado em ${esc(ultimoProcesso.razao)}. Status: Em análise.` : `⚠️ ${esc(r.error)}`, r.ok ? "#2e7d32" : "#c62828");
      setTimeout(esconderPainel, 8000);
    };
  }

  // ---------------- início ----------------
  async function iniciar() {
    await meuTab();
    const { gravando: g, job } = await store.get(["gravando", "job"]);
    if (g && g.ativo) { gravando = g; if (TOPO) atualizarPainelGravacao(); }
    if (job && job.ativo) executar();
  }
  document.addEventListener("change", onChange, true);
  document.addEventListener("click", onClick, true);
  chrome.storage.onChanged.addListener((ch) => {
    if (ch.gravando) { gravando = ch.gravando.newValue && ch.gravando.newValue.ativo ? ch.gravando.newValue : null; if (gravando && TOPO) atualizarPainelGravacao(); }
    if (ch.job && ch.job.newValue && ch.job.newValue.ativo && !executando) executar();
  });
  chrome.runtime.onMessage.addListener((m) => { if (m.type === "acordar") iniciar(); });
  iniciar();
  var timerNumero = setInterval(() => {
    if (!viva()) return morrer();
    procurarNumero().catch(() => {});
    // enquanto a Cristina trabalha nesta aba, fecha comunicados que aparecerem no meio do caminho
    store.get("job").then(async ({ job }) => { if (job && job.ativo && job.tabId === (await meuTab())) fecharAvisos(); }).catch(() => {});
  }, 2000);
})();
