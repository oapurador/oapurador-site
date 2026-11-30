const DATA_DIR = 'data/';
const versaoDados = Date.now();
const rankingId = new URLSearchParams(window.location.search).get('ranking');
let rankingDir = '';
const state = {
  manifest: null,
  rows: [],
  futureRows: [],
  futureByKey: new Map(),
  discardCount: 0,
  bonusMinimum: 0,
  showFuture: false,
};

const elements = {
  event: document.querySelector('#event-name'),
  title: document.querySelector('#ranking-title'),
  status: document.querySelector('#ranking-status'),
  updated: document.querySelector('#updated-at'),
  controls: document.querySelector('#controls'),
  discardControl: document.querySelector('#discard-control'),
  discardRange: document.querySelector('#discard-range'),
  discardValue: document.querySelector('#discard-value'),
  discardTicks: document.querySelector('#discard-ticks'),
  bonusControl: document.querySelector('#bonus-control'),
  bonusRange: document.querySelector('#bonus-range'),
  bonusValue: document.querySelector('#bonus-value'),
  bonusTicks: document.querySelector('#bonus-ticks'),
  futureControl: document.querySelector('#future-control'),
  showFuture: document.querySelector('#show-future'),
  search: document.querySelector('#search'),
  list: document.querySelector('#ranking-list'),
  empty: document.querySelector('#empty-state'),
  count: document.querySelector('#result-count'),
  averageLegend: document.querySelector('#average-legend'),
  rankingMethod: document.querySelector('#ranking-method'),
  criteriaSummary: document.querySelector('#criteria-summary'),
  calculationLogSection: document.querySelector('#calculation-log-section'),
  calculationLog: document.querySelector('#calculation-log'),
};

async function carregar() {
  try {
    let id = rankingId;
    if (!id) {
      const eventResponse = await fetch(`${DATA_DIR}evento.json?v=${versaoDados}`, { cache: 'no-store' });
      if (!eventResponse.ok) throw new Error('O manifesto do evento não foi encontrado.');
      const eventData = await eventResponse.json();
      id = eventData.evento.ranking_id;
    }
    rankingDir = `${DATA_DIR}rankings/${encodeURIComponent(id)}/`;
    const manifestResponse = await fetch(`${rankingDir}manifest.json?v=${versaoDados}`, { cache: 'no-store' });
    if (!manifestResponse.ok) throw new Error('Os arquivos de dados do ranking não foram encontrados.');
    state.manifest = await manifestResponse.json();
    const arquivoInscricoes = state.manifest.inscricoes_futuras?.arquivo || 'etapas/3/inscricoes.csv';
    const [csvResponse, futureCsv] = await Promise.all([
      fetch(`${rankingDir}ranking.csv?v=${versaoDados}`, { cache: 'no-store' }),
      fetch(`${DATA_DIR}${arquivoInscricoes}?v=${versaoDados}`, { cache: 'no-store' }).catch(() => null),
    ]);
    if (!csvResponse.ok) {
      throw new Error('Os arquivos de dados do ranking não foram encontrados.');
    }

    state.rows = objetosCsv(await csvResponse.text());
    await carregarDetalhesCalculo();
    if (futureCsv?.ok) {
      state.futureRows = objetosCsv(await futureCsv.text());
    }
    prepararInscricoesFuturas();
    elements.averageLegend.hidden = !state.rows.some((linha) =>
      state.manifest.fontes.some((fonte) => linha[`fonte_${fonte.id}_media`] === 'true'),
    );
    prepararCabecalho();
    prepararControles();
    renderizar();
  } catch (error) {
    const mensagem = window.location.protocol === 'file:'
      ? 'O navegador bloqueia a leitura dos CSVs quando a página é aberta como arquivo local. Inicie um servidor nesta pasta com “python -m http.server 8000” e abra http://localhost:8000/ranking.html.'
      : `Não foi possível carregar os dados: ${error.message}`;
    elements.list.innerHTML = `<div class="card loading">${escapar(mensagem)}</div>`;
  }
}

async function carregarDetalhesCalculo() {
  const criterios = state.manifest.criterios || [];
  if (criterios.length) {
    const grupos = [
      ['Configuração', 'Configuração'],
      ['Filtro', 'Filtros'],
      ['Pontuação', 'Pontuação'],
      ['Desempate', 'Desempates'],
    ];
    elements.criteriaSummary.innerHTML = grupos.map(([finalidade, titulo]) => {
      const itens = criterios.filter((criterio) => normalizar(criterio.finalidade) === normalizar(finalidade));
      if (!itens.length) return '';
      return `<section class="criteria-group"><h3>${titulo}</h3>${itens.map((criterio) => {
        const resumo = resumirCriterio(criterio);
        return `<article><h4>${escapar(rotuloCriterio(criterio.nome))}</h4>${resumo ? `<p>${escapar(resumo)}</p>` : ''}</article>`;
      }).join('')}</section>`;
    }).join('');
  }

  const arquivoLog = state.manifest.calculo?.arquivo;
  if (arquivoLog) {
    try {
      const resposta = await fetch(`${rankingDir}${encodeURIComponent(arquivoLog)}?v=${versaoDados}`, { cache: 'no-store' });
      if (resposta.ok) {
        elements.calculationLog.textContent = await resposta.text();
        elements.calculationLogSection.hidden = false;
      }
    } catch (_) {
      // A página continua exibindo os critérios caso o TXT não esteja disponível.
    }
  }

  elements.rankingMethod.hidden = !criterios.length && elements.calculationLogSection.hidden;
}

function resumirCriterio(criterio) {
  if (typeof criterio.resumo === 'string') return criterio.resumo;
  const configuracao = criterio.configuracao || {};
  const valores = configuracao.valores ?? configuracao;
  const nome = normalizar(criterio.nome);
  const obter = (...chaves) => {
    for (const chave of chaves) {
      const valor = valores?.[chave] ?? configuracao?.[chave];
      if (valor !== null && valor !== undefined && valor !== '') return valor;
    }
    return null;
  };
  const texto = (valor) => {
    if (typeof valor === 'boolean') return valor ? 'Sim' : 'Não';
    return Array.isArray(valor) ? valor.map(texto).join(', ') : String(valor ?? '');
  };
  const modo = obter('modo', 'valor', 'classificar_por', 'agrupar_por', 'listar_por');
  if (nome === 'classificar por') return traduzirOpcao(modo);
  if (nome === 'agrupar por') return traduzirOpcao(modo);
  if (nome === 'listar por') return traduzirOpcao(modo);
  if (nome === 'melhores posicoes') {
    const limite = obter('considerar_ate_posicao');
    const descartados = obter('incluir_descartados');
    return [limite ? `Até ${limite}º lugar` : '', descartados === null ? '' : `resultados descartados ${texto(descartados).toLowerCase()}`].filter(Boolean).join(' · ');
  }
  if (nome === 'melhor tempo na prova') {
    const fonteId = obter('fonte_id', 'ranking_fonte_id');
    const fonte = state.manifest.fontes.find((item) => String(item.id) === String(fonteId));
    return fonte?.nome || '';
  }
  if (nome === 'descartes') {
    const quantidade = obter('quantidade');
    const tipo = obter('tipo');
    return [quantidade !== null ? `${texto(quantidade)} ${Number(quantidade) === 1 ? 'resultado' : 'resultados'}` : '', traduzirOpcao(tipo)].filter(Boolean).join(' · ');
  }
  if (nome === 'pontuacao') {
    const posicoes = valores?.posicoes;
    const temCauda = valores?.cauda !== null && valores?.cauda !== undefined;
    if (Array.isArray(posicoes)) {
      const lista = posicoes.map((item) => typeof item === 'object'
        ? item.pontos ?? item.pontuacao ?? item.valor ?? ''
        : item).filter((item) => item !== '');
      return `${lista.join(', ')}${temCauda || valores?.decremento !== null && valores?.decremento !== undefined ? '…' : ''}`;
    }
    if (posicoes && typeof posicoes === 'object') {
      const lista = Object.entries(posicoes).sort((a, b) => Number(a[0]) - Number(b[0])).map(([, pontos]) => pontos);
      return `${lista.join(', ')}${temCauda || valores?.decremento !== null && valores?.decremento !== undefined ? '…' : ''}`;
    }
    const modeloCodigo = configuracao.modelo_codigo;
    const modelo = state.manifest.referencias?.modelos_pontuacao?.find((item) => item.codigo === modeloCodigo);
    return modelo?.nome || '';
  }
  if (nome === 'media de pontos') {
    return [traduzirOpcao(obter('formula')), obter('casas_decimais') !== null ? `${texto(obter('casas_decimais'))} casas decimais` : '', obter('arredondamento') !== null ? `arredondamento: ${traduzirOpcao(obter('arredondamento'))}` : ''].filter(Boolean).join(' · ');
  }
  if (nome === 'pontuacao extra') {
    const pontos = obter('pontos', 'valor', 'bonus');
    const participacoes = obter('quantidade_participacoes', 'qtd_participacoes', 'quantidade');
    const media = obter('incluir_medias', 'medias_contam');
    return [pontos !== null ? `${texto(pontos)} pontos` : '', participacoes !== null ? `a partir de ${texto(participacoes)} participações` : '', media !== null ? `médias contam ${texto(media).toLowerCase()}` : ''].filter(Boolean).join(' · ');
  }
  if (normalizar(criterio.finalidade) === 'filtro') {
    const partes = [];
    achatarConfiguracaoAmigavel(valores, '', partes, true);
    return partes.join(' · ') || 'Seleção definida';
  }

  const partes = [];
  achatarConfiguracaoAmigavel(valores, '', partes, false);
  return partes.join(' · ');
}

function achatarConfiguracaoAmigavel(valor, chave, saida, ignorarCodigosNumericos = false) {
  if (valor === null || valor === undefined || valor === '') return;
  if (valor && typeof valor === 'object' && !Array.isArray(valor) && valor.tipo_grupo_id !== undefined) {
    const grupo = state.manifest.referencias?.tipos_grupo?.find((item) => String(item.id) === String(valor.tipo_grupo_id));
    const nomeGrupo = grupo?.nome;
    const pontuacao = valor.pontuacao || {};
    const modo = normalizar(pontuacao.modo);
    let regra = '';
    if (modo === 'fixa' && pontuacao.pontos !== undefined) regra = `pontuação fixa de ${pontuacao.pontos} pontos`;
    else if (modo === 'modelo') {
      const modelo = state.manifest.referencias?.modelos_pontuacao?.find((item) => item.codigo === pontuacao.modelo_codigo);
      regra = modelo?.nome ? `modelo ${modelo.nome}` : 'modelo de pontuação definido';
    } else if (pontuacao.multiplicador !== undefined && Number(pontuacao.multiplicador) !== 1) {
      regra = `fator ${pontuacao.multiplicador}`;
    }
    const participa = valor.participa === false ? 'não participa' : 'participa';
    saida.push([nomeGrupo, participa, regra].filter(Boolean).join(': '));
    return;
  }
  const chaveNormalizada = normalizar(chave);
  if (['versao', 'modelo_codigo', 'criterio_id', 'ranking_fonte_id', 'categoria_id', 'clube_id', 'federacao_id', 'confederacao_id'].includes(chaveNormalizada)) return;
  if (chaveNormalizada.endsWith('_id')) {
    if (chaveNormalizada === 'tipo_grupo_id') {
      const nomeGrupo = state.manifest.referencias?.tipos_grupo?.find((item) => String(item.id) === String(valor))?.nome;
      if (nomeGrupo) saida.push(nomeGrupo);
    }
    return;
  }
  if (Array.isArray(valor)) {
    if (valor.every((item) => item === null || ['string', 'number', 'boolean'].includes(typeof item))) {
      if (ignorarCodigosNumericos && valor.every((item) => typeof item === 'number' || /^\d+$/.test(String(item)))) return;
      saida.push(`${rotuloConfiguracao(chave)}: ${valor.map((item) => typeof item === 'boolean' ? (item ? 'sim' : 'não') : traduzirOpcao(item)).join(', ')}`);
    } else {
      valor.forEach((item) => achatarConfiguracaoAmigavel(item, chave, saida, ignorarCodigosNumericos));
    }
    return;
  }
  if (typeof valor === 'object') {
    for (const [filho, item] of Object.entries(valor)) achatarConfiguracaoAmigavel(item, filho, saida, ignorarCodigosNumericos);
    return;
  }
  saida.push(`${rotuloConfiguracao(chave)}: ${typeof valor === 'boolean' ? (valor ? 'sim' : 'não') : traduzirOpcao(valor)}`);
}

function rotuloConfiguracao(valor) {
  const rotulos = {
    classificar_por: 'Classificação', agrupar_por: 'Agrupamento', listar_por: 'Listagem',
    considerar_ate_posicao: 'Considerar até', incluir_descartados: 'Considerar resultados descartados',
    quantidade: 'Quantidade', tipo: 'Tipo de descarte', formula: 'Cálculo', casas_decimais: 'Casas decimais',
    arredondamento: 'Arredondamento', pontos: 'Pontos', multiplicador: 'Fator', participa: 'Participa',
    considerar_milissegundos: 'Considerar milissegundos', considerar: 'Considerar milissegundos',
  };
  const chave = normalizar(valor).replace(/\s+/g, '_');
  return rotulos[chave] || String(valor || '').replace(/[_-]+/g, ' ').replace(/([a-zá-ú])([A-Z])/g, '$1 $2');
}

function rotuloCriterio(nome) {
  const rotulos = {
    'grupos e fatores': 'Grupos e fatores', 'melhores posicoes': 'Melhores posições',
    'melhor tempo na prova': 'Melhor tempo na prova', 'soma dos tempos': 'Soma dos tempos',
    'quantidade de provas': 'Quantidade de competições', 'media de pontos': 'Média de pontos',
    'pontuacao extra': 'Pontuação extra', 'classificar por': 'Classificar por',
    'agrupar por': 'Agrupar por', 'listar por': 'Listar por',
  };
  return rotulos[normalizar(nome)] || String(nome || 'Critério');
}

function traduzirOpcao(valor) {
  const rotulos = {
    pontos: 'Pontos', tempo: 'Tempo', horario: 'Horário de chegada', horario_de_chegada: 'Horário de chegada',
    categorias: 'Categorias', categoria: 'Categorias', atleta: 'Atleta', atletas: 'Atleta', entidade: 'Entidade',
    menores: 'Menores', maiores: 'Maiores', 'maior e menor': 'Maiores e menores',
    media_aritmetica: 'Média aritmética', regulamento: 'Conforme o regulamento', arredondar: 'Arredondamento padrão',
    para_cima: 'Arredondamento para cima', para_baixo: 'Arredondamento para baixo',
    pontuacao: 'Pontos', manter_todas: 'Manter em todas as categorias',
    manter_ultima: 'Manter a categoria da última competição', ultima_prova: 'Categoria da última competição',
    manter_categoria_anterior: 'Manter a categoria escolhida', herdar: 'Seguir a pontuação do ranking',
    fixa: 'Pontuação fixa', modelo: 'Modelo próprio', sim: 'Sim', nao: 'Não',
  };
  const chave = normalizar(valor).replace(/\s+/g, '_');
  return rotulos[chave] || String(valor ?? '').replace(/[_-]+/g, ' ');
}

function objetosCsv(texto) {
  const linhas = analisarCsv(texto.replace(/^\uFEFF/, ''));
  if (linhas.length < 2) return [];
  const cabecalhos = linhas[0].map((item) => item.trim());
  return linhas.slice(1)
    .filter((linha) => linha.some((valor) => valor !== ''))
    .map((linha) => Object.fromEntries(cabecalhos.map((chave, indice) => [chave, linha[indice] ?? ''])));
}

function analisarCsv(texto) {
  const linhas = [];
  let linha = [];
  let campo = '';
  let entreAspas = false;
  for (let indice = 0; indice < texto.length; indice++) {
    const caractere = texto[indice];
    if (entreAspas) {
      if (caractere === '"' && texto[indice + 1] === '"') {
        campo += '"';
        indice++;
      } else if (caractere === '"') {
        entreAspas = false;
      } else {
        campo += caractere;
      }
    } else if (caractere === '"') {
      entreAspas = true;
    } else if (caractere === ',') {
      linha.push(campo);
      campo = '';
    } else if (caractere === '\n' || caractere === '\r') {
      if (caractere === '\r' && texto[indice + 1] === '\n') indice++;
      linha.push(campo);
      linhas.push(linha);
      linha = [];
      campo = '';
    } else {
      campo += caractere;
    }
  }
  if (campo !== '' || linha.length > 0) {
    linha.push(campo);
    linhas.push(linha);
  }
  return linhas;
}

function prepararInscricoesFuturas() {
  for (const inscricao of state.futureRows) {
    const fonteId = fonteIdDaInscricao(inscricao);
    const fonte = state.manifest.fontes.find((item) => Number(item.id) === fonteId);
    // A lista pode incluir inscrições de uma etapa que já começou. Uma fonte
    // apurada deixa de ser futura e não deve gerar X nem atletas projetados.
    if (!fonte || fonte.apurada) continue;
    const chave = chaveParticipante(inscricao.categoria_id, inscricao.atleta_id);
    if (!state.futureByKey.has(chave)) {
      state.futureByKey.set(chave, { dados: inscricao, fontes: new Set() });
    }
    state.futureByKey.get(chave).fontes.add(fonteId);
  }
}

function prepararCabecalho() {
  const meta = state.manifest;
  elements.event.textContent = meta.ranking.evento || 'Ranking';
  elements.title.textContent = meta.ranking.nome;
  elements.status.textContent = meta.parcial
    ? `Ranking parcial · ${meta.fontes_apuradas}/${meta.fontes_esperadas} competições apuradas`
    : `${meta.fontes_apuradas} competições apuradas`;
  const data = new Date(meta.gerado_em);
  elements.updated.textContent = Number.isNaN(data.valueOf())
    ? meta.gerado_em
    : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(data);
}

function prepararControles() {
  const meta = state.manifest;
  const configuracao = meta.configuracao_apresentacao || {};
  const descarte = configuracao.descartes || {};
  const qtdDescartes = inteiro(descarte.quantidade) ?? 0;
  const fontesFuturas = meta.fontes.filter((fonte) => !fonte.apurada);
  const temFuturas = state.futureRows.length > 0 && fontesFuturas.length > 0;
  const extra = configuracao.pontuacao_extra || {};
  const qtdExtra = primeiroNumero(extra, [
    'quantidade_participacoes', 'qtd_participacoes', 'qtd_fontes_participacao', 'quantidade_fontes', 'quantidade',
  ]);
  const pontosExtra = primeiroNumero(extra, ['pontos', 'valor', 'bonus']);
  const temExtra = meta.tem_extra && pontosExtra !== null;

  if (!meta.parcial || (qtdDescartes === 0 && !temExtra && !temFuturas)) return;
  elements.controls.hidden = false;

  if (meta.parcial && meta.tem_descarte && qtdDescartes > 0) {
    elements.discardControl.hidden = false;
    elements.discardRange.max = String(qtdDescartes);
    elements.discardRange.value = '0';
    state.discardCount = 0;
    elements.discardTicks.innerHTML = Array.from({ length: qtdDescartes + 1 }, (_, valor) => `<span>${valor}</span>`).join('');
    elements.discardRange.addEventListener('input', () => {
      state.discardCount = Number(elements.discardRange.value);
      elements.discardValue.value = String(state.discardCount);
      renderizar();
    });
    elements.discardValue.value = '0';
  }

  if (temExtra) {
    elements.bonusControl.hidden = false;
    const inicial = qtdExtra ?? 0;
    elements.bonusRange.max = String(meta.fontes_esperadas);
    elements.bonusRange.value = String(Math.min(inicial, meta.fontes_esperadas));
    state.bonusMinimum = Number(elements.bonusRange.value);
    elements.bonusValue.value = `${state.bonusMinimum} participações`;
    elements.bonusTicks.innerHTML = Array.from({ length: meta.fontes_esperadas + 1 }, (_, valor) => `<span>${valor}</span>`).join('');
    elements.bonusRange.addEventListener('input', () => {
      state.bonusMinimum = Number(elements.bonusRange.value);
      elements.bonusValue.value = `${state.bonusMinimum} participações`;
      renderizar();
    });
  }

  if (temFuturas) {
    elements.futureControl.hidden = false;
    elements.showFuture.addEventListener('change', () => {
      state.showFuture = elements.showFuture.checked;
      renderizar();
    });
  }
}

function renderizar() {
  const meta = state.manifest;
  const fontesVisiveis = meta.fontes.filter((fonte) => fonte.apurada || state.showFuture);
  const categorias = meta.categorias.slice().sort((a, b) => a.ordem - b.ordem);
  const busca = normalizar(elements.search.value);
  let contagemVisivel = 0;
  const fragmento = document.createDocumentFragment();

  for (const categoria of categorias) {
    const itensBase = state.rows
      .filter((linha) => inteiro(linha.categoria_id) === Number(categoria.id))
      .map((linha) => prepararItem(linha, fontesVisiveis));
    const chavesBase = new Set(itensBase.map((item) => chaveParticipante(item.linha.categoria_id, item.linha.atleta_id)));
    const futuros = state.showFuture
      ? Array.from(state.futureByKey.entries())
          .filter(([chave]) => chave.startsWith(`${categoria.id}:`) && !chavesBase.has(chave))
          .map(([, registro]) => prepararItemFuturo(registro, fontesVisiveis))
      : [];
    let itens = [...itensBase, ...futuros];

    if (meta.parcial) {
      const classificados = itens.filter((item) => !item.futuro)
        .sort((a, b) => b.total - a.total || a.linha.atleta.localeCompare(b.linha.atleta, 'pt-BR'));
      atribuirPosicoes(classificados);
      itens = [...classificados, ...itens.filter((item) => item.futuro)
        .sort((a, b) => a.linha.atleta.localeCompare(b.linha.atleta, 'pt-BR'))];
    }

    const itensFiltrados = itens.filter((item) => {
      const texto = normalizar(`${categoria.nome} ${item.linha.atleta} ${item.linha.entidade_sigla} ${item.linha.entidade}`);
      return !busca || texto.includes(busca);
    });
    if (itensFiltrados.length === 0) continue;
    contagemVisivel += itensFiltrados.length;

    const secao = document.createElement('section');
    secao.className = 'category-card card';
    const cabecalho = document.createElement('div');
    cabecalho.className = 'category-heading';
    cabecalho.innerHTML = `<h2>${escapar(categoria.nome)}</h2><span>${itensFiltrados.length} ${itensFiltrados.length === 1 ? 'atleta' : 'atletas'}</span>`;
    secao.append(cabecalho, montarTabela(itensFiltrados, fontesVisiveis, meta));
    fragmento.append(secao);
  }

  elements.list.replaceChildren(fragmento);
  elements.empty.hidden = contagemVisivel > 0;
  elements.count.textContent = `${contagemVisivel} ${contagemVisivel === 1 ? 'atleta' : 'atletas'}`;
}

function prepararItem(linha, fontesVisiveis) {
  const meta = state.manifest;
  const fontesCorridas = meta.fontes.filter((fonte) => fonte.apurada);
  const configuracao = meta.configuracao_apresentacao || {};
  const configDescarte = configuracao.descartes || {};
  const configExtra = configuracao.pontuacao_extra || {};
  const protegidas = new Set((configDescarte.fontes_nao_descartaveis || []).map(Number));
  const participacoes = inteiro(linha.fontes_participadas) ?? 0;
  const mediaParticipacoes = configuracao.incluir_medias_na_participacao_extra
    ? fontesCorridas.filter((fonte) => linha[`fonte_${fonte.id}_media`] === 'true').length
    : 0;
  const pontuacoes = fontesCorridas.map((fonte) => ({
    fonte,
    pontos: numero(linha[`fonte_${fonte.id}_pontuacao`]) ?? 0,
  }));
  const parcial = arredondar(pontuacoes.reduce((soma, item) => soma + item.pontos, 0));
  const elegiveis = pontuacoes.filter((item) => !protegidas.has(Number(item.fonte.id)));
  const descartarMaiores = String(configDescarte.tipo || '').toLowerCase().includes('maiores');
  elegiveis.sort((a, b) => descartarMaiores ? b.pontos - a.pontos : a.pontos - b.pontos);
  const quantidade = Math.min(state.discardCount, elegiveis.length);
  let descartadas;
  if (String(configDescarte.tipo || '').toLowerCase().includes('maior e menor')) {
    const metade = Math.floor(quantidade / 2);
    descartadas = [...elegiveis.slice(0, metade), ...elegiveis.slice(-metade).reverse()];
  } else {
    descartadas = elegiveis.slice(0, quantidade);
  }
  const descarte = arredondar(descartadas.reduce((soma, item) => soma + item.pontos, 0));
  const extraAtivo = meta.tem_extra && Object.keys(configExtra).length > 0;
  const pontosExtra = extraAtivo && participacoes + mediaParticipacoes >= state.bonusMinimum
    ? primeiroNumero(configExtra, ['pontos', 'valor', 'bonus']) ?? 0
    : 0;
  const total = arredondar(parcial - (meta.tem_descarte ? descarte : 0) + pontosExtra);
  const parcialCsv = numero(linha.pontuacao_parcial);
  const descarteCsv = numero(linha.descarte);
  const extraCsv = numero(linha.extra);
  const chave = chaveParticipante(linha.categoria_id, linha.atleta_id);
  const futuras = state.futureByKey.get(chave)?.fontes ?? new Set();
  return {
    linha,
    futuro: false,
    posicao: meta.parcial ? null : inteiro(linha.posicao),
    empate: meta.parcial ? false : linha.empatados === 'true',
    participacoes,
    parcial: meta.parcial ? parcial : parcialCsv ?? parcial,
    descarte: meta.tem_descarte ? (meta.parcial ? descarte : descarteCsv ?? 0) : null,
    extra: meta.tem_extra ? (meta.parcial ? (extraAtivo ? pontosExtra : 0) : extraCsv ?? 0) : null,
    total: meta.parcial ? total : numero(linha.pontuacao_final) ?? 0,
    pontosPorFonte: new Map(fontesVisiveis.map((fonte) => [Number(fonte.id), {
      pontos: numero(linha[`fonte_${fonte.id}_pontuacao`]),
      media: linha[`fonte_${fonte.id}_media`] === 'true',
      // A inscrição futura só marca X enquanto a fonte ainda não foi apurada.
      // Quando a fonte passa a apurada, a contribuição do ranking deve prevalecer.
      inscritoFuturo: !fonte.apurada && futuras.has(Number(fonte.id)),
    }])),
  };
}

function prepararItemFuturo(registro, fontesVisiveis) {
  const fontesFuturas = new Set(Array.from(registro.fontes));
  const linha = registro.dados;
  return {
    linha: {
      ...linha,
      atleta_id: linha.atleta_id,
      atleta: linha.atleta || '',
      entidade_sigla: linha.entidade_sigla || '',
      entidade: linha.entidade || '',
    },
    futuro: true,
    posicao: null,
    empate: false,
    participacoes: 0,
    parcial: null,
    descarte: null,
    extra: null,
    total: null,
    pontosPorFonte: new Map(fontesVisiveis.map((fonte) => [Number(fonte.id), {
      pontos: null,
      media: false,
      inscritoFuturo: fontesFuturas.has(Number(fonte.id)),
    }])),
  };
}

function atribuirPosicoes(itens) {
  let anterior = null;
  let posicaoAnterior = null;
  for (let indice = 0; indice < itens.length; indice++) {
    const pontos = arredondar(itens[indice].total);
    const empatado = anterior !== null && pontos === anterior;
    itens[indice].posicao = empatado ? posicaoAnterior : indice + 1;
    itens[indice].empate = empatado || (indice + 1 < itens.length && arredondar(itens[indice + 1].total) === pontos);
    if (!empatado) posicaoAnterior = indice + 1;
    anterior = pontos;
  }
}

function montarTabela(itens, fontes, meta) {
  const colunas = [
    ['Pos.', 'position'], ['Atleta', 'athlete'], ['Entidade', 'entity'],
    ...fontes.map((fonte) => [fonte.nome, `source-${fonte.id}`]),
    ...(meta.tem_descarte || meta.tem_extra ? [['Parcial', 'partial']] : []),
    ...(meta.tem_descarte ? [['Descarte', 'discard']] : []),
    ...(meta.tem_extra ? [['Extra', 'extra']] : []), ['Total', 'total'],
  ];
  const wrapper = document.createElement('div');
  wrapper.className = 'table-scroll';
  const tabela = document.createElement('table');
  const thead = document.createElement('thead');
  const linhaCabecalho = document.createElement('tr');
  for (const [titulo, tipo] of colunas) {
    const th = document.createElement('th');
    th.textContent = titulo;
    if (tipo === 'athlete') th.className = 'athlete';
    linhaCabecalho.append(th);
  }
  thead.append(linhaCabecalho);
  const tbody = document.createElement('tbody');
  for (const item of itens) {
    const tr = document.createElement('tr');
    if (item.futuro) tr.className = 'future-row';
    for (const [, tipo] of colunas) {
      const td = document.createElement('td');
      if (tipo === 'position') {
        td.innerHTML = item.posicao === null
          ? '—'
          : `${item.posicao}${item.empate ? '<br><span class="position-tie">Empate</span>' : ''}`;
      } else if (tipo === 'athlete') {
        td.className = 'athlete';
        td.textContent = item.linha.atleta || '—';
        if (item.linha.pais_sigla) {
          const pais = document.createElement('span');
          pais.className = 'country';
          pais.textContent = item.linha.pais_sigla;
          td.append(pais);
        }
      } else if (tipo === 'entity') {
        td.className = 'entity';
        const sigla = item.linha.entidade_sigla || item.linha.entidade || '—';
        td.innerHTML = `<span class="entity-name" title="${escapar(item.linha.entidade || sigla)}">${escapar(sigla)}</span>`;
      } else if (tipo.startsWith('source-')) {
        const fonteId = Number(tipo.substring('source-'.length));
        const contribuicao = item.pontosPorFonte.get(fonteId);
        if (contribuicao?.inscritoFuturo) {
          td.innerHTML = '<span class="future-mark" title="Inscrito para esta competição">X</span>';
        } else if (contribuicao?.pontos !== null && contribuicao?.pontos !== undefined) {
          td.textContent = formatarNumero(contribuicao.pontos);
          if (contribuicao.media) {
            td.classList.add('average');
            td.title = 'Pontuação calculada por média';
          }
        } else {
          td.textContent = '—';
        }
      } else if (tipo === 'partial') {
        td.textContent = item.futuro ? '' : formatarNumero(item.parcial);
      } else if (tipo === 'discard') {
        td.textContent = item.futuro ? '' : formatarNumero(item.descarte);
      } else if (tipo === 'extra') {
        td.textContent = item.futuro ? '' : formatarNumero(item.extra);
      } else if (tipo === 'total') {
        td.className = 'total';
        td.textContent = item.futuro ? '' : formatarNumero(item.total);
      }
      tr.append(td);
    }
    tbody.append(tr);
  }
  tabela.append(thead, tbody);
  wrapper.append(tabela);
  return wrapper;
}

function chaveParticipante(categoriaId, atletaId) {
  return `${inteiro(categoriaId) ?? ''}:${inteiro(atletaId) ?? ''}`;
}

function fonteIdDaInscricao(inscricao) {
  const fontes = state.manifest?.fontes ?? [];
  const fonteInformada = inteiro(inscricao.fonte_id);
  if (fonteInformada !== null && fontes.some((fonte) => Number(fonte.id) === fonteInformada)) {
    return fonteInformada;
  }
  const provaId = inteiro(inscricao.prova_id);
  if (provaId !== null) {
    const fonte = fontes.find((item) => Number(item.prova_id) === provaId);
    if (fonte) return Number(fonte.id);
  }
  return null;
}

function primeiroNumero(objeto, chaves) {
  for (const chave of chaves) {
    const valor = numero(objeto?.[chave]);
    if (valor !== null) return valor;
  }
  return null;
}

function numero(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const resultado = Number(String(valor).replace(',', '.'));
  return Number.isFinite(resultado) ? resultado : null;
}

function inteiro(valor) {
  const resultado = Number.parseInt(valor, 10);
  return Number.isInteger(resultado) ? resultado : null;
}

function arredondar(valor) {
  return Number(Number(valor || 0).toFixed(2));
}

function formatarNumero(valor) {
  if (valor === null || valor === undefined || valor === '') return '—';
  return Number(valor).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

function normalizar(valor) {
  return String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function escapar(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, (caractere) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[caractere]);
}

elements.search.addEventListener('input', renderizar);
carregar();
