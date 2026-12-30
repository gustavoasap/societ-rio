/**
 * =====================================================
 * ASAP ASSESSORIA CONTÁBIL
 * E-MAIL DA DOCUMENTAÇÃO MENSAL (PORTAL ASAP → GMAIL)
 * =====================================================
 *
 * O portal monta o e-mail (destinatário, clientes em cópia oculta, texto e PDF anexo), você confere
 * na tela e clica em Enviar. Este script recebe o pedido e envia pelo SEU Gmail: o e-mail sai com o
 * seu endereço e fica na sua pasta "Enviados", igual a um envio feito à mão.
 *
 * Segurança:
 * - Só aceita pedidos de SÓCIOS logados no portal (login e perfil conferidos no Supabase).
 * - Não envia duas vezes a mesma competência sem a confirmação "reenviar" feita no portal.
 * - Nada fica guardado aqui: o anexo chega com o pedido e vai direto para o e-mail.
 *
 * INSTALAÇÃO (uma vez, logado na conta que vai enviar, ex.: gustavo.lamartine@asapcont.com):
 * 1. Acesse script.google.com > Novo projeto. Dê o nome "Portal ASAP - Documentação Mensal".
 * 2. Apague o conteúdo, cole este código e salve.
 * 3. No menu à esquerda, em "Serviços", clique em + e adicione a "Gmail API" (identificador: Gmail).
 *    O envio usa a API do Gmail: o Apps Script comum (GmailApp/MailApp) aceita só 50 destinatários
 *    por mensagem, e a API segue os limites normais do Gmail (um único e-mail com todos em Cco).
 * 3b. Selecione a função instalar e clique em Executar. Autorize quando o Google pedir
 *    (Gmail: enviar e-mails em seu nome; acesso a serviços externos: conferir o login no portal).
 *    Ela também cria o lembrete do dia 1º às 8h (e-mail para você com o link do portal).
 * 4. Implantar > Nova implantação > tipo "App da Web" > Executar como: Eu >
 *    Quem pode acessar: Qualquer pessoa > Implantar. Copie a URL (termina em /exec).
 * 5. No portal: Administrativo > E-mail da Documentação Mensal > Configurar > cole a URL.
 *    (Qualquer pessoa pode chamar a URL, mas o script recusa quem não for sócio logado no portal.)
 *
 * ATUALIZAR O CÓDIGO SEM TROCAR A URL: Implantar > Gerenciar implantações > lápis (Editar) >
 * Versão: "Nova versão" > Implantar.
 *
 * Limites do Gmail (Google Workspace): até 500 destinatários externos por mensagem e 2.000 por dia
 * (cada cópia oculta conta como um destinatário).
 */

const CONFIG = {
  // Portal ASAP (Supabase). A chave abaixo é a chave pública do portal.
  SUPABASE_URL: 'https://zpffbnhtzlphuewctpsk.supabase.co',
  SUPABASE_CHAVE:
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpwZmZibmh0emxwaHVld2N0cHNrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODg4MTkyMjMsImV4cCI6MjEwNDM5NTIyM30.KR_pKPniEzxi_0uMtSGBtyyUvOQIhHtC1psV1X3Z8lM',

  // Endereço do portal (vai no lembrete do dia 1º)
  PORTAL_URL: 'https://portal-asap.vercel.app/administrativo/documentacao-mensal',

  LIMITE_POR_MENSAGEM: 500,
  ANEXO_MAXIMO_MB: 15,

  // 2: envia também o comunicado de suspensão a um cliente (Controle de Honorários > Inadimplentes)
  VERSAO: 2
};

function resposta(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Corpo (texto JSON): { token, acao: 'remetente' | 'enviar' | 'enviar_cliente', ... }
function doPost(e) {
  try {
    const dados = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const usuario = socioDoPortal(dados.token);

    if (dados.acao === 'remetente') {
      if (typeof Gmail === 'undefined') {
        throw new Error('Falta ativar a "Gmail API" no Apps Script (Serviços > + > Gmail API) e fazer uma nova implantação.');
      }
      return resposta({ ok: true, remetente: Session.getEffectiveUser().getEmail(), versao: CONFIG.VERSAO, erro: null });
    }

    if (dados.acao === 'enviar') return resposta(enviar(dados, usuario));
    if (dados.acao === 'enviar_cliente') return resposta(enviarCliente(dados, usuario));

    throw new Error('Ação desconhecida.');
  } catch (err) {
    return resposta({ ok: false, erro: err.message });
  }
}

function doGet() {
  return resposta({ ok: true, servico: 'documentacao-mensal', erro: null });
}

function enviar(dados, usuario) {
  const para = String(dados.para || '').trim();
  const assunto = String(dados.assunto || '').trim();
  const html = String(dados.html || '');
  const cco = (dados.cco || []).map(function (x) { return String(x).trim().toLowerCase(); })
    .filter(function (x, i, arr) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) && arr.indexOf(x) === i; });
  const competencia = String(dados.competencia || '');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(para)) throw new Error('Destinatário principal inválido.');
  if (!assunto) throw new Error('Assunto vazio.');
  if (!html.trim()) throw new Error('Texto do e-mail vazio.');
  if (!cco.length) throw new Error('Nenhum cliente em cópia oculta.');
  if (cco.length + 1 > CONFIG.LIMITE_POR_MENSAGEM) {
    throw new Error('São ' + (cco.length + 1) + ' destinatários: o Gmail aceita até ' + CONFIG.LIMITE_POR_MENSAGEM + ' por mensagem.');
  }
  if (typeof Gmail === 'undefined') {
    throw new Error('Falta ativar a "Gmail API" no Apps Script (Serviços > + > Gmail API) e fazer uma nova implantação.');
  }
  if (!dados.anexo || !dados.anexo.base64) throw new Error('O PDF anexo não chegou.');

  const anexoBytes = Utilities.base64Decode(dados.anexo.base64);
  if (anexoBytes.length > CONFIG.ANEXO_MAXIMO_MB * 1024 * 1024) throw new Error('Anexo maior que ' + CONFIG.ANEXO_MAXIMO_MB + ' MB.');
  const remetente = Session.getEffectiveUser().getEmail();
  const mime = montarMime({
    de: remetente,
    nome: String(dados.nomeRemetente || ''),
    para: para,
    cco: cco,
    assunto: assunto,
    html: html,
    logoBase64: dados.logo || null,
    anexoNome: String(dados.anexo.nome || 'Relacao de Documentos Mensais.pdf'),
    anexoBase64: Utilities.base64Encode(anexoBytes)
  });

  // Uma competência por vez e sem envio em dobro (clique duplo, duas abas abertas...)
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(30000)) throw new Error('Já há um envio em andamento. Aguarde e confira em "Enviados".');
  try {
    const props = PropertiesService.getScriptProperties();
    const chave = 'enviado_' + competencia;
    const anterior = competencia ? props.getProperty(chave) : null;
    if (anterior && !dados.reenviar) {
      throw new Error('O e-mail desta competência já foi enviado em ' + anterior + '. Para mandar de novo, marque "Reenviar" no portal.');
    }

    // Um único e-mail, com todos em Cco (a API do Gmail tira o Cco das cópias entregues)
    const msg = Gmail.Users.Messages.send({ raw: Utilities.base64EncodeWebSafe(Utilities.newBlob(mime).getBytes()) }, 'me');
    const quando = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm');
    if (competencia) props.setProperty(chave, quando);

    return {
      ok: true,
      remetente: remetente,
      gmail_id: msg.id,
      destinatarios: cco.length + 1,
      enviado_por: usuario,
      erro: null
    };
  } finally {
    trava.releaseLock();
  }
}

// Comunicado para um cliente só (sem cópia oculta e sem anexo). Corpo: { para: [e-mails], assunto, html, nomeRemetente, logo }
function enviarCliente(dados, usuario) {
  const para = (dados.para || []).map(function (x) { return String(x).trim().toLowerCase(); })
    .filter(function (x, i, arr) { return arr.indexOf(x) === i; });
  const assunto = String(dados.assunto || '').trim();
  const html = String(dados.html || '');

  if (!para.length || para.length > 10) throw new Error('Informe de 1 a 10 e-mails do cliente.');
  if (!para.every(function (x) { return /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(x); })) throw new Error('E-mail do cliente inválido.');
  if (!assunto) throw new Error('Assunto vazio.');
  if (!html.trim()) throw new Error('Texto do e-mail vazio.');
  if (typeof Gmail === 'undefined') {
    throw new Error('Falta ativar a "Gmail API" no Apps Script (Serviços > + > Gmail API) e fazer uma nova implantação.');
  }
  const remetente = Session.getEffectiveUser().getEmail();
  const mime = montarMime({
    de: remetente,
    nome: String(dados.nomeRemetente || ''),
    para: para.join(', '),
    cco: [],
    assunto: assunto,
    html: html,
    logoBase64: dados.logo || null
  });
  const msg = Gmail.Users.Messages.send({ raw: Utilities.base64EncodeWebSafe(Utilities.newBlob(mime).getBytes()) }, 'me');
  return { ok: true, remetente: remetente, gmail_id: msg.id, enviado_por: usuario, erro: null };
}

// Mensagem no formato de e-mail (MIME): texto + HTML com a logo embutida + PDF anexo.
function montarMime(m) {
  const fronteira = function (n) { return 'asap_' + n + '_' + Utilities.getUuid().replace(/-/g, ''); };
  const misto = fronteira('m'), relacionado = fronteira('r'), alternativo = fronteira('a');
  const cod = function (t) { return '=?UTF-8?B?' + Utilities.base64Encode(t, Utilities.Charset.UTF_8) + '?='; };
  const b64 = function (t) { return quebrar(Utilities.base64Encode(t, Utilities.Charset.UTF_8)); };
  const linhas = [
    'MIME-Version: 1.0',
    'From: ' + (m.nome ? cod(m.nome) + ' ' : '') + '<' + m.de + '>',
    'To: ' + m.para
  ].concat(m.cco.length ? ['Bcc: ' + m.cco.join(',\r\n ')] : [], [
    'Subject: ' + cod(m.assunto),
    'Content-Type: multipart/mixed; boundary="' + misto + '"',
    '',
    '--' + misto,
    'Content-Type: multipart/related; boundary="' + relacionado + '"',
    '',
    '--' + relacionado,
    'Content-Type: multipart/alternative; boundary="' + alternativo + '"',
    '',
    '--' + alternativo,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64(textoSimples(m.html)),
    '--' + alternativo,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64(m.html),
    '--' + alternativo + '--'
  ]);
  if (m.logoBase64) {
    linhas.push(
      '--' + relacionado,
      'Content-Type: image/png; name="logo.png"',
      'Content-Transfer-Encoding: base64',
      'Content-ID: <logo>',
      'Content-Disposition: inline; filename="logo.png"',
      '',
      quebrar(m.logoBase64)
    );
  }
  linhas.push('--' + relacionado + '--');
  if (m.anexoBase64) {
    const nomeAnexo = cod(m.anexoNome);
    linhas.push(
      '--' + misto,
      'Content-Type: application/pdf; name="' + nomeAnexo + '"',
      'Content-Transfer-Encoding: base64',
      'Content-Disposition: attachment; filename="' + nomeAnexo + '"',
      '',
      quebrar(m.anexoBase64)
    );
  }
  linhas.push('--' + misto + '--', '');
  return linhas.join('\r\n');
}

// Base64 em linhas de 76 caracteres (padrão de e-mail).
function quebrar(t) {
  return String(t).replace(/\s+/g, '').replace(/(.{76})/g, '$1\r\n').replace(/\r\n$/, '');
}

// Versão em texto puro (para leitores de e-mail sem HTML).
function textoSimples(html) {
  return html
    .replace(/<li[^>]*>/g, '• ')
    .replace(/<\/(p|li|div|tr)>/g, '\n')
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Confere no Supabase o login (token do portal) e se o usuário é sócio. Devolve o e-mail do usuário.
function socioDoPortal(token) {
  if (!token) throw new Error('Acesso negado: faça login no portal novamente.');
  const cab = { apikey: CONFIG.SUPABASE_CHAVE, Authorization: 'Bearer ' + token };

  const u = UrlFetchApp.fetch(CONFIG.SUPABASE_URL + '/auth/v1/user', { method: 'get', headers: cab, muteHttpExceptions: true });
  if (u.getResponseCode() !== 200) throw new Error('Acesso negado: faça login no portal novamente.');
  const email = (JSON.parse(u.getContentText()) || {}).email || '';

  const a = UrlFetchApp.fetch(CONFIG.SUPABASE_URL + '/rest/v1/rpc/portal_is_admin', {
    method: 'post', contentType: 'application/json', headers: cab, payload: '{}', muteHttpExceptions: true
  });
  if (a.getResponseCode() !== 200 || a.getContentText().trim() !== 'true') {
    throw new Error('Somente sócios podem enviar e-mails pelo portal.');
  }
  return email;
}

// Lembrete do dia 1º: e-mail para você com o link da tela de conferência no portal.
function lembreteDia1() {
  const hoje = new Date();
  const ref = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
  const mes = Utilities.formatDate(ref, 'America/Sao_Paulo', 'MM/yyyy');
  const eu = Session.getEffectiveUser().getEmail();
  GmailApp.sendEmail(
    eu,
    'Lembrete: e-mail da Documentação Mensal (' + mes + ')',
    'Hoje é dia de pedir aos clientes a documentação de ' + mes + '.\n\n' +
      'Abra o portal, confira o remetente, os clientes em cópia oculta, o texto e o anexo, e clique em Enviar:\n' +
      CONFIG.PORTAL_URL
  );
}

// Execute uma vez: pede as autorizações e cria o lembrete mensal (dia 1º, por volta das 8h).
function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'lembreteDia1') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('lembreteDia1').timeBased().onMonthDay(1).atHour(8).inTimezone('America/Sao_Paulo').create();
  Logger.log('Pronto. Remetente: ' + Session.getEffectiveUser().getEmail() + (typeof Gmail === 'undefined' ? ' | ATENÇÃO: falta adicionar o serviço Gmail API' : ' | Gmail API ativa'));
}
