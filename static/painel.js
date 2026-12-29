function iniciarPainel(api, op = {}) {
  const raiz = document.querySelector('.painel'), $ = s => raiz.querySelector(s), $$ = s => [...raiz.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const R$ = v => v == null || v === '' ? 'a combinar' : Number(v).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});
  const D = s => { const [a, m, x] = s.slice(0, 10).split('-').map(Number); return new Date(a, m - 1, x, 12); };
  const iso = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  const mais = (s, n) => { const x = D(s); x.setDate(x.getDate() + n); return iso(x); };
  const br = s => s ? D(s).toLocaleDateString('pt-BR') : '-', noites = (a, z) => Math.round((D(z) - D(a)) / 864e5);
  const MES = 'janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro'.split(' '), M3 = MES.map(m => m.slice(0, 3));
  const hora = s => new Date(s + 'Z').toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'});
  const ORIG = {site: 'Site', direto: 'Direto'};
  const I = {inicio: 'M3 11l9-8 9 8v10h-6v-6H9v6H3z', calendario: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4', reservas: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6', hospedes: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-7 7-7s7 3 7 7M17 4a4 4 0 010 7M22 21c0-3-2-6-4-6', financeiro: 'M3 6h18v12H3zM12 15a3 3 0 100-6 3 3 0 000 6M6 9v0M18 15v0', precos: 'M3 3h8l10 10-8 8L3 11zM7.5 7.5v0', contrato: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7', canais: 'M4 12a8 8 0 0114-5l2 2M20 12a8 8 0 01-14 5l-2-2M20 4v5h-5M4 20v-5h5', site: 'M3 5h18v14H3zM3 9h18M7 7v0', ajustes: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9a2 2 0 100-4 2 2 0 000 4zM8 19a2 2 0 100-4 2 2 0 000 4', mais: 'M5 12v0M12 12v0M19 12v0'};
  I.divulgar = 'M3 10v4h4l9 5V5l-9 5zM19 9a4 4 0 010 6M8 14l1 6h3l-1-5';
  const ic = k => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${I[k]}"/></svg>`;
  const MENU = [['inicio', 'Início'], ['calendario', 'Calendário'], ['reservas', 'Reservas'], ['hospedes', 'Hóspedes'], ['divulgar', 'Divulgar'], ['financeiro', 'Financeiro'], ['precos', 'Preços'], ['contrato', 'Contrato'], ['canais', 'Airbnb e outros'], ['site', 'Site e fotos'], ['ajustes', 'Ajustes']];
  let S, tela = 'inicio', mesRef, busca = '', filtro = 'proximas';

  const H = id => S.hospedes.find(h => h.id == id) || {nome: '?'}, B = id => S.reservas.find(b => b.id == id);
  const pags = id => S.pagamentos.filter(p => p.reserva == id);
  const aviso = t => { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(aviso.t); aviso.t = setTimeout(() => e.hidden = true, 3200); };
  const situ = b => b.status == 'pendente' && !b.ativa ? 'expirada' : b.status;
  const tag = t => `<span class="tag t-${t}">${{confirmada: 'Confirmada', pendente: 'Pendente', cancelada: 'Cancelada', expirada: 'Prazo vencido', pago: 'Pago', atrasado: 'Atrasado'}[t]}</span>`;
  const copiar = async t => { try { await navigator.clipboard.writeText(t); aviso('Copiado'); } catch { aviso('Segure o texto para copiar'); } };
  const wa = (tel, txt) => { const n = (tel || '').replace(/\D/g, '').replace(/^0+/, ''); return `https://wa.me/${n.length > 11 || (tel || '').trim()[0] == '+' ? n : '55' + n}?text=${encodeURIComponent(txt)}`; };
  const msg = b => S.mensagem.replace(/\{(\w+)\}/g, (m, k) => ({nome: H(b.hospede).nome.split(' ')[0], telefone: H(b.hospede).telefone, check_in: br(b.entrada), check_out: br(b.saida), status: b.status, valor: R$(b.valor), link: b.link})[k] ?? m);

  const msgAssina = b => `Olá, ${H(b.hospede).nome.trim().split(/\s+/)[0]}! O contrato da sua estadia na ${S.config.site_nome}, de ${br(b.entrada)} a ${br(b.saida)}, está pronto para assinar.\n\nAbra o link, leia o contrato e assine com o dedo na tela do celular:\n${b.link}\n\nQualquer dúvida, é só me chamar por aqui.`;
  const quadroAssina = (b, h) => b.status != 'confirmada' ? '' : b.assinada ? `<div class="alerta" style="background:#cfe8d6;margin:0"><b>Contrato assinado em ${hora(b.assinada)}</b><a class="bt" target="_blank" href="/painel/contrato/${b.id}.pdf">Abrir PDF assinado</a></div>`
    : `<div class="alerta" style="background:#e8edf8;margin:0;display:grid;gap:10px"><b>Assinatura on-line do locatário</b><span>Envie o link. Ele lê e assina com o dedo no celular, e o contrato assinado aparece aqui.</span><div class="bts">${h.telefone ? `<a class="bt cheio" target="_blank" rel="noopener" href="${esc(wa(h.telefone, msgAssina(b)))}">Enviar para assinar</a>` : ''}<button type="button" class="bt" data-cp="${esc(b.link)}">Copiar link para assinar</button><a class="bt" target="_blank" href="${esc(b.link)}">Ver como ele vê</a></div></div>`;

  // tudo que ocupa a casa, com o dia da saída livre
  const faixas = () => [
    ...S.reservas.filter(b => b.ativa).map(b => ({a: b.entrada, z: b.saida, k: b.status == 'pendente' ? 'pendente' : 'reserva', t: H(b.hospede).nome, r: b.id})),
    ...S.bloqueios.map(x => ({a: x.inicio, z: x.fim, k: 'bloqueio', t: x.nota || 'Bloqueado', b: x.id})),
    ...S.externos.map(x => ({a: x.inicio, z: x.fim, k: 'externo', t: (S.calendarios.find(c => c.id == x.calendario) || {}).nome || 'Externo'}))].sort((x, y) => x.a < y.a ? -1 : 1);
  function choques() { const f = faixas(), o = []; f.forEach((x, i) => f.slice(i + 1).forEach(y => { if (x.a < y.z && x.z > y.a && !(x.k == 'externo' && y.k == 'externo' && x.a == y.a && x.z == y.z)) o.push([x, y]); })); return o; }
  const linhaR = b => `<button class="linha" data-r="${b.id}"><span class="data">${M3[D(b.entrada).getMonth()]}<b>${D(b.entrada).getDate()}</b></span><span class="g"><b>${esc(H(b.hospede).nome)}</b><small>${br(b.entrada)} a ${br(b.saida)}, ${noites(b.entrada, b.saida)} noites${b.origem ? ', ' + esc(ORIG[b.origem] || b.origem) : ''}</small></span><span class="v">${tag(situ(b))}<br><small>${R$(b.valor)}</small></span></button>`;
  const cabe = (t, bts = '') => `<div class="cabe"><h1>${t}</h1><div class="bts">${bts}</div></div>`;
  const novaR = '<button class="bt cheio" data-nova>Nova reserva</button>';

  /* divulgação */
  let promo = null, sel = null, publico = 'clientes', fila = [], pos = 0;
  const MODELOS = {
    convite: ['Casa disponível', () => S.promoPadrao || S.promo],
    feriado: ['Feriado', () => 'Oi, {nome}! Tudo bem? ☀️\n\nO próximo feriado está chegando e lembrei de você. Que tal voltar para a {casa}, em Bertioga?\n\nEstas datas estão livres:\n{datas_livres}\n\nPara garantir a sua, é só escolher os dias aqui:\n{link}\n\nSe preferir não receber estes avisos, me fala. Um abraço!'],
    curta: ['Bem curta', () => 'Oi, {nome}! A {casa} está com datas livres. 🌊\n\n{datas_livres}\n\nEscolha a sua: {link}\n\nSe não quiser mais avisos, me fala, tá?']
  };
  function livres() {
    const f = faixas().map(x => [x.a, x.z]).sort(), fim = mais(S.hoje, 90), min = parseInt(S.config.min_noites) || 1, o = []; let c = S.hoje;
    const dm = s => s.slice(8) + '/' + s.slice(5, 7);
    for (const [a, z] of f) { if (a >= fim) break; if (a > c && noites(c, a) >= min) o.push(`• ${dm(c)} a ${dm(a)}`); if (z > c) c = z; }
    if (c < fim) o.push(`• a partir de ${dm(c)}`);
    return o.slice(0, 5).join('\n');
  }
  const textoPromo = h => promo.replace(/\{(\w+)\}/g, (m, k) => ({nome: h.nome.trim().split(/\s+/)[0], casa: S.config.site_nome, datas_livres: livres(), link: S.site})[k] ?? m);
  const fonNum = h => (h.telefone || '').replace(/\D/g, '').replace(/^0+/, '');
  const jaFicou = h => S.reservas.filter(b => b.hospede == h.id && b.ativa && b.saida <= S.hoje).length;
  const mesmos = h => { const k = fonNum(h).slice(-10); return S.hospedes.filter(x => x.id == h.id || (k.length > 9 && fonNum(x).slice(-10) == k)); };
  const temReserva = h => mesmos(h).some(x => S.reservas.some(b => b.hospede == x.id && b.ativa && b.saida > S.hoje));
  const recente = h => mesmos(h).some(x => x.promoEm && (Date.now() - new Date(x.promoEm + 'Z')) < 15 * 864e5);
  function contatos() { // uma vez por telefone, mesmo que o cadastro esteja repetido
    const v = new Set(), fora = new Set(S.hospedes.filter(h => h.semPromo).map(h => fonNum(h).slice(-10)));
    return S.hospedes.filter(h => { const n = fonNum(h), k = n.slice(-10); if (n.length < 10 || v.has(k) || (!h.semPromo && fora.has(k))) return false; if (publico == 'clientes' && !S.hospedes.some(x => fonNum(x).slice(-10) == k && jaFicou(x))) return false; v.add(k); return true; });
  }
  const escolhidos = () => contatos().filter(h => sel.has(h.id) && !h.semPromo);
  const padraoSel = () => sel = new Set(contatos().filter(h => !h.semPromo && !temReserva(h) && !recente(h)).map(h => h.id));
  function contaSel() { const n = escolhidos().length, b = $('#pr-vai'); if (b) { b.disabled = !n; b.textContent = n ? `Enviar para ${n} ${n == 1 ? 'pessoa' : 'pessoas'}` : 'Escolha quem recebe'; } }
  function fichaEnvio() {
    const h = fila[pos], feitos = fila.filter(x => x.ok).length;
    if (!h) { abre('Divulgação pronta', `<p>${feitos ? `Você abriu a conversa com ${feitos} ${feitos == 1 ? 'pessoa' : 'pessoas'}.` : 'Nenhuma mensagem foi aberta.'} As respostas chegam no seu WhatsApp.</p><button class="bt cheio" data-fecha>Fechar</button>`); return; }
    const p = S.hospedes.find(x => x.id == h.id), t = textoPromo(p);
    abre(`${pos + 1} de ${fila.length}: ${esc(p.nome)}`, `<div class="papel" style="max-height:38vh">${esc(t)}</div><p>Toque em abrir, envie no WhatsApp e volte aqui. A próxima pessoa já vai estar na tela.</p><div class="bts"><a class="bt cheio" target="_blank" rel="noopener" data-envia href="${esc(wa(p.telefone, t))}">Abrir no WhatsApp</a><button class="bt" data-pula>Pular</button><button class="bt" data-tira>Não quer receber</button>${pos ? '<button class="bt" data-volta1>Voltar uma</button>' : ''}</div><p class="erro" role="alert"></p>`);
  }

  const T = {
    divulgar() {
      if (promo === null) promo = S.promo; if (!sel) padraoSel();
      const q = busca.toLowerCase(), C = contatos(), L = C.filter(h => (h.nome + h.telefone).toLowerCase().includes(q)), ex = C.find(h => sel.has(h.id)) || {nome: 'Maria'};
      return cabe('Divulgar') + `<div class="duas"><section class="cx"><h2>1. Mensagem</h2><div class="bts" style="margin-bottom:12px">${Object.entries(MODELOS).map(([k, m]) => `<button class="bt" data-mod="${k}">${m[0]}</button>`).join('')}</div><textarea id="pr" aria-label="Mensagem de divulgação" style="min-height:300px">${esc(promo)}</textarea><p style="margin:6px 0 12px">{nome}, {casa}, {datas_livres} e {link} são preenchidos sozinhos.</p><button class="bt" data-prs>Salvar mensagem</button><h3 style="margin:20px 0 8px">Como chega para ${esc(ex.nome.split(' ')[0])}</h3><div class="papel" id="pr-ver" style="background:#e2f5df;max-height:none">${esc(textoPromo(ex))}</div></section>
      <section class="cx"><h2>2. Quem recebe</h2><div class="filtro"><select id="pr-pub" aria-label="Público"><option value="clientes"${publico == 'clientes' ? ' selected' : ''}>Já se hospedaram</option><option value="todos"${publico == 'todos' ? ' selected' : ''}>Todos os contatos</option></select><input id="busca" type="search" placeholder="Buscar por nome" aria-label="Buscar" value="${esc(busca)}"></div><div class="bts" style="margin-bottom:8px"><button class="bt" data-todos="1">Marcar todos</button><button class="bt" data-todos="0">Desmarcar todos</button></div>
      ${L.map(h => `<label class="linha" style="font-weight:400;cursor:pointer"><input type="checkbox" data-sel="${h.id}" id="s${h.id}"${sel.has(h.id) && !h.semPromo ? ' checked' : ''}${h.semPromo ? ' disabled' : ''}><span class="g"><b>${esc(h.nome)}</b><small>${[h.semPromo ? 'Pediu para não receber' : '', temReserva(h) ? 'tem reserva marcada' : '', h.promoEm ? 'última divulgação em ' + br(h.promoEm) : '', esc(h.telefone)].filter(Boolean).join(', ')}</small></span>${h.semPromo ? `<button class="bt" data-poe="${h.id}">Liberar</button>` : ''}</label>`).join('') || `<p class="vazio">${publico == 'clientes' ? 'Ninguém com telefone e estadia encerrada ainda. Veja em “Todos os contatos”.' : 'Nenhum contato com telefone.'}</p>`}
      <button class="bt cheio" id="pr-vai" data-prvai style="width:100%;margin-top:16px;min-height:52px"></button><p style="margin-top:10px">O WhatsApp abre com a mensagem pronta e você só toca em enviar, uma pessoa por vez. Quem já tem reserva ou recebeu nos últimos 15 dias começa desmarcado.</p></section></div>`;
    },
    inicio() {
      const h = S.hoje, mes = h.slice(0, 7), novos = S.reservas.filter(b => b.origem == 'site' && b.status == 'pendente' && b.ativa), prox = S.reservas.filter(b => b.status == 'confirmada' && b.saida >= h).slice(0, 5);
      const rec = S.pagamentos.filter(p => p.pago && (p.pagoEm || p.vence).startsWith(mes)).reduce((a, p) => a + p.valor, 0);
      const val = S.pagamentos.filter(p => !p.pago && B(p.reserva)?.status == 'confirmada'), atr = val.filter(p => p.vence < h);
      let oc = 0; for (let i = 0; i < 30; i++) { const s = mais(h, i); if (faixas().some(f => f.k != 'pendente' && f.a <= s && s < f.z)) oc++; }
      const c = S.config, falta = [[!+String(c.diaria).replace(',', '.') && !S.tarifas.length, 'precos', 'Defina o valor da diária'], [!c.whatsapp, 'site', 'Coloque seu WhatsApp'], [!c.pix_chave, 'ajustes', 'Cadastre a chave PIX'], [!c.locador_cpf, 'contrato', 'Preencha o CPF do locador no contrato'], [!S.assinaturaLocador, 'contrato', 'Envie a assinatura do locador'], [!S.calendarios.some(x => x.url), 'canais', 'Ligue o calendário do Airbnb ou Booking']].filter(x => x[0]);
      return cabe('Início', novaR) + (S.senhaFraca ? '<div class="alerta"><b>Você está usando a senha provisória. Troque por uma sua.</b><button class="bt" data-t="ajustes">Trocar senha</button></div>' : '')
        + choques().map(([x, y]) => `<div class="alerta"><span><b>Datas em choque:</b> ${esc(x.t)} (${br(x.a)} a ${br(x.z)}) e ${esc(y.t)} (${br(y.a)} a ${br(y.z)})</span></div>`).join('')
        + `<div class="nums"><div><b>${R$(rec)}</b><span>recebido em ${MES[D(h).getMonth()]}</span></div><div><b>${R$(val.reduce((a, p) => a + p.valor, 0))}</b><span>a receber</span></div><div><b>${oc} de 30</b><span>próximas noites ocupadas</span></div><div><b>${novos.length}</b><span>${novos.length == 1 ? 'pedido esperando' : 'pedidos esperando'}</span></div></div>`
        + (novos.length ? `<section class="cx"><h2>Pedidos do site para responder</h2>${novos.map(linhaR).join('')}</section>` : '')
        + `<div class="duas"><section class="cx"><h2>Próximas estadias</h2>${prox.map(linhaR).join('') || '<p class="vazio">Nenhuma estadia confirmada. Os pedidos feitos no site aparecem aqui assim que você confirmar.</p>'}</section><div>`
        + (atr.length ? `<section class="cx"><h2>Pagamentos atrasados</h2>${atr.map(linhaP).join('')}</section>` : '')
        + (falta.length ? `<section class="cx"><h2>Falta para começar</h2>${falta.map(f => `<button class="linha" data-t="${f[1]}"><span class="g"><b>${f[2]}</b></span><span class="v">→</span></button>`).join('')}</section>` : '') + '</div></div>';
    },
    calendario() {
      const a = mesRef.getFullYear(), m = mesRef.getMonth(), f = faixas(), n = new Date(a, m + 1, 0).getDate(), p = new Date(a, m, 1).getDay(); let h = '<div class="d fora"></div>'.repeat(p);
      for (let i = 1; i <= n; i++) { const s = iso(new Date(a, m, i, 12)); h += `<div class="d${s == S.hoje ? ' hj' : ''}" data-dia="${s}" role="button" tabindex="0" aria-label="${i} de ${MES[m]}"><i>${i}</i>${f.filter(x => x.a <= s && s < x.z).map(x => `<span class="fx ${x.k}${x.a == s ? ' i' : ''}${mais(s, 1) == x.z ? ' f' : ''}" ${x.r ? `data-r="${x.r}"` : x.b ? `data-bl="${x.b}"` : ''} title="${esc(x.t)}">${x.a == s || i == 1 || D(s).getDay() == 0 ? esc(x.t) : ''}</span>`).join('')}</div>`; }
      const doMes = f.filter(x => x.a <= iso(new Date(a, m, n, 12)) && x.z > iso(new Date(a, m, 1, 12)));
      return cabe('Calendário', '<button class="bt" data-bloq>Bloquear datas</button>' + novaR) + `<section class="cx"><div class="cabe" style="margin-bottom:12px"><button class="bt" data-m="-1" aria-label="Mês anterior">←</button><h2>${MES[m][0].toUpperCase() + MES[m].slice(1)} ${a}</h2><button class="bt" data-m="1" aria-label="Próximo mês">→</button></div><div class="cal">${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].map(x => `<span>${x}</span>`).join('')}${h}</div><div class="leg"><span><i style="background:var(--azul)"></i>Confirmada</span><span><i style="background:#f2b632"></i>Pendente</span><span><i style="background:#8a3f8f"></i>Airbnb e outros</span><span><i style="background:#6d7a72"></i>Bloqueio</span></div></section>`
        + `<section class="cx"><h2>Neste mês</h2>${doMes.map(x => `<${x.r || x.b ? 'button' : 'div'} class="linha" ${x.r ? `data-r="${x.r}"` : x.b ? `data-bl="${x.b}"` : ''}><span class="g"><b>${esc(x.t)}</b><small>${br(x.a)} a ${br(x.z)}</small></span><span class="v"><small>${{reserva: 'Confirmada', pendente: 'Pendente', bloqueio: 'Bloqueio', externo: 'Calendário externo'}[x.k]}</small></span></${x.r || x.b ? 'button' : 'div'}>`).join('') || '<p class="vazio">Mês livre. Toque em um dia para criar uma reserva.</p>'}</section>`;
    },
    reservas() {
      const q = busca.toLowerCase(), F = {proximas: b => b.status != 'cancelada' && b.saida >= S.hoje, passadas: b => b.saida < S.hoje, canceladas: b => b.status == 'cancelada', todas: () => true}[filtro];
      const L = S.reservas.filter(b => F(b) && (H(b.hospede).nome + ' ' + H(b.hospede).telefone).toLowerCase().includes(q)); if (filtro != 'proximas') L.reverse();
      return cabe('Reservas', (op.demo ? '' : '<a class="bt" href="/painel/exportar/reservas.csv">Baixar planilha</a>') + novaR) + `<div class="filtro"><input id="busca" type="search" placeholder="Buscar por nome ou telefone" aria-label="Buscar" value="${esc(busca)}"><select id="filtro" aria-label="Mostrar">${[['proximas', 'Próximas'], ['passadas', 'Passadas'], ['canceladas', 'Canceladas'], ['todas', 'Todas']].map(([k, n]) => `<option value="${k}"${k == filtro ? ' selected' : ''}>${n}</option>`).join('')}</select></div><section class="cx">${L.map(linhaR).join('') || '<p class="vazio">Nenhuma reserva aqui.</p>'}</section>`;
    },
    hospedes() {
      const q = busca.toLowerCase(), L = S.hospedes.filter(h => (h.nome + h.telefone + h.cpf).toLowerCase().includes(q));
      return cabe('Hóspedes', (op.demo ? '' : '<a class="bt" href="/painel/exportar/hospedes.csv">Baixar planilha</a>') + '<button class="bt" data-t="divulgar">Enviar divulgação</button><button class="bt cheio" data-h="0">Novo hóspede</button>') + `<div class="filtro"><input id="busca" type="search" placeholder="Buscar por nome, telefone ou CPF" aria-label="Buscar" value="${esc(busca)}"></div><section class="cx">${L.map(h => { const n = S.reservas.filter(b => b.hospede == h.id && b.status == 'confirmada').length; return `<button class="linha" data-h="${h.id}"><span class="g"><b>${esc(h.nome)}</b><small>${esc(h.telefone || 'sem telefone')}</small></span><span class="v"><small>${n} ${n == 1 ? 'estadia' : 'estadias'}</small></span></button>`; }).join('') || '<p class="vazio">Nenhum hóspede encontrado.</p>'}</section>`;
    },
    financeiro() {
      const V = S.pagamentos.filter(p => B(p.reserva)?.status != 'cancelada' || p.pago), ab = V.filter(p => !p.pago), pg = V.filter(p => p.pago).sort((a, b) => (b.pagoEm || b.vence) < (a.pagoEm || a.vence) ? -1 : 1);
      const ms = Array.from({length: 6}, (_, i) => { const x = D(S.hoje.slice(0, 7) + '-01'); x.setMonth(x.getMonth() + i - 2); return iso(x).slice(0, 7); });
      const g = ms.map(m => [m, pg.filter(p => (p.pagoEm || p.vence).startsWith(m)).reduce((a, p) => a + p.valor, 0), ab.filter(p => p.vence.startsWith(m)).reduce((a, p) => a + p.valor, 0)]), mx = Math.max(1, ...g.map(x => x[1] + x[2]));
      return cabe('Financeiro', op.demo ? '' : '<a class="bt" href="/painel/exportar/pagamentos.csv">Baixar planilha</a>') + `<section class="cx"><h2>Mês a mês</h2><div class="barras">${g.map(([m, a, b]) => `<div><span>${M3[+m.slice(5) - 1]}</span><span class="par"><i style="width:${a / mx * 100}%${b ? ';border-radius:0' : ''}"></i>${b ? `<u style="width:${b / mx * 100}%"></u>` : ''}</span><span>${R$(a + b)}</span></div>`).join('')}</div><div class="leg"><span><i style="background:var(--azul)"></i>Recebido</span><span><i style="background:#9db2de"></i>A receber</span></div></section><div class="duas"><section class="cx"><h2>A receber</h2>${ab.map(linhaP).join('') || '<p class="vazio">Nada em aberto.</p>'}</section><section class="cx"><h2>Recebidos</h2>${pg.slice(0, 40).map(linhaP).join('') || '<p class="vazio">Nenhum pagamento registrado ainda.</p>'}</section></div>`;
    },
    precos() {
      const c = S.config;
      return cabe('Preços') + formC([['diaria', 'Diária normal (R$)'], ['diaria_fds', 'Diária de sexta e sábado (R$)', 'Deixe 0 para usar a normal'], ['taxa_limpeza', 'Taxa de limpeza (R$)'], ['min_noites', 'Mínimo de noites'], ['sinal_pct', 'Sinal (%)'], ['saldo_dias', 'Saldo vence quantos dias antes da entrada'], ['segura_horas', 'Segurar as datas de um pedido por quantas horas']], 'Valores do dia a dia')
        + `<section class="cx"><div class="cabe"><h2>Feriados e temporadas</h2><button class="bt cheio" data-tar="0">Novo período</button></div>${S.tarifas.map(t => `<button class="linha" data-tar="${t.id}"><span class="g"><b>${esc(t.nome || 'Período')}</b><small>noites de ${br(t.inicio)} a ${br(t.fim)}${t.minimo ? `, mínimo ${t.minimo} noites` : ''}</small></span><span class="v">${R$(t.diaria)}</span></button>`).join('') || '<p class="vazio">Crie períodos com preço próprio, como Réveillon, Carnaval e férias de janeiro.</p>'}</section>`;
    },
    contrato() {
      return cabe('Contrato') + formC([['locador_nome', 'Nome do locador'], ['locador_cpf', 'CPF do locador'], ['imovel', 'Nome do imóvel no contrato', '', 1], ['imovel_endereco', 'Endereço completo do imóvel', '', 1], ['cancelamento', 'Regra de cancelamento', '', 2], ['caucao', 'Caução', '', 2], ['inventario', 'Móveis e utensílios', 'Um item por linha', 2]], 'Dados que entram no contrato')
        + `<section class="cx"><h2>PIX e Wi-Fi no contrato</h2><p>Vêm de Ajustes e entram em todo contrato ainda não assinado.</p><p style="margin:10px 0"><b>PIX:</b> ${esc(S.config.pix_chave || 'não preenchido')}${S.config.pix_nome ? ', em nome de ' + esc(S.config.pix_nome) : ''}<br><b>Wi-Fi:</b> ${esc(S.config.wifi_nome || 'não preenchido')}, senha ${esc(S.config.wifi_senha || 'não preenchida')}</p>${/\{pix(_chave)?\}/.test(S.contrato) && /\{wifi_nome\}/.test(S.contrato) && /\{wifi_senha\}/.test(S.contrato) ? '' : '<div class="alerta" style="margin:0 0 12px"><b>O texto do contrato abaixo está sem {pix}, {wifi_nome} ou {wifi_senha}. Sem eles, os dados de Ajustes não aparecem.</b></div>'}<button class="bt" data-t="ajustes">Mudar em Ajustes</button></section>`
        + `<section class="cx"><h2>Assinatura do locador</h2><p>${S.assinaturaLocador ? 'Já enviada. Ela sai em todos os contratos.' : 'Assine em um papel branco, tire uma foto e envie aqui.'}</p><label class="bt" style="margin-top:12px">${S.assinaturaLocador ? 'Trocar imagem' : 'Enviar imagem'}<input type="file" accept="image/*" data-arq="assinatura" hidden></label></section>`
        + `<section class="cx"><h2>Texto do contrato</h2><p style="margin-bottom:10px">As palavras entre chaves são preenchidas sozinhas em cada reserva. Peça a um advogado para revisar o texto antes do primeiro uso.</p><textarea id="ct" aria-label="Texto do contrato" style="min-height:420px">${esc(S.contrato)}</textarea><div class="bts" style="margin-top:12px"><button class="bt cheio" data-ct>Salvar texto</button><button class="bt" data-ctp>Usar o modelo novo</button></div></section>`;
    },
    canais() {
      return cabe('Airbnb e outros', '<button class="bt" data-sync>Sincronizar agora</button><button class="bt cheio" data-cal="0">Ligar calendário</button>')
        + (S.calendarios.map(c => `<section class="cx"><div class="cabe"><div><h2>${esc(c.nome)}</h2><p>${c.erro ? `<span class="tag t-atrasado">${esc(c.erro)}</span>` : c.ultima ? 'Atualizado em ' + hora(c.ultima) : 'Falta colar o link de importação'}</p></div><button class="bt" data-cal="${c.id}">Editar</button></div><label>Cole este link no ${esc(c.nome)} para ele bloquear as suas datas<span class="link"><input readonly value="${esc(c.exportar)}" aria-label="Link para o ${esc(c.nome)}"><button class="bt" data-cp="${esc(c.exportar)}">Copiar</button></span></label></section>`).join('') || '<section class="cx"><h2>Nenhum calendário ligado</h2><p>Ligue o Airbnb, o Booking, o Vrbo ou o Google Agenda. Uma reserva feita em um deles bloqueia as datas aqui e no site, e o contrário também.</p></section>')
        + `<section class="cx"><h2>Como ligar</h2><div class="passo"><b>Ida</b><p>No Airbnb, abra o calendário do anúncio e procure “Conectar a outro site”. Copie o link que termina em .ics e cole aqui em “Ligar calendário”.</p><b>Volta</b><p>Depois de salvar, copie o link que aparece aqui e cole no mesmo lugar do Airbnb. Nos outros sites o caminho é parecido, com o nome “sincronizar calendário” ou “iCal”.</p></div><p style="margin-top:12px">O painel busca novidades a cada 20 minutos enquanto está no ar. O Airbnb e os outros leem o seu link no ritmo deles, que pode levar algumas horas.</p></section>`;
    },
    site() {
      return cabe('Site e fotos', op.demo ? '' : '<a class="bt" href="/" target="_blank">Abrir o site</a>') + formC([['site_nome', 'Nome da casa'], ['whatsapp', 'WhatsApp para os hóspedes', 'Com DDD. Fora do Brasil, comece com + e o código do país'], ['site_titulo', 'Título principal', '', 1], ['site_texto', 'Texto de abertura', '', 2], ['max_hospedes', 'Máximo de hóspedes'], ['hora_entrada', 'Entrada a partir de'], ['hora_saida', 'Saída até'], ['regras', 'Regras da casa', 'Uma por linha. Vão para o site e para o contrato', 2]], 'Textos')
        + `<section class="cx"><div class="cabe"><h2>Fotos</h2><label class="bt cheio">Adicionar foto<input type="file" accept="image/*" data-arq="foto" hidden></label></div><p style="margin-bottom:14px">A primeira foto é a capa do site.</p><div class="fotos">${S.fotos.map((f, i) => `<div class="${f.visivel ? '' : 'off'}"><img src="${esc(f.url)}" alt="${esc(f.legenda)}" loading="lazy"><input data-leg="${f.id}" value="${esc(f.legenda)}" placeholder="Legenda" aria-label="Legenda da foto ${i + 1}"><div class="bts"><button class="bt" data-sobe="${f.id}"${i ? '' : ' disabled'} aria-label="Mover para antes">←</button><button class="bt" data-ve="${f.id}">${f.visivel ? 'Esconder' : 'Mostrar'}</button><button class="bt ruim" data-xf="${f.id}">Excluir</button></div></div>`).join('')}</div></section>`;
    },
    ajustes() {
      return cabe('Ajustes') + formC([['pix_chave', 'Chave PIX'], ['pix_nome', 'Nome de quem recebe']], 'Recebimento')
        + formC([['wifi_nome', 'Nome do Wi-Fi'], ['wifi_senha', 'Senha do Wi-Fi'], ['portaria_senha', 'Senha da portaria ou da porta'], ['acesso_obs', 'Instruções de chegada', '', 2]], 'Dados de acesso', 'O Wi-Fi sai no contrato. A senha da portaria e as instruções aparecem só no link do hóspede, com o contrato assinado e a partir de 3 dias antes da entrada, a não ser que você use {portaria_senha} no texto do contrato.')
        + `<section class="cx"><h2>Mensagem de WhatsApp</h2><textarea id="mg" aria-label="Mensagem de WhatsApp">${esc(S.mensagem)}</textarea><p style="margin:6px 0 12px">Pode usar {nome}, {check_in}, {check_out}, {status}, {valor} e {link}.</p><button class="bt cheio" data-mg>Salvar mensagem</button></section>`
        + (op.demo ? '' : '<section class="cx"><h2>Trocar senha</h2><form id="fs" class="campos solta"><label>Senha atual<input type="password" name="atual" autocomplete="current-password" required></label><label>Nova senha<input type="password" name="nova" minlength="8" autocomplete="new-password" required></label><div class="todo"><button class="bt cheio">Trocar senha</button></div></form></section>');
    },
    mais() { return cabe('Mais') + `<div class="mais">${MENU.filter(m => ['hospedes', 'divulgar', 'precos', 'contrato', 'canais', 'site', 'ajustes'].includes(m[0])).map(([k, n]) => `<button data-t="${k}">${n}</button>`).join('')}${op.demo ? '' : '<a href="/" target="_blank">Abrir o site</a><a href="/sair">Sair</a>'}</div>`; }
  };
  function linhaP(p) { const b = B(p.reserva), at = !p.pago && p.vence < S.hoje; return `<div class="linha"><button class="linha g" style="border:0;padding:0" data-r="${p.reserva}"><span class="g"><b>${esc(H(b.hospede).nome)}</b><small>${esc(p.nota || 'Parcela')}, ${p.pago ? 'pago em ' + br(p.pagoEm) : 'vence em ' + br(p.vence)}</small></span></button><span class="v">${R$(p.valor)}<br>${p.pago ? tag('pago') : at ? tag('atrasado') : ''}</span>${p.pago ? '' : `<button class="bt" data-pago="${p.id}">Recebi</button>`}</div>`; }
  function formC(cs, tit, sub = '') { return `<form class="cx" data-cfg><h2>${tit}</h2>${sub ? `<p style="margin:-6px 0 14px">${sub}</p>` : ''}<div class="campos solta">${cs.map(([k, n, d, g]) => `<label class="${g ? 'todo' : ''}">${n}${d ? `<small>${d}</small>` : ''}${g == 2 ? `<textarea id="c-${k}" name="${k}">${esc(S.config[k])}</textarea>` : `<input id="c-${k}" name="${k}" value="${esc(S.config[k])}">`}</label>`).join('')}</div><button class="bt cheio" style="margin-top:14px">Salvar</button></form>`; }

  function pinta(topo) {
    const it = (k, n) => `<button data-t="${k}" class="${tela == k ? 'on' : ''}"${tela == k ? ' aria-current="page"' : ''}>${ic(k)}${n}</button>`;
    $('#lado').innerHTML = `<div class="tit">${esc(S.config.site_nome)}</div>` + MENU.map(([k, n]) => it(k, n)).join('') + (op.demo ? '' : '<a class="fim" href="/" target="_blank">Abrir o site</a><a href="/sair">Sair</a>');
    const b5 = ['inicio', 'calendario', 'reservas', 'financeiro']; $('#baixo').innerHTML = [...b5.map(k => [k, MENU.find(m => m[0] == k)[1]]), ['mais', 'Mais']].map(([k, n]) => it(k, n)).join('').replace(/data-t="mais" class=""/, `data-t="mais" class="${b5.includes(tela) ? '' : 'on'}"`);
    $('#miolo').innerHTML = T[tela](); if (tela == 'divulgar') contaSel(); if (topo) scrollTo(0, 0);
  }
  const vai = t => { tela = t; busca = ''; pinta(true); };

  /* fichas */
  const F = $('#ficha');
  const abre = (tit, html) => { F.innerHTML = `<div class="top"><h2>${tit}</h2><button class="x" data-fecha aria-label="Fechar">✕</button></div><div class="corpo">${html}</div>`; if (!F.open) F.showModal(); F.scrollTop = 0; };
  const erro = t => { const e = F.open && F.querySelector('.erro'); if (e) { e.textContent = t; e.scrollIntoView({block: 'nearest'}); } else aviso(t); };
  async function faz(p, ok, fecha) { try { const r = await p; if (r.estado) S = r.estado; if (fecha) F.close(); pinta(); if (ok) aviso(ok); return r; } catch (e) { erro(e.message); } }
  const inp = (n, k, v, x = '') => `<label>${n}<input name="${k}" value="${esc(v)}" ${x}></label>`;
  const confirma = (el, t) => { if (el.dataset.ok) return true; el.dataset.ok = 1; el.textContent = t || 'Toque de novo para confirmar'; setTimeout(() => { delete el.dataset.ok; }, 4000); return false; };

  function fichaR(id, dia) {
    const b = id ? B(id) : {entrada: dia || '', saida: dia ? mais(dia, 2) : '', status: 'confirmada', forma: 'PIX', valor: '', obs: '', pessoas: ''}, h = id ? H(b.hospede) : null;
    abre(id ? esc(h.nome) : 'Nova reserva', (id ? `<div class="bts">${tag(situ(b))}${b.assinada ? '<span class="tag t-confirmada">Contrato assinado</span>' : b.status == 'confirmada' ? '<span class="tag t-pendente">Falta assinar o contrato</span>' : ''}</div>${b.mensagem ? `<p>“${esc(b.mensagem)}”</p>` : ''}${op.demo ? '' : quadroAssina(b, h)}<div class="bts">${b.status == 'pendente' ? `<button class="bt cheio" data-st="confirmada">Confirmar reserva</button><button class="bt" data-st="cancelada">Recusar</button>` : ''}${h.telefone ? `<a class="bt" target="_blank" rel="noopener" href="${esc(wa(h.telefone, msg(b)))}">WhatsApp</a>` : ''}<button class="bt" data-cp="${esc(b.link)}">Copiar link do hóspede</button><button class="bt" data-verct="${id}">Ver contrato</button>${op.demo ? '' : `<a class="bt" target="_blank" href="/painel/contrato/${id}.pdf">Contrato em PDF</a><a class="bt" target="_blank" href="/painel/recibo/${id}.pdf">Recibo</a>`}</div>` : '')
      + `<form id="fr" data-id="${id || ''}" class="campos"><div class="todo">${id ? `<input type="hidden" name="hospede" value="${b.hospede}"><button type="button" class="bt" data-h="${b.hospede}">Dados do hóspede</button>` : `<label>Hóspede<select name="hospede" id="fr-h"><option value="">Novo hóspede</option>${S.hospedes.map(x => `<option value="${x.id}">${esc(x.nome)}</option>`).join('')}</select></label><div class="campos" id="fr-n" style="margin-top:12px">${inp('Nome', 'nome', '')}${inp('Telefone', 'telefone', '', 'inputmode="tel"')}</div>`}</div>
      ${inp('Entrada', 'entrada', b.entrada, 'type="date" required')}${inp('Saída', 'saida', b.saida, 'type="date" required')}
      ${inp('Valor total (R$)', 'valor', b.valor ?? '', 'inputmode="decimal"')}${inp('Pessoas', 'pessoas', b.pessoas ?? '', 'type="number" min="1" max="30"')}
      <label>Situação<select name="status">${['confirmada', 'pendente', 'cancelada'].map(s => `<option${s == b.status ? ' selected' : ''} value="${s}">${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select></label>${inp('Pagamento por', 'forma', b.forma)}
      <label class="todo">Anotações<textarea name="obs" style="min-height:70px">${esc(b.obs)}</textarea></label>${b.assinada ? '<div class="todo"><p>Este contrato foi assinado e guarda os dados daquele dia. Mudanças em Ajustes não entram nele. Se você mudar as datas ou o valor, o hóspede precisa assinar de novo.</p><button type="button" class="bt" style="margin-top:10px" data-refaz>Refazer com os dados atuais</button></div>' : ''}
      <p class="erro todo" role="alert"></p><div class="todo bts"><button class="bt cheio">Salvar reserva</button>${id ? `<button type="button" class="bt ruim" data-x="reservas/${id}">Excluir</button>` : ''}</div></form>`
      + (id ? `<section><div class="cabe" style="margin-bottom:4px"><h3>Pagamentos</h3><button class="bt" data-p="0" data-rid="${id}">Adicionar</button></div>${pags(id).map(p => `<div class="linha"><span class="g"><b>${R$(p.valor)}</b><small>${esc(p.nota || 'Parcela')}, ${p.pago ? 'pago em ' + br(p.pagoEm) : 'vence em ' + br(p.vence)}</small></span>${p.pago ? tag('pago') : `<button class="bt" data-pago="${p.id}">Recebi</button>`}<button class="bt" data-p="${p.id}" data-rid="${id}">Editar</button></div>`).join('') || '<p class="vazio">Ao confirmar a reserva, o sinal e o saldo entram aqui sozinhos.</p>'}</section>` : ''));
  }
  function fichaH(id) { const h = S.hospedes.find(x => x.id == id) || {}; abre(id ? 'Dados do hóspede' : 'Novo hóspede', `<form class="campos solta" data-salva="hospedes" data-id="${id || ''}">${inp('Nome', 'nome', h.nome, 'required')}${inp('Telefone', 'telefone', h.telefone)}${inp('E-mail', 'email', h.email)}${inp('CPF', 'cpf', h.cpf)}${inp('RG', 'rg', h.rg)}<label class="todo">Endereço<input name="endereco" value="${esc(h.endereco)}"></label><label class="todo">Acompanhantes<small>Um por linha</small><textarea name="acompanhantes">${esc(h.acompanhantes)}</textarea></label><label class="todo">Anotações<textarea name="obs" style="min-height:70px">${esc(h.obs)}</textarea></label><p class="erro todo" role="alert"></p><div class="todo bts"><button class="bt cheio">Salvar</button>${id ? `<button type="button" class="bt ruim" data-x="hospedes/${id}">Excluir</button>` : ''}</div></form>`); }
  function fichaP(id, rid) { const p = S.pagamentos.find(x => x.id == id) || {vence: S.hoje}; abre('Pagamento', `<form class="campos" data-salva="pagamentos" data-id="${id || ''}" data-volta="${rid}"><input type="hidden" name="reserva" value="${rid}">${inp('Valor (R$)', 'valor', p.valor, 'inputmode="decimal" required')}${inp('Vencimento', 'vence', p.vence, 'type="date" required')}<label class="todo">Descrição<input name="nota" value="${esc(p.nota)}" placeholder="Sinal, saldo, taxa extra"></label><label class="todo"><input type="checkbox" name="pago"${p.pago ? ' checked' : ''}>Já recebi este valor</label>${inp('Recebido em', 'pagoEm', p.pagoEm || '', 'type="date"')}<p class="erro todo" role="alert"></p><div class="todo bts"><button class="bt cheio">Salvar</button>${id ? `<button type="button" class="bt ruim" data-x="pagamentos/${id}" data-volta="${rid}">Excluir</button>` : ''}</div></form>`); }
  const simples = (col, tit, id, campos) => abre(tit, `<form class="campos" data-salva="${col}" data-id="${id || ''}">${campos}<p class="erro todo" role="alert"></p><div class="todo bts"><button class="bt cheio">Salvar</button>${id ? `<button type="button" class="bt ruim" data-x="${col}/${id}">Excluir</button>` : ''}</div></form>`);
  const fichaB = (id, dia) => { const x = S.bloqueios.find(y => y.id == id) || {inicio: dia || '', fim: dia ? mais(dia, 1) : ''}; simples('bloqueios', 'Bloquear datas', id, inp('De', 'inicio', x.inicio, 'type="date" required') + inp('Até (dia em que libera)', 'fim', x.fim, 'type="date" required') + `<label class="todo">Motivo<input name="nota" value="${esc(x.nota)}" placeholder="Uso da família, manutenção"></label>`); };
  const fichaT = id => { const t = S.tarifas.find(y => y.id == id) || {}; simples('tarifas', 'Preço por período', id, `<label class="todo">Nome<input name="nome" value="${esc(t.nome)}" placeholder="Réveillon, Carnaval, Férias"></label>` + inp('Primeira noite', 'inicio', t.inicio, 'type="date" required') + inp('Última noite', 'fim', t.fim, 'type="date" required') + inp('Diária (R$)', 'diaria', t.diaria, 'inputmode="decimal" required') + inp('Mínimo de noites', 'minimo', t.minimo ?? '', 'type="number" min="1"')); };
  const fichaC = id => { const c = S.calendarios.find(y => y.id == id) || {nome: 'Airbnb'}; simples('calendarios', 'Ligar calendário', id, `<label class="todo">Site<input name="nome" value="${esc(c.nome)}" list="sites" required><datalist id="sites"><option>Airbnb<option>Booking<option>Vrbo<option>Google Agenda</datalist></label><label class="todo">Link do calendário (.ics)<small>Pode deixar vazio agora e colar depois</small><input name="url" value="${esc(c.url)}" placeholder="https://" inputmode="url"></label>`); };

  /* cliques */
  raiz.addEventListener('click', async e => {
    const el = e.target.closest('button,a,label.linha,[data-dia],[data-r],[data-bl]'); if (!el || !raiz.contains(el)) return; const d = el.dataset;
    if ('fecha' in d) F.close();
    else if (d.mod) { promo = MODELOS[d.mod][1](); pinta(); }
    else if ('prs' in d) faz(api.salvar('config', {promo}), 'Mensagem salva');
    else if (d.todos) { const q = busca.toLowerCase(); contatos().filter(h => !h.semPromo && (h.nome + h.telefone).toLowerCase().includes(q)).forEach(h => d.todos == 1 ? sel.add(h.id) : sel.delete(h.id)); pinta(); }
    else if (d.poe) { e.preventDefault(); faz(api.salvar('divulgacao', {id: +d.poe, semPromo: false}), 'Liberado para receber'); }
    else if ('prvai' in d) { if (!promo.trim()) return aviso('Escreva a mensagem primeiro.'); fila = escolhidos().map(h => ({id: h.id})); pos = 0; api.salvar('config', {promo}).catch(() => {}); fichaEnvio(); }
    else if ('envia' in d) { const h = fila[pos]; h.ok = true; sel.delete(h.id); pos++; setTimeout(async () => { fichaEnvio(); await faz(api.salvar('divulgacao', {id: h.id, enviado: true})); }, 400); }
    else if ('pula' in d) { pos++; fichaEnvio(); }
    else if ('volta1' in d) { pos--; fichaEnvio(); }
    else if ('tira' in d) { const h = fila[pos]; if (await faz(api.salvar('divulgacao', {id: h.id, semPromo: true}), 'Não recebe mais divulgação')) { sel.delete(h.id); pos++; fichaEnvio(); } }
    else if (d.t) vai(d.t);
    else if ('nova' in d) fichaR(0);
    else if ('bloq' in d) fichaB(0);
    else if (d.r) fichaR(+d.r);
    else if (d.bl) fichaB(+d.bl);
    else if (d.dia) fichaR(0, d.dia);
    else if (d.m) { mesRef.setMonth(mesRef.getMonth() + +d.m); pinta(); }
    else if ('h' in d) fichaH(+d.h);
    else if ('p' in d) fichaP(+d.p, d.rid);
    else if ('tar' in d) fichaT(+d.tar);
    else if ('cal' in d) fichaC(+d.cal);
    else if (d.cp) copiar(d.cp);
    else if (d.st) { const id = +F.querySelector('#fr').dataset.id, b = B(id); if (d.st == 'cancelada' && !confirma(el)) return; if (await faz(api.salvar('reservas', {...b, status: d.st}), d.st == 'confirmada' ? 'Reserva confirmada. Envie o link pelo WhatsApp.' : 'Pedido recusado e datas liberadas')) fichaR(id); }
    else if (d.pago) { const p = S.pagamentos.find(x => x.id == d.pago), a = F.open; if (await faz(api.salvar('pagamentos', {...p, pago: true, pagoEm: S.hoje}), 'Pagamento registrado') && a) fichaR(p.reserva); }
    else if (d.x) { if (!confirma(el)) return; const [c, i] = d.x.split('/'); if (await faz(api.excluir(c, +i), 'Excluído', true) && d.volta) fichaR(+d.volta); }
    else if ('refaz' in d) { const id = +F.querySelector('#fr').dataset.id; if (confirma(el, 'O hóspede terá que assinar de novo. Confirmar?') && await faz(api.salvar('reassinar', {id}), 'Contrato refeito. Envie o link para o hóspede assinar.')) fichaR(id); }
    else if (d.verct) { try { const r = await api.contrato(+d.verct); abre('Contrato', `<div class="papel">${esc(r.texto).replace('{assinatura_locador}', '[assinatura do locador]').replace('{assinatura_locatario}', '[assinatura do hóspede]')}</div><div class="bts"><button class="bt" data-r="${d.verct}">Voltar para a reserva</button></div>`); } catch (x) { erro(x.message); } }
    else if ('sync' in d) { el.disabled = true; el.textContent = 'Sincronizando…'; await faz(api.sincronizar(), 'Calendários atualizados'); }
    else if ('ct' in d) faz(api.salvar('config', {contrato: $('#ct').value}), 'Contrato salvo');
    else if ('ctp' in d) { if (confirma(el, 'Trocar mesmo? Toque de novo')) $('#ct').value = S.contratoPadrao, aviso('Modelo novo carregado. Toque em Salvar texto.'); }
    else if ('mg' in d) faz(api.salvar('config', {mensagem: $('#mg').value}), 'Mensagem salva');
    else if (d.ve) { const f = S.fotos.find(x => x.id == d.ve); faz(api.salvar('fotos', {...f, visivel: !f.visivel}), 'Foto atualizada'); }
    else if (d.xf) { if (confirma(el, 'Confirmar')) faz(api.excluir('fotos', +d.xf), 'Foto excluída'); }
    else if (d.sobe) { const i = S.fotos.findIndex(x => x.id == d.sobe), L = [...S.fotos]; [L[i - 1], L[i]] = [L[i], L[i - 1]]; for (const [n, f] of L.entries()) if (f.ordem != n) { try { S = (await api.salvar('fotos', {...f, ordem: n})).estado; } catch (x) { return erro(x.message); } } pinta(); }
  });
  raiz.addEventListener('keydown', e => { if ((e.key == 'Enter' || e.key == ' ') && e.target.dataset.dia) { e.preventDefault(); fichaR(0, e.target.dataset.dia); } });
  raiz.addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, o = Object.fromEntries(new FormData(f)), id = +f.dataset.id || null, bt = f.querySelector('.bt.cheio');
    if (bt.disabled) return; bt.disabled = true; f.querySelectorAll('[type=checkbox]').forEach(c => o[c.name] = c.checked);
    if ('cfg' in f.dataset) await faz(api.salvar('config', o), 'Salvo');
    else if (f.id == 'fr') { const r = await faz(api.salvar('reservas', {...o, id}), 'Reserva salva'); if (r) fichaR(r.id || id); }
    else if (f.id == 'fs') await faz(api.senha(o), 'Senha trocada');
    else if (f.dataset.salva) { if (await faz(api.salvar(f.dataset.salva, {...o, id}), 'Salvo', true) && f.dataset.volta) fichaR(+f.dataset.volta); }
    bt.disabled = false;
  });
  raiz.addEventListener('input', e => { if (e.target.id == 'pr') { promo = e.target.value; const h = contatos().find(h => sel.has(h.id)) || {nome: 'Maria'}; $('#pr-ver').textContent = textoPromo(h); } if (e.target.id == 'busca') { busca = e.target.value; const p = e.target.selectionStart; pinta(); const n = $('#busca'); n.focus(); n.setSelectionRange(p, p); } });
  raiz.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.sel) { t.checked ? sel.add(+t.dataset.sel) : sel.delete(+t.dataset.sel); contaSel(); }
    else if (t.id == 'pr-pub') { publico = t.value; padraoSel(); pinta(); }
    else if (t.id == 'filtro') { filtro = t.value; pinta(); }
    else if (t.id == 'fr-h') F.querySelector('#fr-n').hidden = !!t.value, F.querySelector('#fr-n').style.display = t.value ? 'none' : '';
    else if (t.dataset.arq && t.files[0]) { aviso('Enviando imagem…'); faz(api.arquivo(t.dataset.arq, t.files[0]), 'Imagem enviada'); }
    else if (t.dataset.leg) { const f = S.fotos.find(x => x.id == t.dataset.leg); faz(api.salvar('fotos', {...f, legenda: t.value}), 'Legenda salva'); }
  });
  F.addEventListener('click', e => { if (e.target == F) F.close(); });
  const carrega = async () => { try { const n = (await api.estado()); S = n; mesRef = mesRef || (() => { const x = D(S.hoje); x.setDate(1); return x; })(); pinta(); } catch (e) { $('#miolo').innerHTML = `<p class="alerta">${esc(e.message)}</p>`; } };
  // volta para a aba: busca novidades, se nada estiver sendo digitado
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !F.open && ['inicio', 'calendario', 'reservas', 'financeiro'].includes(tela)) carrega(); });
  carrega();
  return {carrega, vai};
}
