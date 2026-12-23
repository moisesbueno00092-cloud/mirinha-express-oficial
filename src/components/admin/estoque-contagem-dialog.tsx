'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { addDoc, collection } from 'firebase/firestore';
import { useFirestore, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import type {
  CategoriaEstoque,
  EntradaMercadoria,
  FechamentoEstoque,
  InsumoEstoque,
  ItemFechamentoEstoque,
  TotaisFechamentoEstoque,
} from '@/types';
import {
  abreviacaoUnidade,
  agruparInsumosPorLocal,
  arredondar,
  calcularConsumo,
  custoValido,
  formatarData,
  formatarQuantidade,
  hojeISO,
  limparEntradaNumerica,
  minimoValido,
  obterContextoContagem,
  ordenarFechamentos,
  ordenarInsumosPorLocal,
  parseDataISO,
  parseNumeroBR,
  type ContextoContagemItem,
} from '@/lib/estoque';
import { cn } from '@/lib/utils';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  CupSoda,
  Eraser,
  Loader2,
  Package,
  PackageOpen,
  ShoppingBag,
  Snowflake,
  type LucideIcon,
} from 'lucide-react';

interface EstoqueContagemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Somente itens ativos. */
  insumos: InsumoEstoque[];
  fechamentos: FechamentoEstoque[];
  entradas: EntradaMercadoria[];
}

const ICONES_CATEGORIA: Record<CategoriaEstoque, LucideIcon> = {
  'Despensa Seca': Package,
  'Freezers/Geladeiras': Snowflake,
  'Embalagens/Delivery': ShoppingBag,
  Bebidas: CupSoda,
};

type ResultadoMontagem =
  | {
      ok: true;
      itens: ItemFechamentoEstoque[];
      totais: TotaisFechamentoEstoque;
    }
  | {
      ok: false;
      mensagem: string;
      invalidos: Record<string, boolean>;
      primeiroInvalidoId?: string;
    };

export default function EstoqueContagemDialog({
  open,
  onOpenChange,
  insumos,
  fechamentos,
  entradas,
}: EstoqueContagemDialogProps) {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  // Rascunho: permanece preenchido se o modal for fechado sem finalizar.
  const [dataContagem, setDataContagem] = useState(hojeISO);
  const [contagens, setContagens] = useState<Record<string, string>>({});
  const [perdas, setPerdas] = useState<Record<string, string>>({});
  const [perdasAbertas, setPerdasAbertas] = useState<Record<string, boolean>>({});
  const [observacoes, setObservacoes] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [invalidos, setInvalidos] = useState<Record<string, boolean>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [confirmarFinalizar, setConfirmarFinalizar] = useState(false);
  const [confirmarLimpar, setConfirmarLimpar] = useState(false);
  const [agoraPreview, setAgoraPreview] = useState(() => Date.now());

  const inputsRef = useRef<Record<string, HTMLInputElement | null>>({});

  const ordenados = useMemo(() => ordenarInsumosPorLocal(insumos), [insumos]);
  const grupos = useMemo(() => agruparInsumosPorLocal(ordenados), [ordenados]);
  const indicePorId = useMemo(
    () => new Map(ordenados.map((insumo, indice) => [insumo.id, indice])),
    [ordenados],
  );

  useEffect(() => {
    if (!open) return;
    setAgoraPreview(Date.now());
  }, [open, entradas, fechamentos, insumos]);

  useEffect(() => {
    if (open) setErro(null);
  }, [open]);

  const contextos = useMemo(() => {
    const fechamentosDesc = ordenarFechamentos(fechamentos);
    const mapa: Record<string, ContextoContagemItem> = {};
    for (const insumo of ordenados) {
      mapa[insumo.id] = obterContextoContagem(insumo, fechamentosDesc, entradas, agoraPreview);
    }
    return mapa;
  }, [ordenados, fechamentos, entradas, agoraPreview]);

  const total = ordenados.length;
  const contados = useMemo(
    () => ordenados.filter((insumo) => (contagens[insumo.id] ?? '').trim() !== '').length,
    [ordenados, contagens],
  );
  const naoContados = total - contados;
  const percentual = total > 0 ? Math.round((contados / total) * 100) : 0;

  const temPreenchimento = useMemo(
    () =>
      ordenados.some(
        (insumo) =>
          (contagens[insumo.id] ?? '').trim() !== '' || (perdas[insumo.id] ?? '').trim() !== '',
      ),
    [ordenados, contagens, perdas],
  );

  /** Valida os campos e monta o fechamento com os dados do momento `agoraMs`. */
  const montarFechamento = (agoraMs: number): ResultadoMontagem => {
    if (!parseDataISO(dataContagem)) {
      return {
        ok: false,
        mensagem: 'Informe uma data de contagem válida.',
        invalidos: {},
      };
    }

    const fechamentosDesc = ordenarFechamentos(fechamentos);
    const invalidosMap: Record<string, boolean> = {};
    const problemas: string[] = [];
    const itens: ItemFechamentoEstoque[] = [];

    for (const insumo of ordenados) {
      const bruto = (contagens[insumo.id] ?? '').trim();
      if (bruto === '') continue;

      const contagemAtual = parseNumeroBR(bruto);
      if (contagemAtual == null || contagemAtual < 0) {
        invalidosMap[insumo.id] = true;
        problemas.push(insumo.nome);
        continue;
      }

      const contexto = obterContextoContagem(insumo, fechamentosDesc, entradas, agoraMs);
      const contagemInicial = !contexto.temContagemAnterior;

      let perdasNum = 0;
      if (!contagemInicial) {
        const perdasBruto = (perdas[insumo.id] ?? '').trim();
        if (perdasBruto !== '') {
          const perda = parseNumeroBR(perdasBruto);
          if (perda == null || perda < 0) {
            invalidosMap[insumo.id] = true;
            problemas.push(insumo.nome);
            continue;
          }
          perdasNum = arredondar(perda, 4);
        }
      }

      const contagemArredondada = arredondar(contagemAtual, 4);
      const saldoAnterior = contagemInicial ? 0 : contexto.saldoAnterior;
      const entradasSemana = contagemInicial ? 0 : contexto.entradasSemana;
      const consumo = contagemInicial
        ? { consumoReal: null, consumoAjustado: null }
        : calcularConsumo(saldoAnterior, entradasSemana, contagemArredondada, perdasNum);

      const estoqueMinimo = minimoValido(insumo.estoqueMinimo);
      const custoUnitario = custoValido(insumo.custoUnitario);

      itens.push({
        insumoId: insumo.id,
        nome: insumo.nome,
        categoria: insumo.categoria,
        unidadeMedida: insumo.unidadeMedida,
        saldoAnterior,
        contagemInicial,
        entradasSemana,
        contagemAtual: contagemArredondada,
        perdas: contagemInicial ? 0 : perdasNum,
        consumoReal: consumo.consumoReal,
        consumoAjustado: consumo.consumoAjustado,
        estoqueMinimo,
        abaixoMinimo: contagemArredondada < estoqueMinimo,
        custoUnitario,
        valorEstoque:
          custoUnitario != null ? arredondar(contagemArredondada * custoUnitario, 2) : null,
        ordemFisica: insumo.ordemFisica ?? null,
      });
    }

    if (problemas.length > 0) {
      return {
        ok: false,
        invalidos: invalidosMap,
        primeiroInvalidoId: ordenados.find((insumo) => invalidosMap[insumo.id])?.id,
        mensagem: `Revise os valores destacados (use números maiores ou iguais a zero): ${problemas.join(', ')}.`,
      };
    }

    if (itens.length === 0) {
      return {
        ok: false,
        invalidos: {},
        mensagem: 'Preencha a contagem de pelo menos um item para finalizar.',
      };
    }

    const totais: TotaisFechamentoEstoque = {
      itensContados: itens.length,
      itensAbaixoMinimo: itens.filter((item) => item.abaixoMinimo).length,
      itensComConsumo: itens.filter((item) => item.consumoReal != null).length,
      itensComPerdas: itens.filter((item) => item.perdas > 0).length,
      valorEstoque: arredondar(
        itens.reduce((soma, item) => soma + (item.valorEstoque ?? 0), 0),
        2,
      ),
    };

    return { ok: true, itens, totais };
  };

  const mostrarErro = (
    mensagem: string,
    invalidosMap: Record<string, boolean>,
    primeiroInvalidoId?: string,
  ) => {
    setErro(mensagem);
    setInvalidos(invalidosMap);

    // Abre automaticamente o campo de perdas de quem estiver com valor inválido.
    setPerdasAbertas((anterior) => {
      let mudou = false;
      const proximo = { ...anterior };
      for (const id of Object.keys(invalidosMap)) {
        if ((perdas[id] ?? '').trim() !== '' && !proximo[id]) {
          proximo[id] = true;
          mudou = true;
        }
      }
      return mudou ? proximo : anterior;
    });

    if (primeiroInvalidoId) {
      requestAnimationFrame(() => {
        const campo = inputsRef.current[primeiroInvalidoId];
        if (!campo) return;
        campo.scrollIntoView({ block: 'center', behavior: 'smooth' });
        campo.focus({ preventScroll: true });
      });
    }
  };

  const limparMarcacaoDoItem = (insumoId: string) => {
    if (invalidos[insumoId]) {
      setInvalidos((anterior) => {
        if (!anterior[insumoId]) return anterior;
        const proximo = { ...anterior };
        delete proximo[insumoId];
        return proximo;
      });
    }
    if (erro) setErro(null);
  };

  const focarProximo = (indiceAtual: number) => {
    const proximo = ordenados[indiceAtual + 1];
    if (!proximo) {
      (document.activeElement as HTMLElement | null)?.blur();
      return;
    }
    requestAnimationFrame(() => {
      const campo = inputsRef.current[proximo.id];
      campo?.focus();
      campo?.select();
    });
  };

  const limparRascunho = () => {
    setContagens({});
    setPerdas({});
    setPerdasAbertas({});
    setObservacoes('');
    setErro(null);
    setInvalidos({});
    setDataContagem(hojeISO());
  };

  const handleSolicitarFinalizacao = () => {
    const resultado = montarFechamento(Date.now());
    if (!resultado.ok) {
      mostrarErro(resultado.mensagem, resultado.invalidos, resultado.primeiroInvalidoId);
      return;
    }
    setErro(null);
    setInvalidos({});
    setConfirmarFinalizar(true);
  };

  const handleFinalizar = async () => {
    if (isSaving) return;
    const agoraMs = Date.now();
    const resultado = montarFechamento(agoraMs);
    setConfirmarFinalizar(false);

    if (!resultado.ok) {
      mostrarErro(resultado.mensagem, resultado.invalidos, resultado.primeiroInvalidoId);
      return;
    }

    setIsSaving(true);
    try {
      const criadoEm = new Date(agoraMs).toISOString();
      await addDoc(collection(firestore, 'estoque_fechamentos'), {
        dataContagem,
        criadoEm,
        criadoPor: user?.uid ?? null,
        observacoes: observacoes.trim() ? observacoes.trim() : null,
        itens: resultado.itens,
        totais: resultado.totais,
      });

      toast({
        title: 'Contagem finalizada!',
        description: `${resultado.totais.itensContados} ${
          resultado.totais.itensContados === 1 ? 'item registrado' : 'itens registrados'
        } no fechamento de ${formatarData(dataContagem)}.${
          resultado.totais.itensAbaixoMinimo > 0
            ? ` ${resultado.totais.itensAbaixoMinimo} abaixo do mínimo — confira a lista de compras.`
            : ''
        }`,
      });

      limparRascunho();
      onOpenChange(false);
    } catch (error) {
      console.error('Erro ao salvar fechamento de estoque:', error);
      setErro('Não foi possível salvar o fechamento. Verifique a conexão e tente novamente.');
      toast({
        variant: 'destructive',
        title: 'Erro ao salvar contagem',
        description: 'Não foi possível salvar o fechamento. Verifique a conexão e tente novamente.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleLimpar = () => {
    setContagens({});
    setPerdas({});
    setPerdasAbertas({});
    setErro(null);
    setInvalidos({});
    setConfirmarLimpar(false);
  };

  const handleOpenChange = (novoEstado: boolean) => {
    if (isSaving) return;
    onOpenChange(novoEstado);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="flex h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:h-[90dvh] sm:max-w-2xl sm:rounded-lg sm:border">
          <DialogHeader className="shrink-0 space-y-3 border-b bg-muted/20 p-4 pr-12 text-left sm:p-5 sm:pr-12">
            <div>
              <DialogTitle className="flex items-center gap-2 text-lg">
                <ClipboardCheck className="h-5 w-5 text-primary" />
                Contagem da Semana
              </DialogTitle>
              <DialogDescription className="mt-1">
                Percorra os locais na ordem física e informe o saldo contado de cada item. Toque em
                &quot;Enter&quot; / &quot;Próximo&quot; para avançar.
              </DialogDescription>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-[152px]">
                <Label
                  htmlFor="estoque-contagem-data"
                  className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground"
                >
                  Data da contagem
                </Label>
                <Input
                  id="estoque-contagem-data"
                  type="date"
                  value={dataContagem}
                  onChange={(event) => {
                    setDataContagem(event.target.value);
                    if (erro) setErro(null);
                  }}
                  disabled={isSaving}
                  className="mt-1 h-9 [color-scheme:dark]"
                />
              </div>
              <div className="min-w-[160px] flex-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>
                    {contados} de {total} {total === 1 ? 'item contado' : 'itens contados'}
                  </span>
                  <span className="font-semibold text-foreground">{percentual}%</span>
                </div>
                <Progress value={percentual} className="mt-2 h-2" />
              </div>
            </div>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {total === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-muted-foreground">
                <PackageOpen className="h-10 w-10 opacity-60" />
                <div>
                  <p className="font-semibold text-foreground">Nenhum item cadastrado</p>
                  <p className="mt-1 text-sm">
                    Cadastre os itens monitorados antes de iniciar a contagem semanal.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {grupos.map((grupo) => {
                  const Icone = ICONES_CATEGORIA[grupo.categoria] ?? Package;
                  const contadosNoGrupo = grupo.insumos.filter(
                    (insumo) => (contagens[insumo.id] ?? '').trim() !== '',
                  ).length;

                  return (
                    <section key={grupo.categoria}>
                      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-y border-border/70 bg-muted/95 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-muted/85">
                        <div className="flex items-center gap-2">
                          <Icone className="h-4 w-4 text-primary" />
                          <span className="text-xs font-bold uppercase tracking-wide">
                            {grupo.categoria}
                          </span>
                        </div>
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          {contadosNoGrupo}/{grupo.insumos.length}
                        </span>
                      </div>

                      <div className="space-y-2.5 p-3 sm:p-4">
                        {grupo.insumos.map((insumo) => {
                          const indice = indicePorId.get(insumo.id) ?? 0;
                          const contexto = contextos[insumo.id];
                          const contagemInicial = !contexto || !contexto.temContagemAnterior;
                          const saldoAnterior = contexto?.saldoAnterior ?? 0;
                          const entradasDesde = contexto?.entradasSemana ?? 0;
                          const unidade = abreviacaoUnidade(insumo.unidadeMedida);

                          const bruto = contagens[insumo.id] ?? '';
                          const valorNum = bruto.trim() !== '' ? parseNumeroBR(bruto) : null;
                          const valorValido = valorNum != null && valorNum >= 0;
                          const marcadoInvalido = !!invalidos[insumo.id];
                          const contagemInvalida =
                            marcadoInvalido && bruto.trim() !== '' && !valorValido;

                          const perdasBruto = perdas[insumo.id] ?? '';
                          const perdasNum = perdasBruto.trim() !== '' ? parseNumeroBR(perdasBruto) : null;
                          const perdasValor = perdasNum != null && perdasNum >= 0 ? perdasNum : 0;
                          const perdasAberta = !!perdasAbertas[insumo.id];
                          const perdaInvalida =
                            !contagemInicial &&
                            marcadoInvalido &&
                            perdasBruto.trim() !== '' &&
                            (perdasNum == null || perdasNum < 0);

                          const previa =
                            !contagemInicial && valorValido
                              ? calcularConsumo(saldoAnterior, entradasDesde, valorNum, perdasValor)
                              : null;

                          return (
                            <div
                              key={insumo.id}
                              className={cn(
                                'rounded-lg border bg-card/60 p-3 transition-colors',
                                marcadoInvalido
                                  ? 'border-destructive/70 bg-destructive/5'
                                  : 'border-border/70',
                              )}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold leading-tight">
                                    {insumo.nome}
                                  </p>
                                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                                    {contagemInicial ? (
                                      'Primeira contagem: registra o saldo inicial. O consumo passa a ser calculado na próxima semana.'
                                    ) : (
                                      <>
                                        Contagem anterior:{' '}
                                        <strong className="text-foreground/90">
                                          {formatarQuantidade(saldoAnterior, insumo.unidadeMedida)}
                                        </strong>{' '}
                                        · Compras desde então:{' '}
                                        <strong
                                          className={cn(
                                            entradasDesde > 0 ? 'text-emerald-400' : 'text-foreground/90',
                                          )}
                                        >
                                          {entradasDesde > 0 ? '+' : ''}
                                          {formatarQuantidade(entradasDesde, insumo.unidadeMedida)}
                                        </strong>
                                      </>
                                    )}
                                  </p>
                                </div>
                                {contagemInicial && (
                                  <Badge
                                    variant="outline"
                                    className="shrink-0 border-sky-500/40 bg-sky-500/10 text-[10px] text-sky-300"
                                  >
                                    1ª contagem
                                  </Badge>
                                )}
                              </div>

                              <div className="mt-2.5">
                                <div className="relative">
                                  <Input
                                    ref={(elemento) => {
                                      inputsRef.current[insumo.id] = elemento;
                                    }}
                                    id={`estoque-contagem-${insumo.id}`}
                                    value={bruto}
                                    onChange={(event) => {
                                      const valor = limparEntradaNumerica(event.target.value);
                                      setContagens((anterior) => ({
                                        ...anterior,
                                        [insumo.id]: valor,
                                      }));
                                      limparMarcacaoDoItem(insumo.id);
                                    }}
                                    onKeyDown={(event) => {
                                      if (event.key === 'Enter') {
                                        event.preventDefault();
                                        focarProximo(indice);
                                      }
                                    }}
                                    inputMode="decimal"
                                    enterKeyHint={indice === total - 1 ? 'done' : 'next'}
                                    autoComplete="off"
                                    placeholder="0"
                                    aria-label={`Contagem de ${insumo.nome} em ${unidade}`}
                                    aria-invalid={contagemInvalida || undefined}
                                    className={cn(
                                      'h-14 w-full pr-14 text-right text-2xl font-bold tabular-nums',
                                      contagemInvalida &&
                                        'border-destructive focus-visible:ring-destructive',
                                    )}
                                  />
                                  <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                                    {unidade}
                                  </span>
                                </div>
                              </div>

                              {previa && (
                                <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                                  <span className="text-muted-foreground">
                                    Consumo:{' '}
                                    <strong
                                      className={cn(
                                        'font-semibold tabular-nums',
                                        previa.consumoReal < 0
                                          ? 'text-amber-400'
                                          : 'text-foreground',
                                      )}
                                    >
                                      {formatarQuantidade(
                                        previa.consumoReal,
                                        insumo.unidadeMedida,
                                      )}
                                    </strong>
                                    {perdasValor > 0 && (
                                      <>
                                        {' '}
                                        · Após perdas:{' '}
                                        <strong className="font-semibold tabular-nums text-foreground">
                                          {formatarQuantidade(
                                            previa.consumoAjustado,
                                            insumo.unidadeMedida,
                                          )}
                                        </strong>
                                      </>
                                    )}
                                  </span>
                                  {previa.consumoReal < 0 && (
                                    <span className="text-[11px] text-amber-400">
                                      Contagem acima do saldo esperado — confira o saldo físico.
                                    </span>
                                  )}
                                </div>
                              )}

                              {!contagemInicial && (
                                <div className="mt-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPerdasAbertas((anterior) => ({
                                        ...anterior,
                                        [insumo.id]: !anterior[insumo.id],
                                      }))
                                    }
                                    aria-expanded={perdasAberta}
                                    className="inline-flex items-center gap-1.5 rounded-md py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    <ChevronDown
                                      className={cn(
                                        'h-3.5 w-3.5 transition-transform',
                                        perdasAberta && 'rotate-180',
                                      )}
                                    />
                                    Perdas / descarte
                                    {perdasValor > 0
                                      ? `: ${formatarQuantidade(perdasValor, insumo.unidadeMedida)}`
                                      : ' (opcional)'}
                                  </button>

                                  {perdasAberta && (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                      <div className="relative w-36">
                                        <Input
                                          value={perdasBruto}
                                          onChange={(event) => {
                                            const valor = limparEntradaNumerica(event.target.value);
                                            setPerdas((anterior) => ({
                                              ...anterior,
                                              [insumo.id]: valor,
                                            }));
                                            limparMarcacaoDoItem(insumo.id);
                                          }}
                                          inputMode="decimal"
                                          enterKeyHint="next"
                                          autoComplete="off"
                                          placeholder="0"
                                          aria-label={`Perdas e descartes de ${insumo.nome} em ${unidade}`}
                                          aria-invalid={perdaInvalida || undefined}
                                          className={cn(
                                            'h-9 pr-10 text-right tabular-nums',
                                            perdaInvalida &&
                                              'border-destructive focus-visible:ring-destructive',
                                          )}
                                        />
                                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">
                                          {unidade}
                                        </span>
                                      </div>
                                      <span className="text-[11px] text-muted-foreground">
                                        Quantidade descartada ou perdida desde a última contagem.
                                      </span>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}

                <div className="border-t border-border/60 p-4 sm:p-5">
                  <Label htmlFor="estoque-contagem-obs" className="text-sm font-semibold">
                    Observações da semana (opcional)
                  </Label>
                  <Textarea
                    id="estoque-contagem-obs"
                    value={observacoes}
                    onChange={(event) => setObservacoes(event.target.value)}
                    placeholder="Ex.: compra emergencial, promoção, falta de energia, produto vencido..."
                    rows={3}
                    maxLength={600}
                    disabled={isSaving}
                    className="mt-1.5 resize-none"
                  />
                </div>
              </>
            )}
          </div>

          <div className="shrink-0 space-y-3 border-t bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5">
            {erro && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive-foreground"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                <span>{erro}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] leading-snug text-muted-foreground">
                <strong className="text-foreground">{contados}</strong> de {total}{' '}
                {total === 1 ? 'item preenchido' : 'itens preenchidos'}
                {naoContados > 0 ? ` · ${naoContados} em branco ${naoContados === 1 ? 'fica' : 'ficam'} de fora` : ''}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmarLimpar(true)}
                disabled={!temPreenchimento || isSaving}
                className="h-8 shrink-0 gap-1.5 px-2 text-xs text-muted-foreground hover:text-destructive"
              >
                <Eraser className="h-3.5 w-3.5" />
                Limpar
              </Button>
            </div>

            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={isSaving}
                className="flex-1 sm:flex-none"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                onClick={handleSolicitarFinalizacao}
                disabled={isSaving || total === 0}
                className="flex-1 sm:flex-none sm:min-w-[180px]"
              >
                {isSaving ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="mr-2 h-4 w-4" />
                )}
                Finalizar Contagem
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmarFinalizar} onOpenChange={setConfirmarFinalizar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Finalizar a contagem da semana?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  {contados} de {total} {total === 1 ? 'item preenchido' : 'itens preenchidos'}.
                  {naoContados > 0
                    ? ` ${naoContados} ${naoContados === 1 ? 'item em branco ficará' : 'itens em branco ficarão'} de fora do fechamento.`
                    : ' Todos os itens foram preenchidos.'}
                </p>
                <p>
                  O consumo será calculado como{' '}
                  <strong className="text-foreground">
                    (saldo anterior + compras) − contagem atual
                  </strong>
                  , descontando as perdas informadas. Depois de salvar, esta contagem vira o saldo
                  de referência da próxima semana.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSaving}>Voltar e revisar</AlertDialogCancel>
            <AlertDialogAction
              disabled={isSaving}
              onClick={(event) => {
                event.preventDefault();
                void handleFinalizar();
              }}
            >
              {isSaving ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-2 h-4 w-4" />
              )}
              Confirmar e salvar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmarLimpar} onOpenChange={setConfirmarLimpar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Limpar contagens preenchidas?</AlertDialogTitle>
            <AlertDialogDescription>
              Todos os valores digitados nos campos de contagem e perdas serão apagados. O histórico
              já salvo não é alterado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleLimpar}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Limpar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
