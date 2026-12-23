'use client';

import { useEffect, useState } from 'react';
import { addDoc, collection, doc, updateDoc } from 'firebase/firestore';
import { useFirestore } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import type { CategoriaEstoque, InsumoEstoque, UnidadeMedida } from '@/types';
import {
  CATEGORIAS_ESTOQUE,
  SUGESTOES_INSUMOS,
  UNIDADES_MEDIDA,
  arredondar,
  limparEntradaNumerica,
  nomesEquivalentes,
  parseNumeroBR,
} from '@/lib/estoque';
import { cn } from '@/lib/utils';

import { Button } from '@/components/ui/button';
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
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AlertCircle, Info, Loader2, Save, Sparkles } from 'lucide-react';

interface EstoqueItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Quando informado, o formulário entra em modo de edição. */
  insumoEmEdicao: InsumoEstoque | null;
  insumosExistentes: InsumoEstoque[];
  /** Indica se o item editado já aparece em algum fechamento semanal. */
  temHistorico: boolean;
}

export default function EstoqueItemDialog({
  open,
  onOpenChange,
  insumoEmEdicao,
  insumosExistentes,
  temHistorico,
}: EstoqueItemDialogProps) {
  const firestore = useFirestore();
  const { toast } = useToast();

  const [nome, setNome] = useState('');
  const [categoria, setCategoria] = useState<CategoriaEstoque>('Despensa Seca');
  const [unidadeMedida, setUnidadeMedida] = useState<UnidadeMedida>('kg');
  const [estoqueMinimo, setEstoqueMinimo] = useState('0');
  const [custoUnitario, setCustoUnitario] = useState('');
  const [ordemFisica, setOrdemFisica] = useState('');
  const [sugestaoAplicada, setSugestaoAplicada] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErro(null);
    setSugestaoAplicada(null);
    setIsSaving(false);

    if (insumoEmEdicao) {
      setNome(insumoEmEdicao.nome ?? '');
      setCategoria(insumoEmEdicao.categoria ?? 'Despensa Seca');
      setUnidadeMedida(insumoEmEdicao.unidadeMedida ?? 'kg');
      setEstoqueMinimo(
        insumoEmEdicao.estoqueMinimo != null ? String(insumoEmEdicao.estoqueMinimo).replace('.', ',') : '0',
      );
      setCustoUnitario(
        insumoEmEdicao.custoUnitario != null && Number(insumoEmEdicao.custoUnitario) > 0
          ? String(insumoEmEdicao.custoUnitario).replace('.', ',')
          : '',
      );
      setOrdemFisica(insumoEmEdicao.ordemFisica != null ? String(insumoEmEdicao.ordemFisica) : '');
    } else {
      setNome('');
      setCategoria('Despensa Seca');
      setUnidadeMedida('kg');
      setEstoqueMinimo('0');
      setCustoUnitario('');
      setOrdemFisica('');
    }
  }, [open, insumoEmEdicao]);

  const aplicarSugestao = (sugestao: (typeof SUGESTOES_INSUMOS)[number]) => {
    setNome(sugestao.nome);
    setCategoria(sugestao.categoria);
    setUnidadeMedida(sugestao.unidadeMedida);
    setEstoqueMinimo(String(sugestao.estoqueMinimo));
    setSugestaoAplicada(sugestao.nome);
    setErro(null);
  };

  const handleSalvar = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!firestore || isSaving) return;

    const nomeLimpo = nome.trim().replace(/\s+/g, ' ');
    if (!nomeLimpo) {
      setErro('Informe o nome do item.');
      return;
    }

    const duplicado = insumosExistentes.find(
      (item) =>
        item.id !== insumoEmEdicao?.id &&
        item.ativo !== false &&
        nomesEquivalentes(item.nome, nomeLimpo),
    );
    if (duplicado) {
      setErro(`Já existe um item monitorado com o nome "${duplicado.nome}".`);
      return;
    }

    const minimo = parseNumeroBR(estoqueMinimo.trim() === '' ? '0' : estoqueMinimo);
    if (minimo == null || minimo < 0) {
      setErro('Estoque mínimo inválido. Informe um número maior ou igual a zero.');
      return;
    }

    let custo: number | null = null;
    if (custoUnitario.trim() !== '') {
      const valorCusto = parseNumeroBR(custoUnitario);
      if (valorCusto == null || valorCusto < 0) {
        setErro('Custo unitário inválido. Deixe em branco ou informe um valor maior ou igual a zero.');
        return;
      }
      custo = valorCusto > 0 ? arredondar(valorCusto, 4) : null;
    }

    let ordem: number | null = null;
    if (ordemFisica.trim() !== '') {
      const valorOrdem = parseNumeroBR(ordemFisica);
      if (valorOrdem == null || valorOrdem < 0 || !Number.isInteger(valorOrdem)) {
        setErro('Ordem física inválida. Use um número inteiro (1, 2, 3...).');
        return;
      }
      ordem = valorOrdem;
    }

    setIsSaving(true);
    try {
      const agora = new Date().toISOString();
      const dados = {
        nome: nomeLimpo,
        categoria,
        unidadeMedida,
        estoqueMinimo: arredondar(minimo, 4),
        custoUnitario: custo,
        ordemFisica: ordem,
        atualizadoEm: agora,
      };

      if (insumoEmEdicao) {
        await updateDoc(doc(firestore, 'estoque_insumos', insumoEmEdicao.id), dados);
        toast({
          title: 'Item atualizado',
          description: `"${nomeLimpo}" foi atualizado no controle de estoque.`,
        });
      } else {
        await addDoc(collection(firestore, 'estoque_insumos'), {
          ...dados,
          ativo: true,
          criadoEm: agora,
        });
        toast({
          title: 'Item cadastrado',
          description: `"${nomeLimpo}" agora faz parte do controle semanal.`,
        });
      }
      onOpenChange(false);
    } catch (error) {
      console.error('Erro ao salvar item do estoque:', error);
      toast({
        variant: 'destructive',
        title: 'Erro ao salvar',
        description: 'Não foi possível salvar o item. Verifique a conexão e tente novamente.',
      });
    } finally {
      setIsSaving(false);
    }
  };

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
            <Sparkles className="h-5 w-5 text-primary" />
            {insumoEmEdicao ? 'Editar item do estoque' : 'Novo item do estoque'}
          </DialogTitle>
          <DialogDescription>
            {insumoEmEdicao
              ? 'Ajuste os dados do item. O histórico de fechamentos já salvos é mantido.'
              : 'Cadastre aos poucos: comece pelos itens de maior custo ou giro (regra 80/20).'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSalvar} className="space-y-4">
          {!insumoEmEdicao && (
            <div className="space-y-2 rounded-lg border border-primary/20 bg-primary/5 p-3">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-semibold uppercase tracking-wide text-primary">
                  Sugestões rápidas 80/20
                </Label>
                <span className="text-[11px] text-muted-foreground">toque para preencher</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SUGESTOES_INSUMOS.map((sugestao) => {
                  const ativa = sugestaoAplicada === sugestao.nome;
                  return (
                    <button
                      key={sugestao.nome}
                      type="button"
                      onClick={() => aplicarSugestao(sugestao)}
                      title={`${sugestao.categoria} · ${sugestao.unidadeMedida}`}
                      className={cn(
                        'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        ativa
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-background/60 text-muted-foreground hover:border-primary/50 hover:bg-primary/10 hover:text-foreground',
                      )}
                    >
                      {sugestao.nome}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Os valores são só um ponto de partida. Ajuste o mínimo e o custo antes de salvar.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="estoque-item-nome">Nome do item *</Label>
            <Input
              id="estoque-item-nome"
              value={nome}
              onChange={(event) => {
                const valor = event.target.value;
                setNome(valor);
                if (sugestaoAplicada && !nomesEquivalentes(valor, sugestaoAplicada)) {
                  setSugestaoAplicada(null);
                }
                if (erro) setErro(null);
              }}
              placeholder="Ex.: Frango, Arroz, Embalagem de marmita"
              maxLength={80}
              autoComplete="off"
              autoFocus={!insumoEmEdicao}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="estoque-item-categoria">Categoria / Local de armazenamento *</Label>
            <Select value={categoria} onValueChange={(valor) => setCategoria(valor as CategoriaEstoque)}>
              <SelectTrigger id="estoque-item-categoria">
                <SelectValue placeholder="Selecione o local" />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIAS_ESTOQUE.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              {CATEGORIAS_ESTOQUE.find((c) => c.id === categoria)?.descricao}. A contagem segue esta ordem física.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="estoque-item-unidade">Unidade de medida *</Label>
              <Select
                value={unidadeMedida}
                onValueChange={(valor) => setUnidadeMedida(valor as UnidadeMedida)}
              >
                <SelectTrigger id="estoque-item-unidade">
                  <SelectValue placeholder="Unidade" />
                </SelectTrigger>
                <SelectContent>
                  {UNIDADES_MEDIDA.map((unidade) => (
                    <SelectItem key={unidade.id} value={unidade.id}>
                      {unidade.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="estoque-item-minimo">Estoque mínimo *</Label>
              <Input
                id="estoque-item-minimo"
                value={estoqueMinimo}
                onChange={(event) => {
                  setEstoqueMinimo(limparEntradaNumerica(event.target.value));
                  if (erro) setErro(null);
                }}
                inputMode="decimal"
                placeholder="Ex.: 5"
                autoComplete="off"
              />
              <p className="text-[11px] text-muted-foreground">Abaixo disso entra na lista de compras.</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="estoque-item-custo">Custo unitário (R$)</Label>
              <Input
                id="estoque-item-custo"
                value={custoUnitario}
                onChange={(event) => {
                  setCustoUnitario(limparEntradaNumerica(event.target.value));
                  if (erro) setErro(null);
                }}
                inputMode="decimal"
                placeholder="Opcional"
                autoComplete="off"
              />
              <p className="text-[11px] text-muted-foreground">Opcional. Calcula o valor parado em estoque.</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="estoque-item-ordem">Ordem na prateleira</Label>
              <Input
                id="estoque-item-ordem"
                value={ordemFisica}
                onChange={(event) => {
                  setOrdemFisica(limparEntradaNumerica(event.target.value));
                  if (erro) setErro(null);
                }}
                inputMode="numeric"
                placeholder="Opcional (1, 2, 3...)"
                autoComplete="off"
              />
              <p className="text-[11px] text-muted-foreground">Ordena a contagem dentro do local.</p>
            </div>
          </div>

          {insumoEmEdicao && temHistorico && (
            <div className="flex gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Este item já tem histórico de contagens. Alterar a unidade de medida pode distorcer a
                comparação do consumo entre as semanas.
              </span>
            </div>
          )}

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
              {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              {insumoEmEdicao ? 'Salvar alterações' : 'Cadastrar item'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
