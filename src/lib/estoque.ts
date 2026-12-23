import { format, isValid, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import type {
  CategoriaEstoque,
  EntradaMercadoria,
  FechamentoEstoque,
  InsumoEstoque,
  ItemFechamentoEstoque,
  UnidadeMedida,
} from '@/types';

/* -------------------------------------------------------------------------- */
/*  Constantes                                                                */
/* -------------------------------------------------------------------------- */

/** Locais de armazenamento na ordem física sugerida das prateleiras. */
export const CATEGORIAS_ESTOQUE: { id: CategoriaEstoque; descricao: string }[] = [
  { id: 'Despensa Seca', descricao: 'Arroz, feijão, óleo, temperos e mantimentos' },
  { id: 'Freezers/Geladeiras', descricao: 'Carnes, frango, frios e congelados' },
  { id: 'Embalagens/Delivery', descricao: 'Marmitas, tampas, sacolas e descartáveis' },
  { id: 'Bebidas', descricao: 'Refrigerantes, águas e sucos' },
];

export const ORDEM_CATEGORIAS: CategoriaEstoque[] = CATEGORIAS_ESTOQUE.map((c) => c.id);

export const UNIDADES_MEDIDA: { id: UnidadeMedida; abreviacao: string }[] = [
  { id: 'kg', abreviacao: 'kg' },
  { id: 'pacote', abreviacao: 'pct' },
  { id: 'caixa', abreviacao: 'cx' },
  { id: 'unidade', abreviacao: 'un' },
];

/** A partir de quanto acima da média histórica o consumo vira alerta (30%). */
export const LIMITE_ALERTA_DESVIO = 0.3;

/** Fornecedor usado pelo app quando nenhum fornecedor é informado. */
export const SEM_FORNECEDOR_ID = 'extra_expenses_provider';

export const ORIGEM_ESTOQUE_SEMANAL = 'estoque_semanal';

export interface SugestaoInsumo {
  nome: string;
  categoria: CategoriaEstoque;
  unidadeMedida: UnidadeMedida;
  estoqueMinimo: number;
}

/**
 * Sugestões para o cadastro gradual (regra 80/20): itens de maior custo ou giro
 * de um restaurante que trabalha com PF, self-service e marmitas.
 * Os valores de estoque mínimo são apenas um ponto de partida — tudo é editável.
 */
export const SUGESTOES_INSUMOS: SugestaoInsumo[] = [
  // Proteínas
  { nome: 'Frango', categoria: 'Freezers/Geladeiras', unidadeMedida: 'kg', estoqueMinimo: 10 },
  { nome: 'Carne bovina', categoria: 'Freezers/Geladeiras', unidadeMedida: 'kg', estoqueMinimo: 8 },
  { nome: 'Linguiça', categoria: 'Freezers/Geladeiras', unidadeMedida: 'kg', estoqueMinimo: 4 },
  // Despensa seca
  { nome: 'Arroz', categoria: 'Despensa Seca', unidadeMedida: 'kg', estoqueMinimo: 10 },
  { nome: 'Feijão', categoria: 'Despensa Seca', unidadeMedida: 'kg', estoqueMinimo: 5 },
  { nome: 'Óleo de soja', categoria: 'Despensa Seca', unidadeMedida: 'unidade', estoqueMinimo: 4 },
  { nome: 'Macarrão', categoria: 'Despensa Seca', unidadeMedida: 'pacote', estoqueMinimo: 6 },
  // Embalagens e delivery
  { nome: 'Embalagem de marmita', categoria: 'Embalagens/Delivery', unidadeMedida: 'unidade', estoqueMinimo: 100 },
  { nome: 'Tampa de marmita', categoria: 'Embalagens/Delivery', unidadeMedida: 'unidade', estoqueMinimo: 100 },
  { nome: 'Sacola plástica', categoria: 'Embalagens/Delivery', unidadeMedida: 'pacote', estoqueMinimo: 5 },
  // Bebidas
  { nome: 'Coca-Cola Lata', categoria: 'Bebidas', unidadeMedida: 'unidade', estoqueMinimo: 24 },
  { nome: 'Guaraná Lata', categoria: 'Bebidas', unidadeMedida: 'unidade', estoqueMinimo: 24 },
  { nome: 'Coca-Cola 2L', categoria: 'Bebidas', unidadeMedida: 'unidade', estoqueMinimo: 6 },
];

/* -------------------------------------------------------------------------- */
/*  Formatação e números                                                      */
/* -------------------------------------------------------------------------- */

const formatadorNumero = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
const formatadorMoeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function formatarNumero(valor: number): string {
  const n = Number(valor);
  if (!Number.isFinite(n)) return '0';
  return formatadorNumero.format(n);
}

export function formatarMoeda(valor: number | null | undefined): string {
  const n = Number(valor);
  return formatadorMoeda.format(Number.isFinite(n) ? n : 0);
}

export function abreviacaoUnidade(unidade: UnidadeMedida): string {
  return UNIDADES_MEDIDA.find((u) => u.id === unidade)?.abreviacao ?? unidade;
}

export function rotuloUnidade(unidade: UnidadeMedida, quantidade = 0): string {
  if (unidade === 'kg') return 'kg';
  const singular = Math.abs(quantidade) === 1;
  switch (unidade) {
    case 'pacote':
      return singular ? 'pacote' : 'pacotes';
    case 'caixa':
      return singular ? 'caixa' : 'caixas';
    case 'unidade':
      return singular ? 'unidade' : 'unidades';
    default:
      return String(unidade);
  }
}

export function formatarQuantidade(
  valor: number | null | undefined,
  unidade?: UnidadeMedida | null,
): string {
  const n = Number(valor);
  const seguro = Number.isFinite(n) ? n : 0;
  if (!unidade) return formatarNumero(seguro);
  return `${formatarNumero(seguro)} ${rotuloUnidade(unidade, seguro)}`;
}

export function arredondar(valor: number, casas = 4): number {
  if (!Number.isFinite(valor)) return 0;
  const fator = 10 ** casas;
  return Math.round((valor + Number.EPSILON) * fator) / fator;
}

/** Remove tudo que não seja dígito, vírgula ou ponto (para campos numéricos). */
export function limparEntradaNumerica(valor: string): string {
  return valor.replace(/[^\d.,]/g, '');
}

/** Aceita "1,5", "1.5", "1.234,56" e "R$ 12,00". Retorna null se inválido. */
export function parseNumeroBR(entrada: string | null | undefined): number | null {
  if (typeof entrada !== 'string') return null;
  let limpo = entrada.trim().replace(/\s/g, '').replace(/^R\$/i, '');
  if (!limpo) return null;
  if (limpo.includes(',')) {
    limpo = limpo.replace(/\./g, '').replace(',', '.');
  }
  if (!/^-?\d+(\.\d+)?$/.test(limpo)) return null;
  const numero = Number(limpo);
  return Number.isFinite(numero) ? numero : null;
}

/* -------------------------------------------------------------------------- */
/*  Datas                                                                     */
/* -------------------------------------------------------------------------- */

export function paraDataISO(data: Date): string {
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}-${String(
    data.getDate(),
  ).padStart(2, '0')}`;
}

export function hojeISO(): string {
  return paraDataISO(new Date());
}

export function parseDataISO(dataISO: string | null | undefined): Date | null {
  if (!dataISO) return null;
  const partes = dataISO.split('-').map(Number);
  if (partes.length !== 3 || partes.some((n) => !Number.isFinite(n))) return null;
  const [ano, mes, dia] = partes;
  const data = new Date(ano, mes - 1, dia, 12, 0, 0);
  return isValid(data) ? data : null;
}

/** Converte string ISO, Date, Timestamp do Firestore ou { seconds } em milissegundos. */
export function paraMillis(valor: unknown): number | null {
  if (valor == null) return null;
  if (valor instanceof Date) {
    const ms = valor.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof valor === 'string') {
    const ms = new Date(valor).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof valor === 'number') {
    return Number.isFinite(valor) ? valor : null;
  }
  if (typeof valor === 'object') {
    const obj = valor as { toMillis?: () => number; toDate?: () => Date; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.toDate === 'function') {
      const ms = obj.toDate().getTime();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return null;
}

/** Retorna a data local (YYYY-MM-DD) de um valor de data/hora. */
export function dataISODoValor(valor: unknown): string | null {
  const ms = paraMillis(valor);
  if (ms == null) return null;
  return paraDataISO(new Date(ms));
}

/** Formata uma data (YYYY-MM-DD) ou data/hora (ISO) para exibição. */
export function formatarData(valor: string | null | undefined, padrao = 'dd/MM/yyyy'): string {
  if (!valor) return '—';
  const data = /^\d{4}-\d{2}-\d{2}$/.test(valor) ? parseISO(valor) : new Date(valor);
  if (!isValid(data)) return '—';
  return format(data, padrao, { locale: ptBR });
}

export function formatarDataHora(valor: string | null | undefined): string {
  if (!valor) return '—';
  const data = new Date(valor);
  if (!isValid(data)) return '—';
  return format(data, 'dd/MM/yyyy HH:mm', { locale: ptBR });
}

export function formatarDataCurta(valor: string | null | undefined): string {
  return formatarData(valor, 'dd/MM');
}

/* -------------------------------------------------------------------------- */
/*  Texto e ordenação                                                         */
/* -------------------------------------------------------------------------- */

export function normalizarTexto(texto: string | null | undefined): string {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function ordemCategoria(categoria: string | null | undefined): number {
  const indice = ORDEM_CATEGORIAS.indexOf(categoria as CategoriaEstoque);
  return indice === -1 ? ORDEM_CATEGORIAS.length : indice;
}

function numeroOrdemFisica(valor: unknown): number {
  if (valor == null || valor === '') return Number.MAX_SAFE_INTEGER;
  const n = Number(valor);
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

/** Ordena pela ordem física das prateleiras: local → ordem física → nome. */
export function compararInsumosPorLocal(a: InsumoEstoque, b: InsumoEstoque): number {
  const diffCategoria = ordemCategoria(a.categoria) - ordemCategoria(b.categoria);
  if (diffCategoria !== 0) return diffCategoria;
  const ordemA = numeroOrdemFisica(a.ordemFisica);
  const ordemB = numeroOrdemFisica(b.ordemFisica);
  if (ordemA !== ordemB) return ordemA - ordemB;
  return (a.nome || '').localeCompare(b.nome || '', 'pt-BR', { sensitivity: 'base' });
}

export function ordenarInsumosPorLocal(insumos: InsumoEstoque[]): InsumoEstoque[] {
  return [...insumos].sort(compararInsumosPorLocal);
}

export function agruparInsumosPorLocal(
  insumos: InsumoEstoque[],
): { categoria: CategoriaEstoque; insumos: InsumoEstoque[] }[] {
  return ORDEM_CATEGORIAS.map((categoria) => ({
    categoria,
    insumos: insumos.filter((i) => i.categoria === categoria).sort(compararInsumosPorLocal),
  })).filter((grupo) => grupo.insumos.length > 0);
}

/* -------------------------------------------------------------------------- */
/*  Vínculo com entradas/compras já existentes no app                         */
/* -------------------------------------------------------------------------- */

/**
 * Uma entrada pertence ao insumo quando:
 *  - foi lançada pelo Controle de Estoque (insumoId);
 *  - ou é uma compra antiga do módulo de Mercadorias com o mesmo nome, feita
 *    depois que o insumo foi cadastrado (reaproveita o histórico existente).
 */
export function entradaPertenceAoInsumo(
  entrada: EntradaMercadoria,
  insumo: Pick<InsumoEstoque, 'id' | 'nome' | 'criadoEm'>,
): boolean {
  if (entrada.insumoId) return entrada.insumoId === insumo.id;
  if (entrada.origem === ORIGEM_ESTOQUE_SEMANAL) return false;
  if (normalizarTexto(entrada.produtoNome) !== normalizarTexto(insumo.nome)) return false;
  const entradaMs = paraMillis(entrada.data);
  const criadoMs = paraMillis(insumo.criadoEm);
  if (entradaMs != null && criadoMs != null && entradaMs < criadoMs) return false;
  return true;
}

/**
 * Soma as compras do insumo em um intervalo aberto/fechado:
 * (depoisDeMillis, ateMillis]. Se depoisDeMillis for null, considera desde o início.
 */
export function somarEntradas(
  entradas: EntradaMercadoria[],
  insumo: Pick<InsumoEstoque, 'id' | 'nome' | 'criadoEm'>,
  depoisDeMillis: number | null,
  ateMillis: number | null = null,
): number {
  let total = 0;
  for (const entrada of entradas) {
    if (!entradaPertenceAoInsumo(entrada, insumo)) continue;
    const ms = paraMillis(entrada.data);
    if (ms == null) continue;
    if (depoisDeMillis != null && ms <= depoisDeMillis) continue;
    if (ateMillis != null && ms > ateMillis) continue;
    const quantidade = Number(entrada.quantidade);
    if (Number.isFinite(quantidade) && quantidade > 0) total += quantidade;
  }
  return arredondar(total, 4);
}

/* -------------------------------------------------------------------------- */
/*  Regras do controle semanal                                                */
/* -------------------------------------------------------------------------- */

export function millisFechamento(fechamento: FechamentoEstoque): number {
  const ms = paraMillis(fechamento.criadoEm);
  if (ms != null) return ms;
  return paraMillis(fechamento.dataContagem) ?? 0;
}

/** Mais recentes primeiro. */
export function ordenarFechamentos(fechamentos: FechamentoEstoque[]): FechamentoEstoque[] {
  return [...fechamentos].sort((a, b) => millisFechamento(b) - millisFechamento(a));
}

export interface ReferenciaContagem {
  fechamentoId: string;
  criadoEm: string;
  dataContagem: string;
  contagemAtual: number;
  contagemEmMillis: number;
}

/**
 * Última contagem válida do insumo (considera apenas fechamentos em que ele
 * foi efetivamente contado). Espera `fechamentosDesc` ordenado do mais recente
 * para o mais antigo.
 */
export function encontrarUltimaContagem(
  insumoId: string,
  fechamentosDesc: FechamentoEstoque[],
): ReferenciaContagem | null {
  for (const fechamento of fechamentosDesc) {
    const item = fechamento.itens?.find(
      (i) => i.insumoId === insumoId && typeof i.contagemAtual === 'number' && Number.isFinite(i.contagemAtual),
    );
    if (item) {
      return {
        fechamentoId: fechamento.id,
        criadoEm: fechamento.criadoEm,
        dataContagem: fechamento.dataContagem,
        contagemAtual: item.contagemAtual,
        contagemEmMillis: millisFechamento(fechamento),
      };
    }
  }
  return null;
}

export interface ContextoContagemItem {
  referencia: ReferenciaContagem | null;
  temContagemAnterior: boolean;
  saldoAnterior: number;
  /** Compras lançadas após a última contagem do item (até `agoraMs`). */
  entradasSemana: number;
}

export function obterContextoContagem(
  insumo: InsumoEstoque,
  fechamentosDesc: FechamentoEstoque[],
  entradas: EntradaMercadoria[],
  agoraMs: number = Date.now(),
): ContextoContagemItem {
  const referencia = encontrarUltimaContagem(insumo.id, fechamentosDesc);
  if (!referencia) {
    return { referencia: null, temContagemAnterior: false, saldoAnterior: 0, entradasSemana: 0 };
  }
  const entradasSemana = somarEntradas(entradas, insumo, referencia.contagemEmMillis, agoraMs);
  return {
    referencia,
    temContagemAnterior: true,
    saldoAnterior: referencia.contagemAtual,
    entradasSemana,
  };
}

/** Consumo Real = (Saldo da Contagem Anterior + Compras da Semana) - Contagem Atual. */
export function calcularConsumo(
  saldoAnterior: number,
  entradasSemana: number,
  contagemAtual: number,
  perdas = 0,
): { consumoReal: number; consumoAjustado: number } {
  const consumoReal = arredondar(saldoAnterior + entradasSemana - contagemAtual, 4);
  const consumoAjustado = arredondar(consumoReal - (Number.isFinite(perdas) ? perdas : 0), 4);
  return { consumoReal, consumoAjustado };
}

export function custoValido(valor: unknown): number | null {
  if (valor == null || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function minimoValido(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export interface VisaoInsumo {
  insumo: InsumoEstoque;
  /** Última contagem registrada (null = nunca contado). */
  referencia: ReferenciaContagem | null;
  semContagem: boolean;
  saldoBase: number;
  /** Compras lançadas depois da última contagem (ou desde o cadastro, se nunca contado). */
  entradasPosContagem: number;
  /** Saldo atual estimado = saldo da última contagem + entradas posteriores. */
  saldoAtual: number;
  abaixoMinimo: boolean;
  custoUnitario: number | null;
  valorEstoque: number | null;
}

/**
 * Saldo atual = última contagem + entradas lançadas depois dela. Para itens
 * nunca contados, parte de zero e soma as entradas já lançadas. Assim que uma
 * nova contagem é fechada, o saldo passa a ser exatamente o contado.
 */
export function construirVisaoInsumo(
  insumo: InsumoEstoque,
  fechamentosDesc: FechamentoEstoque[],
  entradas: EntradaMercadoria[],
  agoraMs: number = Date.now(),
): VisaoInsumo {
  const referencia = encontrarUltimaContagem(insumo.id, fechamentosDesc);
  const saldoBase = referencia ? referencia.contagemAtual : 0;
  const entradasPosContagem = somarEntradas(
    entradas,
    insumo,
    referencia ? referencia.contagemEmMillis : null,
    agoraMs,
  );
  const saldoAtual = arredondar(saldoBase + entradasPosContagem, 4);
  const estoqueMinimo = minimoValido(insumo.estoqueMinimo);
  const custoUnitario = custoValido(insumo.custoUnitario);
  return {
    insumo,
    referencia,
    semContagem: !referencia,
    saldoBase,
    entradasPosContagem,
    saldoAtual,
    abaixoMinimo: saldoAtual < estoqueMinimo,
    custoUnitario,
    valorEstoque: custoUnitario != null ? arredondar(saldoAtual * custoUnitario, 2) : null,
  };
}

export interface ResumoEstoque {
  totalItens: number;
  itensEmAlerta: number;
  itensSemContagem: number;
  itensComCusto: number;
  possuiCusto: boolean;
  valorTotalEstoque: number;
}

export function calcularResumo(visoes: VisaoInsumo[]): ResumoEstoque {
  let itensEmAlerta = 0;
  let itensSemContagem = 0;
  let itensComCusto = 0;
  let valorTotalEstoque = 0;

  for (const visao of visoes) {
    if (visao.abaixoMinimo) itensEmAlerta += 1;
    if (visao.semContagem) itensSemContagem += 1;
    if (visao.custoUnitario != null) {
      itensComCusto += 1;
      valorTotalEstoque += visao.valorEstoque ?? 0;
    }
  }

  return {
    totalItens: visoes.length,
    itensEmAlerta,
    itensSemContagem,
    itensComCusto,
    possuiCusto: itensComCusto > 0,
    valorTotalEstoque: arredondar(valorTotalEstoque, 2),
  };
}

export interface SugestaoCompra {
  insumo: InsumoEstoque;
  visao: VisaoInsumo;
  quantidadeSugerida: number;
  custoEstimado: number | null;
}

/** Itens ativos cujo saldo atual está abaixo do estoque mínimo. */
export function gerarListaCompras(visoes: VisaoInsumo[]): SugestaoCompra[] {
  return visoes
    .filter((visao) => visao.abaixoMinimo)
    .map((visao) => {
      const minimo = minimoValido(visao.insumo.estoqueMinimo);
      const quantidadeSugerida = arredondar(Math.max(0, minimo - visao.saldoAtual), 4);
      return {
        insumo: visao.insumo,
        visao,
        quantidadeSugerida,
        custoEstimado:
          visao.custoUnitario != null
            ? arredondar(quantidadeSugerida * visao.custoUnitario, 2)
            : null,
      };
    })
    .filter((sugestao) => sugestao.quantidadeSugerida > 0)
    .sort((a, b) => compararInsumosPorLocal(a.insumo, b.insumo));
}

export function totalEstimadoLista(lista: SugestaoCompra[]): number {
  return arredondar(
    lista.reduce((total, sugestao) => total + (sugestao.custoEstimado ?? 0), 0),
    2,
  );
}

/** Monta o texto da lista de compras para copiar e enviar no WhatsApp. */
export function montarTextoListaCompras(lista: SugestaoCompra[], dataReferencia?: string): string {
  if (lista.length === 0) return '';
  const linhas: string[] = ['*Lista de Compras - Estoque Semanal*'];
  if (dataReferencia) linhas.push(`_${dataReferencia}_`);
  linhas.push('');

  for (const categoria of ORDEM_CATEGORIAS) {
    const itens = lista.filter((s) => s.insumo.categoria === categoria);
    if (itens.length === 0) continue;
    linhas.push(`*${categoria}*`);
    for (const sugestao of itens) {
      linhas.push(
        `• ${sugestao.insumo.nome}: ${formatarQuantidade(
          sugestao.quantidadeSugerida,
          sugestao.insumo.unidadeMedida,
        )}`,
      );
    }
    linhas.push('');
  }

  const total = totalEstimadoLista(lista);
  if (total > 0) linhas.push(`*Estimativa de compra: ${formatarMoeda(total)}*`);
  return linhas.join('\n').trim();
}

export interface DesvioConsumo {
  insumoId: string;
  nome: string;
  unidadeMedida: UnidadeMedida;
  dataContagem: string;
  fechamentoId: string;
  consumoReal: number;
  perdas: number;
  consumoAjustado: number | null;
  mediaAnterior: number;
  semanasBase: number;
  /** Percentual acima da média (ex.: 60 = +60%). Null quando a média anterior é zero. */
  percentualAcima: number | null;
}

/**
 * Compara o consumo de cada item do fechamento com a média das semanas
 * anteriores (apenas semanas em que o item teve consumo calculado).
 */
export function calcularDesviosDoFechamento(
  fechamento: FechamentoEstoque,
  outrosFechamentos: FechamentoEstoque[],
  limite: number = LIMITE_ALERTA_DESVIO,
): DesvioConsumo[] {
  const referenciaMs = millisFechamento(fechamento);
  const anteriores = outrosFechamentos.filter(
    (f) => f.id !== fechamento.id && millisFechamento(f) < referenciaMs,
  );
  const desvios: DesvioConsumo[] = [];

  for (const item of fechamento.itens ?? []) {
    if (item.contagemInicial || item.consumoReal == null) continue;

    const consumosAnteriores = anteriores
      .map((f) =>
        f.itens?.find(
          (i) =>
            i.insumoId === item.insumoId &&
            !i.contagemInicial &&
            i.consumoReal != null &&
            Number.isFinite(Number(i.consumoReal)),
        ),
      )
      .filter((i): i is ItemFechamentoEstoque => Boolean(i))
      .map((i) => Number(i.consumoReal))
      .filter((n) => n >= 0);

    if (consumosAnteriores.length === 0) continue;

    const media =
      consumosAnteriores.reduce((total, valor) => total + valor, 0) / consumosAnteriores.length;
    const atual = item.consumoReal;

    const base: Omit<DesvioConsumo, 'percentualAcima'> = {
      insumoId: item.insumoId,
      nome: item.nome,
      unidadeMedida: item.unidadeMedida,
      dataContagem: fechamento.dataContagem,
      fechamentoId: fechamento.id,
      consumoReal: atual,
      perdas: Number(item.perdas) || 0,
      consumoAjustado: item.consumoAjustado ?? null,
      mediaAnterior: arredondar(media, 4),
      semanasBase: consumosAnteriores.length,
    };

    if (media > 0) {
      if (atual > media * (1 + limite) + 1e-9) {
        desvios.push({
          ...base,
          percentualAcima: Math.round((atual / media - 1) * 100),
        });
      }
    } else if (consumosAnteriores.length >= 2 && atual > 0) {
      // Média histórica zerada e o item passou a ser consumido.
      desvios.push({ ...base, percentualAcima: null });
    }
  }

  return desvios.sort((a, b) => (b.percentualAcima ?? -1) - (a.percentualAcima ?? -1));
}

/** Alertas de desperdício/desvio do fechamento mais recente (a "semana atual"). */
export function obterAlertasDaSemanaAtual(
  fechamentos: FechamentoEstoque[],
  limite: number = LIMITE_ALERTA_DESVIO,
): { fechamento: FechamentoEstoque | null; desvios: DesvioConsumo[] } {
  if (fechamentos.length === 0) return { fechamento: null, desvios: [] };
  const ascendente = [...fechamentos].sort((a, b) => millisFechamento(a) - millisFechamento(b));
  const atual = ascendente[ascendente.length - 1];
  return {
    fechamento: atual,
    desvios: calcularDesviosDoFechamento(atual, ascendente, limite),
  };
}

/* -------------------------------------------------------------------------- */
/*  Área de transferência (com fallback para navegadores/contextos antigos)   */
/* -------------------------------------------------------------------------- */

export async function copiarParaAreaDeTransferencia(texto: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // Continua para o fallback abaixo.
  }
  try {
    const area = document.createElement('textarea');
    area.value = texto;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const sucesso = document.execCommand('copy');
    document.body.removeChild(area);
    return sucesso;
  } catch {
    return false;
  }
}

/** Compara nomes normalizados (para impedir itens duplicados). */
export function nomesEquivalentes(a: string, b: string): boolean {
  return normalizarTexto(a) === normalizarTexto(b);
}
