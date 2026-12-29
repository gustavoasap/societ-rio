# Hub Lamartine

Hub pessoal do Gustavo: um início com **módulos** para organizar a vida pessoal (como o Portal ASAP, só que pessoal). O primeiro módulo é o **Assistente financeiro** (finanças, metas e objetivos), que fica em `/financeiro`; os endereços antigos (`/plano`, `/cartoes`...) redirecionam para lá. O segundo é o **Impressão 3D** (`/impressao3d`). Tarefas, agenda, saúde e notas aparecem no início como “em breve”. Segue os mesmos moldes do Portal ASAP: React + Vite + Tailwind, com deploy na Vercel e banco no Supabase. As cores são o azul e o branco do Cruzeiro. Funciona no computador e no celular, e pode ser instalado como app na tela inicial.

É um projeto separado do Portal ASAP: tem seu próprio `package.json`, build e deploy. Por enquanto só está guardado na mesma pasta do repositório.

## O que tem

| Tela | Para quê |
|---|---|
| **Meu plano** | Renda mensal, custo de vida, **renda mínima** (só gastos essenciais) e renda ideal; **quanto separar todo mês** (reserva de emergência até completar, investimentos pelo % escolhido, provisão das despesas anuais e metas como viagem); reserva de emergência de 3 a 12 meses; divisão 50/30/20; custo de vida por categoria; **projeção dos próximos 12 meses** com patrimônio. |
| **Resumo** | **Quanto ainda posso gastar este mês** (renda − o que já foi gasto − o que deve ser separado, com valor por dia), patrimônio, receitas/despesas/resultado do mês (só o que é seu), despesas por classificação (fixa/variável/eventual), próximas faturas, quanto terceiros te devem, contas a pagar, metas e objetivos. |
| **Dashboard** | 6 ou 12 meses, ou o ano: receita e despesa média, taxa de poupança, % da receita comprometida com custo fixo, gráfico mês a mês, composição fixo × variável × eventual, maiores categorias, faturas futuras e terceiros. |
| **DRE** | DRE pessoal por competência: receitas (fixas, variáveis, eventuais) − custos fixos − custos variáveis − despesas eventuais = resultado. No computador mostra o ano mês a mês com total, média e AV%; no celular, um mês por vez comparado ao anterior. Exporta CSV para o Excel. Os gastos de terceiros ficam fora do resultado. |
| **Lançamentos** | Extrato do mês com filtros (tipo, conta, categoria, classificação, responsável, situação). Um lançamento pode ser único, **parcelado a partir da parcela atual** (ex.: 4 de 10, e os meses seguintes entram sozinhos) ou **todo mês** (recorrente). |
| **Fixos e salário** | Cadastro das recorrências (salário, pró-labore, aluguel, escola, assinaturas) com frequência mensal, bimestral, trimestral, semestral ou **anual** (IPVA, IPTU, seguro, anuidade), em dia fixo ou N-ésimo dia útil. O app lança cada mês sozinho, sempre até o mês seguinte. Mostra o mês planejado: receitas fixas − custos fixos − variáveis previstos = sobra. |
| **Cartões** | Cartão com limite e dias de fechamento/vencimento. Fatura mês a mês (compra no dia do fechamento ou depois vai para a próxima), quem gastou o quê, parcelas futuras e o botão “Pagar fatura”. |
| **A receber de terceiros** | Despesas lançadas em nome de outra pessoa (responsável), com o botão “fulano me pagou”. |
| **Contas / Orçamento / Metas / Objetivos / Ajustes** | Contas bancárias, limite por categoria, metas com aporte mensal sugerido, objetivos de vida com etapas, categorias (com classificação) e pessoas. |

## Módulo Impressão 3D (`/impressao3d`)

Painel de gestão das impressões 3D: quanto foi investido, quanto já voltou, estoque a custo médio, custo de cada peça, precificação e DRE.

| Tela | Para quê |
|---|---|
| **Painel** | % do investimento que já voltou (com projeção de quando a operação se paga), vendas/lucro/peças do mês, estoque, alertas (filamento acabando, consumo sem compra, modelo “só uso pessoal” sendo vendido) e primeiros passos. |
| **Projetos** | Foto (reduzida no celular), arquivos STL/3MF/STEP (bucket privado `i3d`), organizados em **pastas** (com pastas dentro de pastas, cor, foto ou ícone buscado pelo nome e guardado para reutilizar; selecionar/arrastar para mover; a busca procura em todas), projetos **de montar** com partes (cada parte com arquivo, cores/gramas, tempo, quantas saem por mesa e quantas o produto leva; a impressão de uma parte vai para o estoque de partes e o produto é montado, com o custo das partes, quando há todas), **quantas cores** e os gramas de cada uma (o filamento de cada cor pode ficar para a hora da impressão; o custo estimado usa o custo médio do filamento em estoque), total em gramas, tempo, peças por mesa, acabamento, preço, link e licença do modelo. Um **3MF fatiado** (Bambu Studio/Orca: “Exportar arquivo de placa fatiada”) preenche sozinho cores, gramas, tempo e a miniatura. |
| **Kits** | Na tela Projetos, aba Kits: junta dois ou mais projetos (com quantidade) num produto vendido junto, com foto e preço próprios. Cada projeto continua sendo vendido sozinho. Vender um kit baixa as peças de cada componente do estoque; o custo do kit é a soma delas. Aparece na venda, na precificação e na DRE por produto. |
| **Impressões** | Produção: projeto × nº de mesas. O **tipo da impressão** é cadastrável (Cadastros › Tipos, ou “+ Novo tipo” no próprio registro): vêm prontos *Para vender*, *Falhou*, *Teste / descarte*, *Uso próprio* e *Presente*, e você cria outros dizendo se as peças vão ser vendidas e, se não, se o filamento conta como custo na DRE. Todas baixam o filamento do estoque pelo custo médio; as que não vendem e contam como custo entram na DRE com o nome do tipo, e as marcadas para não contabilizar aparecem só como informação, fora do resultado. Sem venda, o projeto é opcional. |
| **Estoque** | Saldo, custo médio ponderado e valor de cada material; ficha de estoque (kardex) por material; peças prontas a custo; **custo das mercadorias impressas** por período. |
| **Compras** | Materiais (vários itens por pedido, fornecedor, data, frete e desconto rateados no custo) e equipamentos (impressora com potência e vida útil para energia e depreciação). |
| **Vendas** | Avulsa ou marketplace (comissão, tarifa fixa, anúncios e imposto sugeridos pelo canal), frete cobrado/pago, desconto. CMV pelo custo médio das peças prontas. |
| **Despesas** | Anúncios, taxas, embalagens… com tipos livres. |
| **Relatórios** | DRE gerencial, por produto, por venda, por mês (gráfico) e **retorno do investimento** (caixa acumulado mês a mês). Tudo exporta CSV para o Excel. |
| **Precificação** | Filamento (custo médio) + reserva de falhas + energia + depreciação + mão de obra + embalagem; preço = custos ÷ (1 − taxas − margem); compara canais e grava o preço no projeto. |
| **Cadastros** | Materiais (cor livre ou de uma paleta, marca escolhida da lista), fornecedores, canais de venda, tipos de impressão, de filamento e de despesa, **marcas** (renomear atualiza os materiais), parâmetros de custo. |

Banco: migrations `20261229100000_impressao3d.sql` , `20261229110000_impressao3d_kits.sql` , `20261229120000_impressao3d_consumo_interno.sql` , `20261229130000_impressao3d_tipos_impressao.sql` , `20261229140000_impressao3d_marcas.sql`, `20261229150000_impressao3d_cores_projeto.sql`, `20261229160000_impressao3d_pastas.sql`, `20261229170000_impressao3d_ordem_impressoes.sql`, `20261229180000_impressao3d_pastas_aparencia.sql` e `20261229190000_impressao3d_partes.sql` (tabelas `i3d_*`, mesma regra de acesso do dono, bucket privado `i3d`). Os custos são calculados no app (`src/lib/i3d/calculos.ts`, com testes): nada fica congelado no banco, então corrigir uma compra antiga recalcula tudo.

## Banco de dados (Supabase “Gustavo - Pessoal”)

As migrations da pasta `supabase/migrations` são aplicadas no projeto em ordem (`20260928100000_assistente_pessoal.sql`, `20260929100000_cartao_recorrencias_dre.sql` e `20261001100000_plano_financeiro.sql`). Elas criam as tabelas com prefixo `pes_`, para não se misturar com as outras tabelas que já existem nesse projeto:

- `pes_contas`, `pes_categorias`, `pes_lancamentos` (e a view `pes_saldos`)
- `pes_metas`, `pes_meta_aportes`
- `pes_objetivos`, `pes_etapas`
- `pes_pessoas` (responsáveis pelos gastos) e `pes_recorrencias` (salário e custos fixos; a função `pes_gerar_recorrencias` lança os meses)
- `pes_config`: meses de reserva e % da renda para guardar
- `pes_dono`: guarda quem é o dono

**Só você tem acesso.** O primeiro usuário que entra no app vira o dono (função `pes_reivindicar`). Toda tabela tem RLS que só libera para o dono (`pes_eh_dono()`). Se outra pessoa conseguir criar um login, ela vê a tela “Acesso restrito” e o banco não entrega nada.

## Configuração (uma vez só)

1. **Crie seu usuário:** Supabase → projeto *Gustavo - Pessoal* → Authentication → Users → *Add user* → *Create new user* (e-mail e senha; marque *Auto Confirm User*).
2. **Feche o cadastro:** Authentication → Sign In / Providers → desative *Allow new users to sign up*.
3. **Publique na Vercel:** *Add New → Project* → importe este repositório e:
   - **Root Directory:** `hub-lamartine`
   - **Environment Variables:**
     - `VITE_SUPABASE_URL` = `https://noulvncyoifizmtcklhw.supabase.co`
     - `VITE_SUPABASE_ANON_KEY` = a chave *publishable* do projeto (está em `.env.example`)
4. **Link de “esqueci minha senha”:** Supabase → Authentication → URL Configuration → coloque a URL da Vercel como *Site URL*.
5. Entre no app com o usuário do passo 1. **Faça isso antes de qualquer outra pessoa**, porque esse primeiro login vira o dono.

## Rodar localmente

```bash
cd hub-lamartine
cp .env.example .env
npm install
npm run dev
npm test      # testes dos cálculos (parcelas, metas, resumo do mês, datas)
```

## Visual (design system)

Proposta A, “corporativo sofisticado”: fonte Geist, neutros grafite, azul Cruzeiro como cor de identidade,
modo claro, escuro ou automático (Ajustes → Aparência), menu lateral recolhível e busca `⌘K` / `Ctrl+K` / `/`.

- Cores e tokens: `src/index.css` (`@theme` + `html.escuro`, que troca as escalas no modo escuro).
- Estrutura comum das telas (menu, topo, barra inferior, busca): `src/components/Casca.tsx`.
- Tema: `src/lib/tema.ts`.

### Versão antes do redesign

Para voltar ao visual anterior (gradientes azuis, sem modo escuro):

- **Código:** commit `4dd0283` do branch `claude/cnpj-process-manager-t4zpph`.
- **Publicação na Vercel:** `dpl_6bk1LaPPPm3wYMP8qBAaGeFRnUNP` (Instant Rollback ou Promote to Production).

## Versão anterior (Assistente Pessoal)

Antes de virar o Hub Lamartine (16/12/2026), o app se chamava **Assistente Pessoal** e ficava na pasta `assistente-pessoal`.
Para voltar a ele:

- **Código:** commit `367a5b9` do branch `claude/cnpj-process-manager-t4zpph` (a pasta `assistente-pessoal` desse commit).
- **Publicação na Vercel:** `dpl_7pcVjvnTzqMj2n6Hsj48cYQgapaA` — em Vercel → projeto → Deployments, abrir essa publicação e usar *Instant Rollback* (ou *Promote to Production*).
