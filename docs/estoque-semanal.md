# Controle de Estoque (Semanal)

Aba **Controle de Estoque (Semanal)** dentro de **Gestão Administrativa** (`/admin`). Serve para
controlar insumos e mercadorias com contagem física semanal, consumo automático, alerta de
desperdício/desvio, lista de compras sugerida e integração com o financeiro.

## Como usar

1. **Cadastrar itens (gradual, regra 80/20)** — botão **Novo Item**.
   - Comece pelos itens de maior custo ou giro: proteínas, arroz, feijão, óleo, embalagens de
     marmita/delivery e bebidas.
   - O formulário traz **sugestões rápidas** (nome, local, unidade e mínimo já preenchidos) que
     podem ser ajustadas antes de salvar.
   - Campos: Nome, Categoria/Local (`Despensa Seca`, `Freezers/Geladeiras`,
     `Embalagens/Delivery`, `Bebidas`), Unidade (`kg`, `pacote`, `caixa`, `unidade`), Estoque mínimo,
     Custo unitário (opcional) e Ordem na prateleira (opcional).
2. **Lançar entradas** — botão **Lançar Entrada** (ou o ícone de entrada em cada item).
   - Grava uma `EntradaMercadoria` em `entradas_mercadorias` e, quando o valor total é maior que
     zero, também uma conta em `contas_a_pagar` (com o mesmo `romaneioId`).
   - **Compra já paga** (padrão): conta criada como paga na data da compra. Desmarcado: conta em
     aberto com o vencimento escolhido.
   - Opcionalmente atualiza o custo unitário do item com o preço calculado (`valor / quantidade`).
   - Sem valor total, nenhuma conta é criada: apenas a entrada no estoque.
   - Fornecedor padrão: **Sem fornecedor (Outros)** (`extra_expenses_provider`).
3. **Fazer Contagem da Semana** — modo focado (tela cheia no celular):
   - Itens agrupados por local na ordem física (local → ordem na prateleira → nome).
   - Campo grande por item, com Enter/Próximo avançando para o próximo item.
   - Mostra a contagem anterior e as compras lançadas desde então, com prévia do consumo.
   - Campo opcional de **Perdas/descarte** por item e **Observações da semana**.
   - Rascunho preservado se fechar o modal sem finalizar; **Limpar** apaga os campos digitados.
   - Itens em branco ficam de fora do fechamento.
4. **Acompanhar** — cards de resumo (itens monitorados, itens em alerta, valor total em estoque),
   lista de compras sugerida (copiar ou abrir no WhatsApp) e últimas entradas.
5. **Histórico** — cada fechamento guarda data, saldos, compras do período, consumo, perdas e
   observações. Apenas a contagem mais recente pode ser **desfeita** (o documento é excluído; as
   entradas de compras são mantidas).

## Regras de cálculo

- **Consumo Real** = `(Saldo da Contagem Anterior + Compras desde a última contagem) − Contagem Atual`.
- **Consumo Ajustado** = `Consumo Real − Perdas/descartes`.
- **Primeira contagem** do item: registra apenas o saldo inicial (`contagemInicial: true`); o
  consumo fica nulo e passa a ser calculado na contagem seguinte.
- **Compras desde a última contagem**: entradas do item com `data` posterior ao `criadoEm` do
  fechamento anterior (e até o momento do fechamento atual). Entradas com `insumoId` casam pelo
  id; entradas antigas de `entradas_mercadorias` (sem `insumoId`) casam pelo nome normalizado
  desde que lançadas após o cadastro do item. Entradas com `origem = 'estoque_semanal'` nunca
  casam por nome.
- **Data da compra**: se for hoje, a entrada recebe o horário atual; datas passadas/futuras ficam
  ao meio-dia local. Compras com data anterior à última contagem do item entram no financeiro,
  mas não são somadas ao próximo período (o modal avisa).
- **Saldo atual estimado** = última contagem do item + entradas lançadas depois dela. Itens nunca
  contados partem de zero e somam as entradas desde o cadastro.
- **Abaixo do mínimo** quando `saldo atual < estoque mínimo` (comparação estrita). A quantidade
  sugerida na lista de compras é `estoque mínimo − saldo atual`.
- **Alerta de desperdício/desvio**: o fechamento mais recente é comparado, item a item, com a
  média de consumo das semanas anteriores (ignorando contagens iniciais). Dispara quando o
  consumo atual é mais de 30% acima da média (ou quando a média histórica é zero com pelo menos
  duas semanas anteriores e o consumo atual é maior que zero).
- **Valor em estoque** = `saldo atual × custo unitário` (somente itens com custo cadastrado).

## Firestore

| Coleção | Conteúdo |
| --- | --- |
| `estoque_insumos/{insumoId}` | Itens monitorados: nome, categoria/local, unidade, estoque mínimo, custo unitário, ordem física, ativo, `criadoEm`, `atualizadoEm`. |
| `estoque_fechamentos/{fechamentoId}` | Fechamentos semanais: `dataContagem`, `criadoEm`, `criadoPor`, `observacoes`, `itens[]` (snapshot) e `totais`. |
| `entradas_mercadorias` | Reaproveitada para compras do estoque (`insumoId`, `origem: 'estoque_semanal'`, `romaneioId`) e mantém as entradas já existentes. |
| `contas_a_pagar` | Conta gerada automaticamente para compras com valor > 0, vinculada pelo mesmo `romaneioId`. |

Não são necessários índices compostos: as consultas usam apenas `orderBy` em um campo
(`estoque_insumos.nome`, `estoque_fechamentos.criadoEm`, `entradas_mercadorias.data`,
`fornecedores.nome`).

### Sincronização financeira

Ao marcar/desmarcar uma conta como paga em **Contas a Pagar**, o painel atualiza em lote a conta e
todas as `entradas_mercadorias` com o mesmo `romaneioId` (`estaPaga`), mantendo o fechamento de
caixa e o histórico financeiro consistentes. O formulário **Lançar Entrada** grava entrada +
conta (+ custo unitário, se aplicável) em um único `writeBatch`.

## Arquivos

- `src/types/index.ts` — tipos `InsumoEstoque`, `ItemFechamentoEstoque`, `TotaisFechamentoEstoque`,
  `FechamentoEstoque`, `CategoriaEstoque`, `UnidadeMedida` e extensão de `EntradaMercadoria`.
- `src/lib/estoque.ts` — regras de negócio puras, formatação, listas e alertas.
- `src/components/admin/estoque-semanal-panel.tsx` — painel principal.
- `src/components/admin/estoque-item-dialog.tsx` — cadastro/edição de item.
- `src/components/admin/estoque-entrada-dialog.tsx` — lançamento de entrada + conta a pagar.
- `src/components/admin/estoque-contagem-dialog.tsx` — modo de contagem semanal.
- `src/app/admin/page.tsx` — aba "Controle de Estoque (Semanal)".
- `src/components/admin/contas-a-pagar-panel.tsx` — sincronização de `estaPaga` por `romaneioId`.
