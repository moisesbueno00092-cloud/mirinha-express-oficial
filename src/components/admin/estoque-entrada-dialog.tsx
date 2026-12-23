'use client';

import { useEffect, useMemo, useState } from 'react';
import { collection, doc, writeBatch } from 'firebase/firestore';
import { useFirestore } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import type { EntradaMercadoria, FechamentoEstoque, Fornecedor, InsumoEstoque } from '@/types';
import {
  ORIGEM_ESTOQUE_SEMANAL,
  SEM_FORNECEDOR_ID,
  abreviacaoUnidade,
  agruparInsumosPorLocal,
  arredondar,
  construirVisaoInsumo,
  encontrarUltimaContagem,
  formatarData,
  formatarMoeda,
  formatarQuantidade,
  hojeISO,
  limparEntradaNumerica,
  normalizarTexto,
  ordenarFechamentos,
  paraDataISO,
  parseDataISO,
  parseNumeroBR,
  rotuloUnidade,
} from '@/lib/estoque';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { AlertCircle, AlertTriangle, Info, Loader2, PackagePlus } from 'lucide-react';

interface EstoqueEntradaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Somente itens ativos, já ordenados. */
  insumos: InsumoEstoque[];
  fornecedores: Fornecedor[];
  fechamentos: FechamentoEstoque[];
  entradas: EntradaMercadoria[];
  /** Quando informado, já deixa o item selecionado. */
  insumoInicialId?: string | null;
}

function daquiADias(dias: number): string {
  const data = new Date();
  data.setDate(data.getDate() + dias);
  return paraDataISO(data);
}

export default function EstoqueEntradaDialog({
  open,
  onOpenChange,
  insumos,
  fornecedores,
  fechamentos,
  entradas,
  insumoInicialId,
}: EstoqueEntradaDialogProps) {
  const firestore = useFirestore();
  const { toast } = useToast();

  const [insumoId, setInsumoId] = useState('');
  const [fornecedorId, setFornecedorId] = useState(SEM_FORNECEDOR_ID);
  const [quantidade, setQuantidade] = useState('');
  const [valorTotal, setValorTotal] = useState('');
  const [dataCompra, setDataCompra] = useState(hojeISO());
  const [estaPaga, setEstaPaga] = useState(true);
  const [vencimento, setVencimento] = useState(daquiADias(7));
  const [atualizarCusto, setAtualizarCusto] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Sempre que o modal abre, o formulário volta ao estado inicial.
  useEffect(() => {
    if (!open) return;
    setInsumoId(insumoInicialId ?? '');
    setFornecedorId(SEM_FORNECEDOR_ID);
    setQuantidade('');
    setValorTotal('');
    setDataCompra(hojeISO());
    setEstaPaga(true);
    setVencimento(daquiADias(7));
    setAtualizarCusto(true);
    setErro(null);
    setIsSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, insumoInicialId]);

  const grupos = useMemo(() => agruparInsumosPorLocal(insumos), [insumos]);

  // Fornecedores cadastrados (sem o fornecedor técnico do app).
  const opcoesFornecedor = useMemo(
    () =>
      fornecedores.filter(
        (f) =>
          f.id !== SEM_FORNECEDOR_ID &&
          normalizarTexto(f.nome) !== normalizarTexto('Sem fornecedor (Outros)'),
      ),
    [fornecedores],
  );

  const insumoSelecionado = useMemo(
    () => insumos.find((i) => i.id === insumoId) ?? null,
    [insumos, insumoId],
  );

  const fechamentosDesc = useMemo(() => ordenarFechamentos(fechamentos), [fechamentos]);

  const ultimaContagem = useMemo(
    () =>
      insumoSelecionado ? encontrarUltimaContagem(insumoSelecionado.id, fechamentosDesc) : null,
    [insumoSelecionado, fechamentosDesc],
  );

  const visaoSelecionada = useMemo(
    () =>
      insumoSelecionado
        ? construirVisaoInsumo(insumoSelecionado, fechamentosDesc, entradas)
        : null,
    [insumoSelecionado, fechamentosDesc, entradas],
  );

  const quantidadeNum = useMemo(() => {
    const n = parseNumeroBR(quantidade);
    return n != null && n > 0 ? n : null;
  }, [quantidade]);

  const valorTotalNum = useMemo(() => {
    if (valorTotal.trim() === '') return 0;
    const n = parseNumeroBR(valorTotal);
    return n != null && n >= 0 ? arredondar(n, 2) : null;
  }, [valorTotal]);

  const precoUnitario = useMemo(() => {
    if (quantidadeNum == null || valorTotalNum == null || valorTotalNum <= 0) return null;
    return arredondar(valorTotalNum / quantidadeNum, 4);
  }, [quantidadeNum, valorTotalNum]);

  // O lançamento de hoje recebe o horário atual; datas passadas/futuras ficam ao meio-dia local.
  const dataCompraObj = parseDataISO(dataCompra);
  const dataEntradaMs = dataCompraObj
    ? dataCompra === hojeISO()
      ? Date.now()
      : dataCompraObj.getTime()
    : null;

  const dataAntesDaUltimaContagem =
    ultimaContagem != null &&
    dataEntradaMs != null &&
    dataEntradaMs <= ultimaContagem.contagemEmMillis;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSaving) return;

    const insumo = insumos.find((i) => i.id === insumoId);
    if (!insumo) {
      setErro('Selecione o item do estoque que está entrando.');
      return;
    }

    if (quantidadeNum == null) {
      setErro('Informe uma quantidade maior que zero.');
      return;
    }

    if (valorTotalNum == null) {
      setErro('Valor total inválido. Deixe em branco ou informe um valor maior ou igual a zero.');
      return;
    }

    const dataCompraObj = parseDataISO(dataCompra);
    if (!dataCompraObj) {
      setErro('Informe uma data de compra válida.');
      return;
    }

    let vencimentoFinal = dataCompra;
    if (!estaPaga) {
      if (!parseDataISO(vencimento)) {
        setErro('Informe uma data de vencimento válida para a conta em aberto.');
        return;
      }
      vencimentoFinal = vencimento;
    }

    setIsSaving(true);
    try {
      const agora = new Date();
      const agoraISO = agora.toISOString();
      const hoje = paraDataISO(agora);
      const dataEntradaISO = dataCompra === hoje ? agoraISO : dataCompraObj.toISOString();
      const totalArredondado = arredondar(valorTotalNum, 2);
      const precoUnitarioFinal = arredondar(valorTotalNum / quantidadeNum, 4);
      const atualizarCustoEfetivo = atualizarCusto && precoUnitarioFinal > 0;

      const batch = writeBatch(firestore);
      const entradaRef = doc(collection(firestore, 'entradas_mercadorias'));
      const criarConta = totalArredondado > 0;
      const contaRef = criarConta ? doc(collection(firestore, 'contas_a_pagar')) : null;
      const romaneioId = contaRef?.id ?? entradaRef.id;

      batch.set(entradaRef, {
        produtoNome: insumo.nome,
        fornecedorId,
        data: dataEntradaISO,
        quantidade: arredondar(quantidadeNum, 4),
        precoUnitario: precoUnitarioFinal,
        valorTotal: totalArredondado,
        estaPaga,
        romaneioId,
        insumoId: insumo.id,
        origem: ORIGEM_ESTOQUE_SEMANAL,
      });

      if (contaRef) {
        batch.set(contaRef, {
          fornecedorId,
          descricao: `Compra de estoque: ${insumo.nome}`,
          valor: totalArredondado,
          dataVencimento: vencimentoFinal,
          estaPaga,
          romaneioId,
        });
      }

      if (atualizarCustoEfetivo) {
        batch.update(doc(firestore, 'estoque_insumos', insumo.id), {
          custoUnitario: precoUnitarioFinal,
          atualizadoEm: agoraISO,
        });
      }

      await batch.commit();

      const partes = [
        `${formatarQuantidade(quantidadeNum, insumo.unidadeMedida)} de ${insumo.nome} adicionados ao estoque.`,
      ];
      if (contaRef) {
        partes.push(
          estaPaga
            ? `Conta de ${formatarMoeda(totalArredondado)} lançada como paga.`
            : `Conta de ${formatarMoeda(totalArredondado)} lançada em aberto (vence em ${formatarData(vencimentoFinal)}).`,
        );
      } else {
        partes.push('Sem conta a pagar (valor zero).');
      }
      if (atualizarCustoEfetivo) {
        partes.push(`Custo unitário atualizado para ${formatarMoeda(precoUnitarioFinal)}.`);
      }

      toast({
        title: 'Entrada lançada!',
        description: partes.join(' '),
      });
      onOpenChange(false);
    } catch (error) {
      console.error('Erro ao lançar entrada de estoque:', error);
      toast({
        variant: 'destructive',
        title: 'Erro ao lançar entrada',
        description: 'Não foi possível salvar a compra. Verifique a conexão e tente novamente.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const unidadeLabel = insumoSelecionado
    ? abreviacaoUnidade(insumoSelecionado.unidadeMedida)
    : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(novoEstado) => {
        if (!isSaving) onOpenChange(novoEstado);
      }}
    >
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PackagePlus className="h-5 w-5 text-primary" />
            Lançar entrada de estoque
          </DialogTitle>
          <DialogDescription>
            Registre uma compra de insumo. Ela entra no saldo do próximo período e é integrada ao
            contas a pagar.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="estoque-entrada-insumo">Item do estoque *</Label>
            <Select
              value={insumoId || undefined}
              onValueChange={(valor) => {
                setInsumoId(valor);
                if (erro) setErro(null);
              }}
            >
              <SelectTrigger id="estoque-entrada-insumo">
                <SelectValue placeholder="Selecione o item..." />
              </SelectTrigger>
              <SelectContent>
                {grupos.map((grupo) => (
                  <SelectGroup key={grupo.categoria}>
                    <SelectLabel>{grupo.categoria}</SelectLabel>
                    {grupo.insumos.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.nome}{' '}
                        <span className="text-muted-foreground">
                          · {abreviacaoUnidade(item.unidadeMedida)}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            {insumoSelecionado && (
              <p className="text-[11px] text-muted-foreground">
                {insumoSelecionado.categoria} · Unidade: {rotuloUnidade(insumoSelecionado.unidadeMedida, 1)}
                {insumoSelecionado.estoqueMinimo > 0
                  ? ` · Mínimo: ${formatarQuantidade(
                      insumoSelecionado.estoqueMinimo,
                      insumoSelecionado.unidadeMedida,
                    )}`
                  : ''}
                {visaoSelecionada
                  ? ` · Saldo atual estimado: ${formatarQuantidade(
                      visaoSelecionada.saldoAtual,
                      insumoSelecionado.unidadeMedida,
                    )}${visaoSelecionada.semContagem ? ' (sem contagem)' : ''}`
                  : ''}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="estoque-entrada-quantidade">Quantidade comprada *</Label>
              <div className="relative">
                <Input
                  id="estoque-entrada-quantidade"
                  value={quantidade}
                  onChange={(event) => {
                    setQuantidade(limparEntradaNumerica(event.target.value));
                    if (erro) setErro(null);
                  }}
                  inputMode="decimal"
                  placeholder="Ex.: 10"
                  autoComplete="off"
                  className={unidadeLabel ? 'pr-14' : undefined}
                />
                {unidadeLabel && (
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-muted-foreground">
                    {unidadeLabel}
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="estoque-entrada-valor">Valor total (R$)</Label>
              <Input
                id="estoque-entrada-valor"
                value={valorTotal}
                onChange={(event) => {
                  setValorTotal(limparEntradaNumerica(event.target.value));
                  if (erro) setErro(null);
                }}
                inputMode="decimal"
                placeholder="Opcional"
                autoComplete="off"
              />
              {precoUnitario != null && insumoSelecionado && (
                <p className="text-[11px] text-muted-foreground">
                  Custo unitário: {formatarMoeda(precoUnitario)} /{' '}
                  {abreviacaoUnidade(insumoSelecionado.unidadeMedida)}
                </p>
              )}
            </div>
          </div>

          {precoUnitario != null && insumoSelecionado && (
            <label
              htmlFor="estoque-entrada-atualizar-custo"
              className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border/70 bg-muted/20 p-3"
            >
              <Checkbox
                id="estoque-entrada-atualizar-custo"
                checked={atualizarCusto}
                onCheckedChange={(valor) => setAtualizarCusto(valor === true)}
                className="mt-0.5"
              />
              <span className="text-xs leading-relaxed">
                Atualizar o custo unitário de &quot;{insumoSelecionado.nome}&quot; para{' '}
                <strong className="text-foreground">{formatarMoeda(precoUnitario)}</strong> por{' '}
                {abreviacaoUnidade(insumoSelecionado.unidadeMedida)}
                <span className="block text-[11px] text-muted-foreground">
                  O novo custo passa a valer para o valor total em estoque.
                </span>
              </span>
            </label>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="estoque-entrada-fornecedor">Fornecedor</Label>
            <Select value={fornecedorId} onValueChange={setFornecedorId}>
              <SelectTrigger id="estoque-entrada-fornecedor">
                <SelectValue placeholder="Selecione o fornecedor..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SEM_FORNECEDOR_ID}>Sem fornecedor (Outros)</SelectItem>
                {opcoesFornecedor.map((fornecedor) => (
                  <SelectItem key={fornecedor.id} value={fornecedor.id}>
                    {fornecedor.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="estoque-entrada-data">Data da compra *</Label>
              <Input
                id="estoque-entrada-data"
                type="date"
                value={dataCompra}
                onChange={(event) => {
                  setDataCompra(event.target.value);
                  if (erro) setErro(null);
                }}
                className="[color-scheme:dark]"
              />
            </div>

            {!estaPaga && (
              <div className="space-y-1.5">
                <Label htmlFor="estoque-entrada-vencimento">Vencimento da conta *</Label>
                <Input
                  id="estoque-entrada-vencimento"
                  type="date"
                  value={vencimento}
                  onChange={(event) => {
                    setVencimento(event.target.value);
                    if (erro) setErro(null);
                  }}
                  className="[color-scheme:dark]"
                />
              </div>
            )}
          </div>

          {dataAntesDaUltimaContagem && ultimaContagem && insumoSelecionado && (
            <div className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>
                A data informada é anterior à última contagem de &quot;{insumoSelecionado.nome}&quot; (
                {formatarData(ultimaContagem.dataContagem)}). O lançamento entra no financeiro, mas não
                será somado às compras do próximo período.
              </span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 p-3">
            <div>
              <Label htmlFor="estoque-entrada-paga" className="cursor-pointer">
                Compra já paga
              </Label>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {estaPaga
                  ? 'A conta entra no financeiro como paga na data da compra.'
                  : 'A conta entra em aberto no Contas a Pagar, com o vencimento escolhido.'}
              </p>
            </div>
            <Switch
              id="estoque-entrada-paga"
              checked={estaPaga}
              onCheckedChange={(valor) => {
                setEstaPaga(valor);
                if (erro) setErro(null);
              }}
            />
          </div>

          <div className="flex gap-2 rounded-md border border-primary/25 bg-primary/5 p-2.5 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>
              {valorTotalNum == null ? (
                'Informe o valor total para gerar a conta a pagar.'
              ) : valorTotalNum > 0 ? (
                <>
                  Será criada uma conta a pagar de{' '}
                  <strong className="text-foreground">{formatarMoeda(valorTotalNum)}</strong>{' '}
                  {estaPaga
                    ? 'já marcada como paga'
                    : `em aberto, com vencimento em ${formatarData(vencimento)}`}
                  , além da entrada de mercadoria no valor de{' '}
                  {formatarMoeda(valorTotalNum)}.
                </>
              ) : (
                'Sem valor total, será lançada apenas a entrada de mercadoria no estoque — nenhuma conta a pagar será criada.'
              )}
            </span>
          </div>

          {erro && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive-foreground"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
              <span>{erro}</span>
            </div>
          )}

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSaving}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <PackagePlus className="mr-2 h-4 w-4" />
              )}
              Lançar entrada
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
