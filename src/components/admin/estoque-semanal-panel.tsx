'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, deleteDoc, doc, orderBy, query } from 'firebase/firestore';
import { useCollection, useFirestore } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import type { EntradaMercadoria, FechamentoEstoque, Fornecedor, InsumoEstoque } from '@/types';
import {
  LIMITE_ALERTA_DESVIO,
  ORDEM_CATEGORIAS,
  ORIGEM_ESTOQUE_SEMANAL,
  SEM_FORNECEDOR_ID,
  abreviacaoUnidade,
  calcularResumo,
  construirVisaoInsumo,
  copiarParaAreaDeTransferencia,
  entradaPertenceAoInsumo,
  formatarData,
  formatarDataCurta,
  formatarDataHora,
  formatarMoeda,
  formatarQuantidade,
  gerarListaCompras,
  hojeISO,
  montarTextoListaCompras,
  obterAlertasDaSemanaAtual,
  ordenarFechamentos,
  ordenarInsumosPorLocal,
  totalEstimadoLista,
  type VisaoInsumo,
} from '@/lib/estoque';
import { cn } from '@/lib/utils';

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { WhatsAppIcon } from '@/components/ui/icons/whatsapp-icon';
import EstoqueItemDialog from '@/components/admin/estoque-item-dialog';
import EstoqueEntradaDialog from '@/components/admin/estoque-entrada-dialog';
import EstoqueContagemDialog from '@/components/admin/estoque-contagem-dialog';
import {
  AlertCircle,
  AlertTriangle,
  Boxes,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  History,
  Info,
  Loader2,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  ShoppingCart,
  Trash2,
  Undo2,
  Wallet,
} from 'lucide-react';

function StatusEstoqueBadge({ visao }: { visao: VisaoInsumo }) {
  if (visao.abaixoMinimo) {
    return (
      <Badge
        variant="outline"
        className="whitespace-nowrap border-amber-500/50 bg-amber-500/10 text-amber-300"
      >
        <AlertTriangle className="mr-1 h-3 w-3" />
        Abaixo do mínimo
      </Badge>
    );
  }
  if (visao.semContagem) {
    return (
      <Badge variant="outline" className="whitespace-nowrap border-slate-500/40 bg-slate-500/10 text-slate-300">
        Sem contagem
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="whitespace-nowrap border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
    >
      <CheckCircle2 className="mr-1 h-3 w-3" />
      OK
    </Badge>
  );
}

export default function EstoqueSemanalPanel() {
  const firestore = useFirestore();
  const { toast } = useToast();

  const insumosQuery = useMemo(
    () => query(collection(firestore, 'estoque_insumos'), orderBy('nome', 'asc')),
    [firestore],
  );
  const fechamentosQuery = useMemo(
    () => query(collection(firestore, 'estoque_fechamentos'), orderBy('criadoEm', 'desc')),
    [firestore],
  );
  const entradasQuery = useMemo(
    () => query(collection(firestore, 'entradas_mercadorias'), orderBy('data', 'desc')),
    [firestore],
  );
  const fornecedoresQuery = useMemo(
    () => query(collection(firestore, 'fornecedores'), orderBy('nome', 'asc')),
    [firestore],
  );

  const {
    data: insumosData,
    isLoading: insumosLoading,
    error: insumosError,
  } = useCollection<InsumoEstoque>(insumosQuery);
  const {
    data: fechamentosData,
    isLoading: fechamentosLoading,
    error: fechamentosError,
  } = useCollection<FechamentoEstoque>(fechamentosQuery);
  const {
    data: entradasData,
    isLoading: entradasLoading,
    error: entradasError,
  } = useCollection<EntradaMercadoria>(entradasQuery);
  const { data: fornecedoresData, isLoading: fornecedoresLoading } =
    useCollection<Fornecedor>(fornecedoresQuery);

  const carregando =
    insumosLoading || fechamentosLoading || entradasLoading || fornecedoresLoading;
  const erroCarga =
    (insumosError && !insumosData) ||
    (fechamentosError && !fechamentosData) ||
    (entradasError && !entradasData);

  const insumos = useMemo(
    () => ordenarInsumosPorLocal((insumosData ?? []).filter((item) => item.ativo !== false)),
    [insumosData],
  );

  const insumosPorId = useMemo(
    () => new Map(insumos.map((insumo) => [insumo.id, insumo])),
    [insumos],
  );

  const fechamentos = useMemo(
    () => ordenarFechamentos(fechamentosData ?? []),
    [fechamentosData],
  );

  const entradas = useMemo(() => entradasData ?? [], [entradasData]);

  const fornecedores = useMemo(() => fornecedoresData ?? [], [fornecedoresData]);

  const fornecedoresNomePorId = useMemo(
    () => new Map(fornecedores.map((fornecedor) => [fornecedor.id, fornecedor.nome])),
    [fornecedores],
  );

  const visoes = useMemo(
    () => insumos.map((insumo) => construirVisaoInsumo(insumo, fechamentos, entradas)),
    [insumos, fechamentos, entradas],
  );

  const resumo = useMemo(() => calcularResumo(visoes), [visoes]);

  const listaCompras = useMemo(() => gerarListaCompras(visoes), [visoes]);

  const listaPorCategoria = useMemo(
    () =>
      ORDEM_CATEGORIAS.map((categoria) => ({
        categoria,
        itens: listaCompras.filter((sugestao) => sugestao.insumo.categoria === categoria),
      })).filter((grupo) => grupo.itens.length > 0),
    [listaCompras],
  );

  const totalEstimado = useMemo(() => totalEstimadoLista(listaCompras), [listaCompras]);

  const custoIncompleto = useMemo(
    () => listaCompras.some((sugestao) => sugestao.custoEstimado == null),
    [listaCompras],
  );

  const { fechamento: fechamentoAtual, desvios } = useMemo(
    () => obterAlertasDaSemanaAtual(fechamentos),
    [fechamentos],
  );

  const textoLista = useMemo(
    () => montarTextoListaCompras(listaCompras, `Lista gerada em ${formatarData(hojeISO())}`),
    [listaCompras],
  );

  const ultimasEntradas = useMemo(() => {
    const relevantes = entradas.filter((entrada) => {
      if (entrada.origem === ORIGEM_ESTOQUE_SEMANAL) return true;
      if (entrada.insumoId && insumosPorId.has(entrada.insumoId)) return true;
      return insumos.some((insumo) => entradaPertenceAoInsumo(entrada, insumo));
    });
    return relevantes.slice(0, 6);
  }, [entradas, insumos, insumosPorId]);

  const idsComHistorico = useMemo(
    () => new Set(fechamentos.flatMap((fechamento) => (fechamento.itens ?? []).map((item) => item.insumoId))),
    [fechamentos],
  );

  /* ----------------------------- Estados de UI ----------------------------- */

  const [itemDialogOpen, setItemDialogOpen] = useState(false);
  const [itemEmEdicao, setItemEmEdicao] = useState<InsumoEstoque | null>(null);

  const [entradaDialogOpen, setEntradaDialogOpen] = useState(false);
  const [insumoEntradaInicial, setInsumoEntradaInicial] = useState<string | null>(null);

  const [contagemDialogOpen, setContagemDialogOpen] = useState(false);

  const [insumoParaExcluir, setInsumoParaExcluir] = useState<InsumoEstoque | null>(null);
  const [excluindo, setExcluindo] = useState(false);

  const [fechamentoParaDesfazer, setFechamentoParaDesfazer] = useState<FechamentoEstoque | null>(
    null,
  );
  const [desfazendo, setDesfazendo] = useState(false);

  const [fechamentosAbertos, setFechamentosAbertos] = useState<string[]>([]);
  const vistosRef = useRef<Set<string>>(new Set());
  const ultimoFechamentoId = fechamentos[0]?.id ?? null;

  useEffect(() => {
    if (!ultimoFechamentoId) return;
    if (vistosRef.current.has(ultimoFechamentoId)) return;
    vistosRef.current.add(ultimoFechamentoId);
    setFechamentosAbertos((anterior) =>
      anterior.includes(ultimoFechamentoId) ? anterior : [...anterior, ultimoFechamentoId],
    );
  }, [ultimoFechamentoId]);

  const [copiado, setCopiado] = useState(false);
  const copiouTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copiouTimerRef.current) clearTimeout(copiouTimerRef.current);
    },
    [],
  );

  /* -------------------------------- Ações ---------------------------------- */

  const abrirNovoItem = () => {
    setItemEmEdicao(null);
    setItemDialogOpen(true);
  };

  const abrirEdicaoItem = (insumo: InsumoEstoque) => {
    setItemEmEdicao(insumo);
    setItemDialogOpen(true);
  };

  const abrirEntrada = (insumoId?: string) => {
    setInsumoEntradaInicial(insumoId ?? null);
    setEntradaDialogOpen(true);
  };

  const handleCopiarLista = async () => {
    if (!textoLista) return;
    const sucesso = await copiarParaAreaDeTransferencia(textoLista);
    if (!sucesso) {
      toast({
        variant: 'destructive',
        title: 'Não foi possível copiar',
        description: 'O navegador bloqueou o acesso à área de transferência. Tente novamente.',
      });
      return;
    }
    setCopiado(true);
    if (copiouTimerRef.current) clearTimeout(copiouTimerRef.current);
    copiouTimerRef.current = setTimeout(() => setCopiado(false), 2500);
    toast({
      title: 'Lista copiada!',
      description: 'Agora é só colar no WhatsApp do fornecedor.',
    });
  };

  const handleEnviarWhatsApp = () => {
    if (!textoLista) return;
    const url = `https://wa.me/?text=${encodeURIComponent(textoLista)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleConfirmarExclusao = async () => {
    if (!insumoParaExcluir || excluindo) return;
    const alvo = insumoParaExcluir;
    setExcluindo(true);
    try {
      await deleteDoc(doc(firestore, 'estoque_insumos', alvo.id));
      toast({
        title: 'Item removido',
        description: `"${alvo.nome}" saiu do controle de estoque. O histórico de fechamentos foi mantido.`,
      });
      setInsumoParaExcluir(null);
    } catch (error) {
      console.error('Erro ao excluir item do estoque:', error);
      toast({
        variant: 'destructive',
        title: 'Erro ao excluir item',
        description: 'Não foi possível excluir o item. Verifique a conexão e tente novamente.',
      });
    } finally {
      setExcluindo(false);
    }
  };

  const handleConfirmarDesfazer = async () => {
    if (!fechamentoParaDesfazer || desfazendo) return;
    const alvo = fechamentoParaDesfazer;
    setDesfazendo(true);
    try {
      await deleteDoc(doc(firestore, 'estoque_fechamentos', alvo.id));
      const proximoId = fechamentos.find((fechamento) => fechamento.id !== alvo.id)?.id;
      setFechamentosAbertos((anterior) => {
        const restantes = anterior.filter((id) => id !== alvo.id);
        if (proximoId && !restantes.includes(proximoId)) return [...restantes, proximoId];
        return restantes;
      });
      if (proximoId) vistosRef.current.add(proximoId);
      toast({
        title: 'Contagem desfeita',
        description: `O fechamento de ${formatarData(alvo.dataContagem)} foi excluído. Os lançamentos de compras foram mantidos.`,
      });
      setFechamentoParaDesfazer(null);
    } catch (error) {
      console.error('Erro ao desfazer fechamento de estoque:', error);
      toast({
        variant: 'destructive',
        title: 'Erro ao desfazer contagem',
        description: 'Não foi possível excluir o fechamento. Verifique a conexão e tente novamente.',
      });
    } finally {
      setDesfazendo(false);
    }
  };

  /* ------------------------------- Render ---------------------------------- */

  if (carregando) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          Carregando controle de estoque...
        </CardContent>
      </Card>
    );
  }

  if (erroCarga) {
    return (
      <Card className="border-destructive/40">
        <CardContent className="flex items-start gap-3 p-6 text-sm">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
          <div>
            <p className="font-semibold">Não foi possível carregar o controle de estoque.</p>
            <p className="mt-1 text-muted-foreground">
              Verifique a conexão com a internet e recarregue a página.
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Cabeçalho e ações rápidas */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <ClipboardCheck className="h-5 w-5 text-primary" />
            Controle de Estoque Semanal
          </h2>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Conte o estoque físico uma vez por semana. O consumo é calculado por{' '}
            <strong className="text-foreground/90">(saldo anterior + compras) − contagem atual</strong>,
            com alertas de desperdício e lista de compras automática.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button
            type="button"
            onClick={() => setContagemDialogOpen(true)}
            disabled={insumos.length === 0}
            className="gap-2"
          >
            <ClipboardCheck className="h-4 w-4" />
            Fazer Contagem da Semana
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => abrirEntrada()}
              disabled={insumos.length === 0}
              className="gap-1.5 px-2.5 sm:gap-2 sm:px-4"
            >
              <PackagePlus className="h-4 w-4 shrink-0" />
              Lançar Entrada
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={abrirNovoItem}
              className="gap-1.5 px-2.5 sm:gap-2 sm:px-4"
            >
              <Plus className="h-4 w-4 shrink-0" />
              Novo Item
            </Button>
          </div>
        </div>
      </div>

      {/* Cards de resumo */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Boxes className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Total de itens monitorados
              </p>
              <p className="text-2xl font-bold leading-tight tabular-nums">{resumo.totalItens}</p>
              <p className="text-[11px] leading-snug text-muted-foreground">
                {resumo.totalItens === 0
                  ? 'Cadastre seus primeiros itens'
                  : resumo.itensSemContagem > 0
                    ? `${resumo.totalItens - resumo.itensSemContagem} contados · ${resumo.itensSemContagem} sem contagem`
                    : 'Todos com contagem registrada'}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card
          className={cn(
            resumo.itensEmAlerta > 0 && 'border-amber-500/40 bg-amber-500/[0.04]',
          )}
        >
          <CardContent className="flex items-center gap-3 p-4">
            <div
              className={cn(
                'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg',
                resumo.itensEmAlerta > 0
                  ? 'bg-amber-500/15 text-amber-400'
                  : 'bg-emerald-500/10 text-emerald-400',
              )}
            >
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Itens em alerta
              </p>
              <p
                className={cn(
                  'text-2xl font-bold leading-tight tabular-nums',
                  resumo.itensEmAlerta > 0 ? 'text-amber-300' : 'text-foreground',
                )}
              >
                {resumo.itensEmAlerta}
              </p>
              <p className="text-[11px] leading-snug text-muted-foreground">
                {resumo.itensEmAlerta > 0
                  ? 'Abaixo do estoque mínimo'
                  : 'Nenhum item abaixo do mínimo'}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400">
              <Wallet className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Valor total em estoque
              </p>
              <p className="text-2xl font-bold leading-tight tabular-nums">
                {resumo.possuiCusto ? formatarMoeda(resumo.valorTotalEstoque) : '—'}
              </p>
              <p className="text-[11px] leading-snug text-muted-foreground">
                {resumo.possuiCusto
                  ? resumo.itensComCusto === resumo.totalItens
                    ? 'Todos os itens possuem custo cadastrado'
                    : `Calculado com ${resumo.itensComCusto} de ${resumo.totalItens} itens com custo`
                  : 'Cadastre o custo unitário para calcular'}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Alerta de desperdício / desvio de consumo */}
      {desvios.length > 0 && fechamentoAtual && (
        <Card className="border-amber-500/50 bg-amber-500/[0.07]">
          <CardContent className="space-y-2 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-amber-300">
                Alerta de desperdício / desvio de consumo
              </h3>
              <Badge
                variant="outline"
                className="border-amber-500/40 text-[10px] text-amber-300"
              >
                Semana de {formatarData(fechamentoAtual.dataContagem)}
              </Badge>
            </div>
            <p className="text-xs text-amber-100/80">
              O consumo real destes itens ficou bem acima da média das semanas anteriores (mais de{' '}
              {Math.round(LIMITE_ALERTA_DESVIO * 100)}%). Vale investigar desperdício, porção ou
              contagem:
            </p>
            <ul className="space-y-1.5">
              {desvios.map((desvio) => (
                <li
                  key={desvio.insumoId}
                  className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs"
                >
                  <span className="font-semibold text-foreground">{desvio.nome}:</span>
                  <span className="text-amber-100/90">
                    consumo {formatarQuantidade(desvio.consumoReal, desvio.unidadeMedida)}
                  </span>
                  <span className="text-amber-100/60">
                    vs média {formatarQuantidade(desvio.mediaAnterior, desvio.unidadeMedida)} (
                    {desvio.semanasBase} {desvio.semanasBase === 1 ? 'semana' : 'semanas'})
                  </span>
                  <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                    {desvio.percentualAcima != null
                      ? `+${desvio.percentualAcima}%`
                      : 'acima da média'}
                  </span>
                  {desvio.perdas > 0 && (
                    <span className="text-[11px] text-amber-100/70">
                      perdas: {formatarQuantidade(desvio.perdas, desvio.unidadeMedida)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Lista de compras sugerida + últimas entradas */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader className="gap-2 pb-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-[220px] flex-1 space-y-1">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShoppingCart className="h-4 w-4 text-primary" />
                  Lista de Compras Sugerida
                </CardTitle>
                <CardDescription>
                  Itens abaixo do mínimo, agrupados por local. Quantidade sugerida = mínimo − saldo
                  atual estimado.
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCopiarLista}
                  disabled={listaCompras.length === 0}
                  className="gap-1.5"
                >
                  {copiado ? (
                    <Check className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  {copiado ? 'Lista copiada!' : 'Copiar lista'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleEnviarWhatsApp}
                  disabled={listaCompras.length === 0}
                  className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-500"
                >
                  <WhatsAppIcon className="h-4 w-4" />
                  Enviar no WhatsApp
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {insumos.length === 0 ? (
              <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
                Cadastre itens para gerar a lista de compras.
              </p>
            ) : listaCompras.length === 0 ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.07] p-3 text-sm">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <p className="text-emerald-100/90">
                  Tudo abastecido! Nenhum item está abaixo do estoque mínimo.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {listaPorCategoria.map((grupo) => (
                  <div key={grupo.categoria}>
                    <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                      {grupo.categoria}
                    </p>
                    <ul className="divide-y divide-border/50 overflow-hidden rounded-lg border border-border/60">
                      {grupo.itens.map((sugestao) => (
                        <li
                          key={sugestao.insumo.id}
                          className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="font-medium leading-tight">{sugestao.insumo.nome}</p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              Saldo {formatarQuantidade(sugestao.visao.saldoAtual, sugestao.insumo.unidadeMedida)}{' '}
                              · Mínimo {formatarQuantidade(sugestao.insumo.estoqueMinimo, sugestao.insumo.unidadeMedida)}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="font-semibold tabular-nums text-primary">
                              comprar {formatarQuantidade(sugestao.quantidadeSugerida, sugestao.insumo.unidadeMedida)}
                            </p>
                            {sugestao.custoEstimado != null && (
                              <p className="text-[11px] text-muted-foreground">
                                ~ {formatarMoeda(sugestao.custoEstimado)}
                              </p>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3 text-sm">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Info className="h-3.5 w-3.5" />
                    {custoIncompleto && totalEstimado > 0
                      ? 'Custo estimado (somente itens com custo cadastrado)'
                      : 'Custo estimado da compra'}
                  </span>
                  <strong className="tabular-nums">
                    {totalEstimado > 0 ? formatarMoeda(totalEstimado) : '—'}
                  </strong>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <History className="h-4 w-4 text-primary" />
              Últimas Entradas
            </CardTitle>
            <CardDescription>
              Compras vinculadas ao estoque e integradas ao financeiro.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {ultimasEntradas.length === 0 ? (
              <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
                Nenhuma compra lançada ainda. Use{' '}
                <strong className="text-foreground">Lançar Entrada</strong> para registrar uma
                compra.
              </div>
            ) : (
              <ul className="space-y-2">
                {ultimasEntradas.map((entrada) => {
                  const insumo = entrada.insumoId
                    ? insumosPorId.get(entrada.insumoId)
                    : insumos.find((item) => entradaPertenceAoInsumo(entrada, item));
                  const pago = entrada.estaPaga === true;
                  const nomeFornecedor =
                    fornecedoresNomePorId.get(entrada.fornecedorId) ??
                    (entrada.fornecedorId === SEM_FORNECEDOR_ID ? 'Sem fornecedor' : null);

                  return (
                    <li
                      key={entrada.id}
                      className="flex items-start justify-between gap-3 rounded-lg border border-border/60 bg-card/50 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium leading-tight">
                          {entrada.produtoNome}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                          {formatarQuantidade(entrada.quantidade, insumo?.unidadeMedida)} ·{' '}
                          {formatarData(entrada.data)}
                          {nomeFornecedor ? ` · ${nomeFornecedor}` : ''}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold tabular-nums">
                          {formatarMoeda(entrada.valorTotal)}
                        </p>
                        <Badge
                          variant="outline"
                          className={cn(
                            'mt-1 text-[10px]',
                            pago
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                              : 'border-amber-500/40 bg-amber-500/10 text-amber-300',
                          )}
                        >
                          {pago ? 'Pago' : 'Em aberto'}
                        </Badge>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Itens monitorados */}
      <Card className="overflow-hidden">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <Boxes className="h-4 w-4 text-primary" />
                Itens monitorados
              </CardTitle>
              <CardDescription>
                Saldo atual estimado = última contagem + compras lançadas depois dela. Itens nunca
                contados aparecem com saldo zero até a primeira contagem.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {visoes.length === 0 ? (
            <div className="flex flex-col items-center gap-3 border-t border-dashed p-6 text-center sm:p-8">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Package className="h-6 w-6" />
              </div>
              <div className="max-w-md space-y-1">
                <p className="font-semibold">Comece pelos itens de maior custo ou giro</p>
                <p className="text-sm text-muted-foreground">
                  Cadastre de 10 a 15 itens principais — proteínas, arroz, feijão, embalagens de
                  marmita e bebidas. O cadastro pode ser gradual: use as sugestões rápidas ao criar
                  cada item.
                </p>
              </div>
              <Button type="button" onClick={abrirNovoItem} className="gap-2">
                <Plus className="h-4 w-4" />
                Cadastrar primeiro item
              </Button>
            </div>
          ) : (
            <>
              {/* Tabela (desktop) */}
              <div className="hidden overflow-x-auto border-t border-border/60 lg:block">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Item</TableHead>
                      <TableHead>Local</TableHead>
                      <TableHead className="text-right">Saldo atual</TableHead>
                      <TableHead className="text-right">Mínimo</TableHead>
                      <TableHead className="text-right">Custo unit.</TableHead>
                      <TableHead className="text-right">Valor em estoque</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visoes.map((visao) => (
                      <TableRow key={visao.insumo.id}>
                        <TableCell>
                          <div className="font-medium">{visao.insumo.nome}</div>
                          {visao.semContagem && (
                            <div className="text-[11px] text-muted-foreground">
                              Ainda sem contagem
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {visao.insumo.categoria}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="font-semibold tabular-nums">
                            {formatarQuantidade(visao.saldoAtual, visao.insumo.unidadeMedida)}
                          </div>
                          {visao.referencia && (
                            <div className="text-[11px] text-muted-foreground">
                              contagem {formatarDataCurta(visao.referencia.dataContagem)}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">
                          {formatarQuantidade(visao.insumo.estoqueMinimo, visao.insumo.unidadeMedida)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">
                          {visao.custoUnitario != null ? formatarMoeda(visao.custoUnitario) : '—'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {visao.valorEstoque != null ? formatarMoeda(visao.valorEstoque) : '—'}
                        </TableCell>
                        <TableCell>
                          <StatusEstoqueBadge visao={visao} />
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              title={`Lançar entrada para ${visao.insumo.nome}`}
                              aria-label={`Lançar entrada para ${visao.insumo.nome}`}
                              onClick={() => abrirEntrada(visao.insumo.id)}
                            >
                              <PackagePlus className="h-4 w-4" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              title={`Editar ${visao.insumo.nome}`}
                              aria-label={`Editar ${visao.insumo.nome}`}
                              onClick={() => abrirEdicaoItem(visao.insumo)}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive/80 hover:bg-destructive/10 hover:text-destructive"
                              title={`Excluir ${visao.insumo.nome}`}
                              aria-label={`Excluir ${visao.insumo.nome}`}
                              onClick={() => setInsumoParaExcluir(visao.insumo)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Cards (mobile/tablet) */}
              <div className="space-y-2 border-t border-border/60 p-3 lg:hidden">
                {visoes.map((visao) => (
                  <div
                    key={visao.insumo.id}
                    className={cn(
                      'rounded-lg border bg-card/50 p-3',
                      visao.abaixoMinimo ? 'border-amber-500/40' : 'border-border/60',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{visao.insumo.nome}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {visao.insumo.categoria}
                          {visao.semContagem ? ' · ainda sem contagem' : ''}
                        </p>
                      </div>
                      <StatusEstoqueBadge visao={visao} />
                    </div>

                    <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-md bg-muted/30 p-2 text-xs">
                      <div>
                        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                          Saldo atual
                        </p>
                        <p className="mt-0.5 font-semibold tabular-nums">
                          {formatarQuantidade(visao.saldoAtual, visao.insumo.unidadeMedida)}
                        </p>
                        {visao.referencia && (
                          <p className="mt-0.5 text-[10px] text-muted-foreground">
                            contagem {formatarDataCurta(visao.referencia.dataContagem)}
                          </p>
                        )}
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                          Mínimo
                        </p>
                        <p className="mt-0.5 tabular-nums text-muted-foreground">
                          {formatarQuantidade(visao.insumo.estoqueMinimo, visao.insumo.unidadeMedida)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                          Valor
                        </p>
                        <p className="mt-0.5 tabular-nums text-muted-foreground">
                          {visao.valorEstoque != null ? formatarMoeda(visao.valorEstoque) : '—'}
                        </p>
                      </div>
                    </div>

                    {visao.custoUnitario != null && (
                      <p className="mt-1.5 text-[11px] text-muted-foreground">
                        Custo unitário: {formatarMoeda(visao.custoUnitario)} /{' '}
                        {abreviacaoUnidade(visao.insumo.unidadeMedida)}
                      </p>
                    )}

                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5"
                        onClick={() => abrirEntrada(visao.insumo.id)}
                      >
                        <PackagePlus className="h-3.5 w-3.5" />
                        Lançar entrada
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 gap-1.5"
                        onClick={() => abrirEdicaoItem(visao.insumo)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Editar
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 gap-1.5 text-destructive/80 hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => setInsumoParaExcluir(visao.insumo)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Excluir
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Histórico de fechamentos */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4 text-primary" />
            Histórico de Fechamentos Semanais
          </CardTitle>
          <CardDescription>
            Cada fechamento guarda os saldos contados, as compras do período e o consumo calculado.
            O mais recente fica aberto por padrão.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {fechamentos.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              Nenhuma contagem finalizada ainda. Toque em{' '}
              <strong className="text-foreground">Fazer Contagem da Semana</strong> para registrar o
              primeiro fechamento.
            </div>
          ) : (
            <Accordion
              type="multiple"
              value={fechamentosAbertos}
              onValueChange={setFechamentosAbertos}
              className="w-full"
            >
              {fechamentos.map((fechamento, indice) => {
                const ehUltimo = indice === 0;
                const itens = fechamento.itens ?? [];
                const totais = fechamento.totais;
                const totalItens = totais?.itensContados ?? itens.length;
                const temPerdas = itens.some((item) => item.perdas > 0);

                return (
                  <AccordionItem
                    key={fechamento.id}
                    value={fechamento.id}
                    className="border-border/60 last:border-b-0"
                  >
                    <AccordionTrigger className="gap-3 py-3 text-left hover:no-underline [&>svg]:text-muted-foreground">
                      <div className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold">
                            Contagem de {formatarData(fechamento.dataContagem)}
                          </span>
                          {ehUltimo && (
                            <Badge variant="secondary" className="text-[10px]">
                              Mais recente
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <Badge variant="outline" className="font-medium text-muted-foreground">
                            {totalItens} {totalItens === 1 ? 'item' : 'itens'}
                          </Badge>
                          {(totais?.itensAbaixoMinimo ?? 0) > 0 && (
                            <Badge
                              variant="outline"
                              className="border-amber-500/40 bg-amber-500/10 text-amber-300"
                            >
                              {totais.itensAbaixoMinimo} abaixo do mínimo
                            </Badge>
                          )}
                          {(totais?.itensComPerdas ?? 0) > 0 && (
                            <Badge
                              variant="outline"
                              className="border-destructive/40 bg-destructive/10 text-destructive-foreground"
                            >
                              {totais.itensComPerdas} com perdas
                            </Badge>
                          )}
                          {(totais?.valorEstoque ?? 0) > 0 && (
                            <Badge
                              variant="outline"
                              className="border-primary/30 bg-primary/5 text-primary"
                            >
                              {formatarMoeda(totais.valorEstoque)} em estoque
                            </Badge>
                          )}
                        </div>
                      </div>
                    </AccordionTrigger>
                    <AccordionContent className="pb-4 text-sm">
                      <div className="space-y-3">
                        <p className="text-[11px] text-muted-foreground">
                          Salvo em {formatarDataHora(fechamento.criadoEm)}
                        </p>

                        <div className="overflow-x-auto rounded-lg border border-border/60">
                          <Table className="min-w-[680px] text-xs">
                            <TableHeader>
                              <TableRow className="hover:bg-transparent">
                                <TableHead className="h-8">Item</TableHead>
                                <TableHead className="h-8 text-right">Saldo anterior</TableHead>
                                <TableHead className="h-8 text-right">Compras</TableHead>
                                <TableHead className="h-8 text-right">Contagem</TableHead>
                                <TableHead className="h-8 text-right">Consumo</TableHead>
                                <TableHead className="h-8 text-right">Perdas</TableHead>
                                {temPerdas && (
                                  <TableHead className="h-8 text-right">Consumo ajustado</TableHead>
                                )}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {itens.map((item) => (
                                <TableRow key={item.insumoId}>
                                  <TableCell className="py-2 font-medium">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {item.nome}
                                      {item.abaixoMinimo && (
                                        <Badge
                                          variant="outline"
                                          className="h-4 border-amber-500/40 bg-amber-500/10 px-1.5 text-[9px] text-amber-300"
                                        >
                                          abaixo do mínimo
                                        </Badge>
                                      )}
                                    </div>
                                  </TableCell>
                                  <TableCell className="py-2 text-right tabular-nums text-muted-foreground">
                                    {item.contagemInicial
                                      ? '—'
                                      : formatarQuantidade(item.saldoAnterior, item.unidadeMedida)}
                                  </TableCell>
                                  <TableCell className="py-2 text-right tabular-nums text-muted-foreground">
                                    {item.contagemInicial
                                      ? '—'
                                      : formatarQuantidade(item.entradasSemana, item.unidadeMedida)}
                                  </TableCell>
                                  <TableCell className="py-2 text-right font-semibold tabular-nums">
                                    {formatarQuantidade(item.contagemAtual, item.unidadeMedida)}
                                  </TableCell>
                                  <TableCell
                                    className={cn(
                                      'py-2 text-right font-semibold tabular-nums',
                                      (item.consumoReal ?? 0) < 0 && 'text-amber-400',
                                    )}
                                  >
                                    {item.contagemInicial ? (
                                      <span className="font-normal text-muted-foreground">
                                        1ª contagem
                                      </span>
                                    ) : item.consumoReal != null ? (
                                      formatarQuantidade(item.consumoReal, item.unidadeMedida)
                                    ) : (
                                      '—'
                                    )}
                                  </TableCell>
                                  <TableCell className="py-2 text-right tabular-nums text-muted-foreground">
                                    {item.perdas > 0
                                      ? formatarQuantidade(item.perdas, item.unidadeMedida)
                                      : '—'}
                                  </TableCell>
                                  {temPerdas && (
                                    <TableCell className="py-2 text-right tabular-nums">
                                      {item.consumoAjustado != null
                                        ? formatarQuantidade(item.consumoAjustado, item.unidadeMedida)
                                        : '—'}
                                    </TableCell>
                                  )}
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>

                        {fechamento.observacoes && (
                          <div className="rounded-lg border border-border/60 bg-muted/20 p-3 text-xs">
                            <p className="mb-1 flex items-center gap-1.5 font-semibold text-foreground">
                              <Info className="h-3.5 w-3.5 text-primary" />
                              Observações da semana
                            </p>
                            <p className="whitespace-pre-line text-muted-foreground">
                              {fechamento.observacoes}
                            </p>
                          </div>
                        )}

                        {ehUltimo && (
                          <div className="flex justify-end">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setFechamentoParaDesfazer(fechamento)}
                              className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Undo2 className="h-3.5 w-3.5" />
                              Desfazer última contagem
                            </Button>
                          </div>
                        )}
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                );
              })}
            </Accordion>
          )}
        </CardContent>
      </Card>

      {/* Modais */}
      <EstoqueItemDialog
        open={itemDialogOpen}
        onOpenChange={(valor) => {
          setItemDialogOpen(valor);
          if (!valor) setItemEmEdicao(null);
        }}
        insumoEmEdicao={itemEmEdicao}
        insumosExistentes={insumos}
        temHistorico={itemEmEdicao ? idsComHistorico.has(itemEmEdicao.id) : false}
      />

      <EstoqueEntradaDialog
        open={entradaDialogOpen}
        onOpenChange={(valor) => {
          setEntradaDialogOpen(valor);
          if (!valor) setInsumoEntradaInicial(null);
        }}
        insumos={insumos}
        fornecedores={fornecedores}
        fechamentos={fechamentos}
        entradas={entradas}
        insumoInicialId={insumoEntradaInicial}
      />

      <EstoqueContagemDialog
        open={contagemDialogOpen}
        onOpenChange={setContagemDialogOpen}
        insumos={insumos}
        fechamentos={fechamentos}
        entradas={entradas}
      />

      <AlertDialog
        open={!!insumoParaExcluir}
        onOpenChange={(valor) => {
          if (!valor && !excluindo) setInsumoParaExcluir(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir item do controle de estoque?</AlertDialogTitle>
            <AlertDialogDescription>
              &quot;{insumoParaExcluir?.nome}&quot; sairá da lista de itens monitorados e da lista
              de compras. O histórico de fechamentos já salvos e as entradas de compras serão
              mantidos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={excluindo}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={excluindo}
              onClick={(event) => {
                event.preventDefault();
                void handleConfirmarExclusao();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {excluindo && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Excluir item
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!fechamentoParaDesfazer}
        onOpenChange={(valor) => {
          if (!valor && !desfazendo) setFechamentoParaDesfazer(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desfazer a última contagem?</AlertDialogTitle>
            <AlertDialogDescription>
              O fechamento de{' '}
              {fechamentoParaDesfazer
                ? formatarData(fechamentoParaDesfazer.dataContagem)
                : 'contagem'}
              {' '}será excluído permanentemente. Os saldos voltam a usar a contagem anterior e os
              lançamentos de compras são mantidos. Essa ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={desfazendo}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={desfazendo}
              onClick={(event) => {
                event.preventDefault();
                void handleConfirmarDesfazer();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {desfazendo && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Desfazer contagem
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
