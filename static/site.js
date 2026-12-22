function iniciarSite(D, api, BASE) {
  const raiz = document.querySelector('.site'), $ = s => raiz.querySelector(s), $$ = s => [...raiz.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const C = D.cfg, reais = v => v.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});
  const MES = 'janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');
  const d = s => { const [a, m, x] = s.split('-').map(Number); return new Date(a, m - 1, x, 12); };
  const iso = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  const mais = (s, n) => { const x = d(s); x.setDate(x.getDate() + n); return iso(x); };
  const curto = s => s ? d(s).toLocaleDateString('pt-BR', {day: 'numeric', month: 'short'}).replace('.', '') : 'Escolher';
  const num = v => { v = String(v || ''); if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.'); return parseFloat(v) || 0; };
  let ini = null, fim = null, ref = d(D.hoje); ref.setDate(1);

  $$('[data-c]').forEach(e => e.textContent = C[e.dataset.c]);
  const max = parseInt(C.max_hospedes) || 7;
  $('#cap').textContent = 'Até ' + max;
  $('#p-hospedes').innerHTML = Array.from({length: max}, (_, i) => `<option value="${i + 1}"${i == 1 ? ' selected' : ''}>${i + 1} ${i ? 'pessoas' : 'pessoa'}</option>`).join('');

  /* fotos */
  const F = D.fotos, img = n => F.findIndex(f => f.url.includes('/' + n + '.jpg'));
  if (F[0]) $('#capa').src = F[0].url;
  const bloco = L => L.filter(([n]) => img(n) >= 0).map(([n, k, t, x]) => `<figure class="${k}"><button type="button" data-f="${img(n)}" aria-label="Ampliar foto: ${t}"><img src="${esc(F[img(n)].url)}" alt="${esc(F[img(n)].legenda)}" loading="lazy"></button><figcaption><h3>${t}</h3><p>${x}</p></figcaption></figure>`).join('');
  $('#terreo').innerHTML = bloco([['sala', 'a7', 'Sala para todo mundo', 'Dois sofás grandes de frente para a TV, com ventilador de teto e passa-prato para a cozinha.'], ['jantar', 'a5', 'Mesa para seis', 'As portas de vidro abrem para fora e deixam a luz entrar.'], ['cozinha', 'a4', 'Cozinha pronta', 'Fogão, geladeira, micro-ondas e purificador de água.'], ['entrada', 'a4', 'Tudo integrado', 'Da entrada já se vê a sala e o quintal. O lavabo fica ali ao lado.'], ['jardim', 'a4', 'Jardim na porta', 'Ixoras, palmeiras e a vaga do carro logo em frente.']]);
  $('#cima').innerHTML = bloco([['suite', 'a4', 'Suíte principal', 'Cama de casal, nichos e banheiro próprio.'], ['suite2', 'a4', 'Ar-condicionado', 'Para dormir bem mesmo no verão.'], ['banheiro', 'a4', 'Banheiro da suíte', 'Bancada, armário com espelho e box.']]);
  $('#fita').innerHTML = F.map((f, i) => `<button type="button" data-f="${i}" aria-label="Ampliar foto ${i + 1}"><img src="${esc(f.url)}" alt="${esc(f.legenda)}" loading="lazy"></button>`).join('');
  $$('[data-rola]').forEach(b => b.onclick = () => $('#fita').scrollBy({left: b.dataset.rola * $('#fita').clientWidth * .8, behavior: 'smooth'}));
  let foto = 0; const lupa = $('#lupa');
  const abre = i => { foto = (i + F.length) % F.length; $('#l-img').src = F[foto].url; $('#l-img').alt = $('#l-leg').textContent = F[foto].legenda; $('#l-conta').textContent = `${foto + 1} de ${F.length}`; if (!lupa.open) lupa.showModal(); };
  raiz.addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) abre(+b.dataset.f); });
  $('#l-ant').onclick = () => abre(foto - 1); $('#l-prox').onclick = () => abre(foto + 1); $('#l-fecha').onclick = () => lupa.close();
  lupa.onkeydown = e => { if (e.key == 'ArrowLeft') abre(foto - 1); if (e.key == 'ArrowRight') abre(foto + 1); };
  let tx; lupa.ontouchstart = e => tx = e.touches[0].clientX; lupa.ontouchend = e => { const k = e.changedTouches[0].clientX - tx; if (Math.abs(k) > 50) abre(foto + (k < 0 ? 1 : -1)); };

  /* vídeo */
  const v = $('#filme'); v.poster = BASE + 'tour.jpg'; v.src = BASE + 'tour.mp4';
  $('#caps').innerHTML = [['Entrada', 0], ['Sala', 2], ['Cozinha', 5], ['Mesa de jantar', 10], ['Lavabo', 12], ['Suíte 1', 15], ['Varanda', 22], ['Suíte 2', 27]].map(([n, t]) => `<li><button type="button" data-t="${t}">${n}<span>0:${String(t).padStart(2, '0')}</span></button></li>`).join('');
  $$('[data-t]').forEach(b => b.onclick = () => { const vai = () => { v.currentTime = +b.dataset.t; v.play().catch(() => {}); }; v.readyState ? vai() : (v.addEventListener('loadedmetadata', vai, {once: true}), v.load()); v.scrollIntoView({block: 'nearest', behavior: 'smooth'}); });

  /* calendário */
  // a noite s está ocupada se algum período cobre s; o dia da saída continua livre para entrar
  const cheia = s => D.ocupados.some(([a, z]) => a <= s && s < z);
  const livreAte = (a, z) => !D.ocupados.some(([x, y]) => x < z && y > a);
  function mes(r) {
    const a = r.getFullYear(), m = r.getMonth(), n = new Date(a, m + 1, 0).getDate(); let h = '<span></span>'.repeat(new Date(a, m, 1).getDay());
    for (let i = 1; i <= n; i++) {
      const s = iso(new Date(a, m, i, 12)), c = [], ch = cheia(s), passou = s < D.hoje;
      const saida = ini && !fim && s > ini && livreAte(ini, s);
      if (ch && !passou && !saida) c.push('cheio');
      if (s == ini) c.push('ini'); if (s == ini && !fim) c.push('so'); if (s == fim) c.push('fim'); if (ini && fim && s > ini && s < fim) c.push('meio');
      h += `<button type="button" data-d="${s}" class="${c.join(' ')}"${passou || (ch && !saida && s != fim) ? ' disabled' : ''} aria-label="${i} de ${MES[m]}${ch && !saida ? ', ocupado' : ''}"${s == ini || s == fim ? ' aria-pressed="true"' : ''}>${i}</button>`;
    }
    return `<div class="mes"><h3>${MES[m][0].toUpperCase() + MES[m].slice(1)} ${a}</h3><div class="dias">${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].map(x => `<span>${x}</span>`).join('')}${h}</div></div>`;
  }
  function conta() {
    const noites = Math.round((d(fim) - d(ini)) / 864e5); let total = 0, minimo = parseInt(C.min_noites) || 1, falta = false;
    for (let s = ini; s < fim; s = mais(s, 1)) {
      const t = D.tarifas.filter(t => t.inicio <= s && s <= t.fim).sort((a, b) => (d(a.fim) - d(a.inicio)) - (d(b.fim) - d(b.inicio)))[0], w = d(s).getDay();
      const x = t ? t.diaria : (num(C.diaria_fds) && w > 4 ? num(C.diaria_fds) : num(C.diaria));
      if (t && t.minimo) minimo = Math.max(minimo, t.minimo); if (!x) falta = true; total += x;
    }
    return {noites, minimo, diarias: total, limpeza: num(C.taxa_limpeza), total: falta ? null : total + num(C.taxa_limpeza)};
  }
  function pinta() {
    $('#meses').innerHTML = mes(ref) + mes(new Date(ref.getFullYear(), ref.getMonth() + 1, 1));
    $('#mAnt').disabled = iso(ref).slice(0, 7) <= D.hoje.slice(0, 7);
    $$('[data-ver]').forEach(e => e.textContent = curto(e.dataset.ver == 'ini' ? ini : fim));
    const c = $('#conta'), L = (a, b, k = '') => `<div class="${k}"><dt>${a}</dt><dd>${b}</dd></div>`; let ok = false;
    if (ini && fim) {
      const q = conta(); ok = q.noites >= q.minimo;
      c.innerHTML = !ok ? `<p class="erro">Nessas datas o mínimo é de ${q.minimo} noites.</p>` : q.total === null ? L(q.noites + (q.noites > 1 ? ' noites' : ' noite'), 'valor sob consulta', 'tot')
        : L(`${q.noites} noite${q.noites > 1 ? 's' : ''}`, reais(q.diarias)) + (q.limpeza ? L('Taxa de limpeza', reais(q.limpeza)) : '') + L('Total', reais(q.total), 'tot');
      $('#barra-txt').textContent = q.total ? reais(q.total) : `${q.noites} noites`;
    } else c.innerHTML = `<p class="aviso">${ini ? 'Agora escolha o dia da saída.' : 'Escolha as datas no calendário para ver o valor.'}</p>`;
    $('#p-enviar').disabled = !ok;
  }
  $('#meses').onclick = e => {
    const b = e.target.closest('[data-d]'); if (!b || b.disabled) return; const s = b.dataset.d;
    if (!ini || fim || s <= ini || !livreAte(ini, s)) { if (cheia(s)) return; ini = s; fim = null; } else fim = s;
    pinta(); const n = $(`[data-d="${s}"]`); if (n) n.focus({preventScroll: true});
  };
  $('#mAnt').onclick = () => { ref.setMonth(ref.getMonth() - 1); pinta(); };
  $('#mProx').onclick = () => { ref.setMonth(ref.getMonth() + 1); pinta(); };
  $$('[data-ir]').forEach(b => b.onclick = () => $('#reservar').scrollIntoView({behavior: 'smooth'}));
  if (d(D.hoje).getDate() > 20 && innerWidth < 760) ref.setMonth(ref.getMonth() + 1);
  pinta();
  const atualiza = async () => { try { D.ocupados = (await api.disponibilidade()).ocupados; if (ini && fim && !livreAte(ini, fim)) ini = fim = null; pinta(); } catch (e) {} };
  document.addEventListener('visibilitychange', () => document.hidden || atualiza());

  /* pedido */
  const form = $('#pedido');
  form.onsubmit = async e => {
    e.preventDefault(); const b = $('#p-enviar'), erro = $('#p-erro'); erro.textContent = '';
    const p = Object.fromEntries(new FormData(form)); p.entrada = ini; p.saida = fim;
    if ((p.nome || '').trim().length < 3) { erro.textContent = 'Escreva seu nome.'; $('#p-nome').focus(); return; }
    if ((p.telefone || '').replace(/\D/g, '').length < 10) { erro.textContent = 'Escreva seu WhatsApp com DDD.'; $('#p-telefone').focus(); return; }
    b.disabled = true; b.textContent = 'Enviando…';
    try {
      const r = await api.pedido(p);
      $('#f-txt').textContent = `${p.nome.split(' ')[0]}, suas datas de ${curto(ini)} a ${curto(fim)} estão separadas. Você recebe a confirmação pelo WhatsApp.`;
      $('#f-wa').hidden = !r.whatsapp; $('#f-wa').style.display = r.whatsapp ? '' : 'none'; if (r.whatsapp) $('#f-wa').href = r.whatsapp;
      if (r.link) $('#f-link').href = r.link; else $('#f-link').style.display = 'none';
      form.classList.add('enviado'); form.reset(); form.scrollIntoView({block: 'center', behavior: 'smooth'}); ini = fim = null; atualiza();
    } catch (x) { erro.textContent = x.message; atualiza(); }
    b.textContent = 'Pedir reserva'; b.disabled = !(ini && fim);
  };

  /* preços */
  if (num(C.diaria)) {
    const R = v => v.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL', maximumFractionDigits: v % 1 ? 2 : 0}), li = (a, b, v) => `<div><span>${a}<small>${b}</small></span><b>${R(v)}</b></div>`, fds = num(C.diaria_fds);
    $('#tabela').innerHTML = '<h3>Preço por noite</h3>' + li(fds ? 'Domingo a quinta' : 'Todos os dias', `mínimo de ${C.min_noites} noites`, num(C.diaria)) + (fds ? li('Sexta e sábado', `mínimo de ${C.min_noites} noites`, fds) : '')
      + D.tarifas.filter(t => t.fim >= D.hoje).slice(0, 5).map(t => li(esc(t.nome || 'Temporada'), `${curto(t.inicio)} a ${curto(t.fim)}${t.minimo ? `, mínimo de ${+t.minimo} noites` : ''}`, t.diaria)).join('');
  }

  /* textos */
  $('#q-hora').textContent = `Entrada a partir das ${C.hora_entrada} e saída até as ${C.hora_saida}. A estadia mínima é de ${C.min_noites} noites e pode ser maior em feriados.`;
  $('#q-pag').textContent = `Depois da confirmação, você paga ${C.sinal_pct}% de sinal para garantir as datas. O restante é pago antes da chegada. Os valores e vencimentos ficam no link da sua reserva e no contrato.`;
  $('#q-regras').textContent = C.regras;
  if (C.whatsapp) { const n = C.whatsapp.replace(/\D/g, ''), a = $('#pe-wa'); a.hidden = false; a.href = 'https://wa.me/' + (n.length > 11 || C.whatsapp.trim()[0] == '+' ? n : '55' + n); a.textContent = 'WhatsApp ' + C.whatsapp; }
  if ('IntersectionObserver' in window) new IntersectionObserver(([x]) => $('#barra').classList.toggle('some', x.isIntersecting)).observe($('#reservar'));
  return {atualiza};
}
