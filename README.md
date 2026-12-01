# Portal ASAP

Portal interno da **ASAP Assessoria Contábil**. Reúne as ferramentas do escritório por departamento, com um único login.

- **Página inicial:** os departamentos liberados para o usuário.
- **Departamento:** as ferramentas daquele departamento, em cartões (Disponível / Em breve).
- **Administração** (só administradores): cadastrar departamentos e ferramentas e definir quem acessa cada departamento.

Ferramentas já integradas:

- **Processos Societários** (`/societario/processos`): acompanhamento de abertura, alteração e baixa de CNPJ (tabelas `soc_processos` e `soc_parceiros`). Só quem tem acesso ao departamento Societário (ou é administrador) vê esses dados.
- **Anotações - Tarefas (Rascunho)** (`/societario/anotacoes`): cartões de lembrete das demandas societárias (ex.: "Alteração - Daniel e Castiele"), com o valor a cobrar de cada processo e o total pendente (tabela `soc_anotacoes`, migration `20261026000000_anotacoes_societario.sql`).
- **Reforma Tributária (IBS/CBS)** (`/fiscal/reforma-tributaria`): análise e planejamento tributário a partir dos relatórios fiscais (entradas, saídas e serviços) da matriz e das filiais — comparativo Simples Nacional (tradicional e híbrido), Lucro Presumido e Lucro Real, DRE por regime, transição da reforma ano a ano (2026–2033), ICMS/DIFAL, créditos, simulador de preço/markup e relatório em PDF ao cliente (tabelas `trib_*`). No cadastro, o CNPJ é consultado na base pública da Receita (BrasilAPI, com CNPJ.ws como alternativa) para preencher razão social, UF, município, CNAE, início de atividade e regime (Simples/MEI ou forma de tributação declarada). Só quem tem acesso ao departamento Fiscal (ou é administrador) vê esses dados. O motor de cálculo fica em `src/tributario/engine`, com a base legal de cada regra em `legislacao.ts` e testes (`npm test`).
- **Calculadora de CMV** (`/contabil/cmv`): CMV mensal por NCM pelo custo médio ponderado (CMV = estoque inicial + compras líquidas − estoque final), a partir do Registro de Entradas e do Registro de Saídas detalhados (Excel). A empresa vem da Base de Clientes; filiais (mesma raiz de CNPJ) são consolidadas na matriz. Filtros por CFOP (tratamento editável), fornecedor/cliente (ex.: Amazon) e nota de compra; devoluções de compra reduzem as compras e devoluções de venda voltam ao estoque. Os créditos seguem o regime: Simples sem crédito (tudo custo), Presumido tira o ICMS, Real tira ICMS/PIS/COFINS. Cada mês fica salvo (tabela `cmv_apuracoes`, migration `20261128000000_calculadora_cmv.sql`) com o movimento, os filtros e o resultado. O estoque inicial de cada mês é sempre o estoque final do mês anterior (só a primeira apuração aceita inventário manual): salvar, importar, excluir ou mover uma nota recalcula os meses seguintes em sequência, e um mês fechado trava os anteriores. Relatórios com vários meses são distribuídos mês a mês. Kits e vínculos ligam o produto vendido (ou o NCM inteiro) a um ou mais NCMs comprados, com a quantidade de cada componente; a aba lista os vendidos sem custo, com venda maior que o estoque ou com cara de kit. Uma NF de compra pode ser levada para outra competência (com desfazer). Produtos sem entrada prevista podem ser desconsiderados (saem do CMV e da receita da calculadora). Motor em `src/contabil/cmv/calculo.ts`, com testes.
- **Conciliação de Fornecedores** (`/contabil/conciliacao-fornecedores`): concilia a conta de fornecedores a pagar a partir do razão contábil (Excel .xlsx, .csv/.txt ou .xls salvo como HTML; aceita a conta sintética com uma subconta por fornecedor). Cada crédito vira uma nota (número da NF e fornecedor lidos do histórico ou do nome da subconta); os pagamentos (débitos) são vinculados à nota — à vista ou parcela a parcela — com conciliação automática por NF/fornecedor + valor e sugestões para conferir. Baixas sem pagamento pela conta (ex.: despesa paga no cartão PF do sócio, desconto, devolução, duplicidade) e débitos sem nota (adiantamento, juros, outra natureza) viram ajustes com o lançamento sugerido; notas e pagamentos aceitam anotações. Mostra, por mês, bimestre, trimestre, semestre ou ano, o saldo contábil, os ajustes a lançar, o **saldo que deve ficar na conta** (composição das notas em aberto por fornecedor) e a diferença a explicar, além da evolução do ano e exportação em Excel. Salvamento automático por empresa e conta (tabela `conc_fornecedores`, migration `20261130000000_conciliacao_fornecedores.sql`); empresa, período e aba ficam no endereço (F5 volta para a mesma tela). Novos razões podem ser importados depois: lançamentos repetidos são ignorados e a conciliação feita é mantida. Motor em `src/contabil/fornecedores/conciliacao.ts` e leitor do razão em `razao.ts`, com testes.
- **Relatório Gerencial** (`/contabil/relatorio-gerencial`): relatório para o cliente, em linguagem simples, a partir do **balancete** (base principal), da **DRE** e do **razão** importados (Excel, .csv ou .xls salvo como HTML; tipo e período reconhecidos pelo título). Vale para mês, bimestre, trimestre, semestre, ano ou datas livres: o resultado do período vem do balancete com exatamente esse período, da soma de balancetes/razões mensais ou, na falta deles, da DRE. As contas analíticas são classificadas automaticamente em grupos gerenciais pelo código e pelos nomes (com marcação das que vale conferir) e a classificação pode ser trocada por conta, salva por empresa. O PDF (A4 retrato, seções selecionáveis) traz capa, resumo em 1 minuto, DRE explicada com "de cada R$ 100 faturados", comparativos com o período anterior e o mesmo período do ano anterior, evolução mês a mês com gráficos, para onde foi o dinheiro (com os maiores lançamentos do razão), balanço simplificado, fluxo de caixa indireto simplificado, indicadores com semáforo e leitura em linguagem simples (liquidez, endividamento, margens, EBITDA, ROE, ROA, prazos e ciclo financeiro, folha, carga tributária), ponto de equilíbrio, impostos, clientes/estoques/fornecedores (integra a Calculadora de CMV e a Conciliação de Fornecedores), alertas com recomendações, anexos técnicos, conferência das fontes e glossário. Tabela `ger_relatorios` (migration `20261201000000_relatorio_gerencial.sql`). Motor em `src/contabil/gerencial/calculo.ts`, com testes.

Tecnologia: React + Vite + Tailwind (deploy na Vercel) e Supabase (banco, login e regras de acesso).

## Configuração

1. No Supabase (SQL Editor), rode as migrations da pasta `supabase/migrations` em ordem. A do portal é `20260925000000_portal.sql`: ela cria as tabelas `portal_*`, os departamentos iniciais e o atalho para Processos Societários. As da Reforma Tributária (`20260925020000_planejamento_tributario.sql` a `20260928000000_regime_fornecedor.sql`) criam as tabelas `trib_*` e dependem da do portal.
2. Torne-se administrador (só na primeira vez), trocando o e-mail:
   ```sql
   update public.portal_perfis set admin = true where email = 'seu-email@asapcont.com';
   ```
3. Em **Authentication → Users**, crie os usuários do escritório (e desative "Allow new users to sign up"). Cada usuário novo aparece em **Administração → Usuários e acessos** sem acesso a nada; lá você libera os departamentos.
4. Na Vercel, importe este repositório e defina as variáveis:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY` (chave pública/publishable)
5. Em Supabase → Authentication → URL Configuration, coloque a URL da Vercel como *Site URL* (para o link de "esqueci minha senha").

## Como adicionar uma ferramenta

- **Ferramenta em outro site:** em Administração → Ferramentas, cadastre com o link `https://...`. Ela abre em nova aba.
- **Ferramenta dentro do portal:** crie o componente, registre o caminho em `FERRAMENTAS_INTERNAS` (`src/portal/Portal.tsx`) e cadastre a ferramenta com esse mesmo caminho (ex.: `/contabil/conciliacao`).
- Enquanto estiver sendo feita, deixe a ferramenta como **Em breve**. Use **Oculto** para testar: só administradores a veem.

## Rodar localmente

```bash
cp .env.example .env   # preencha as variáveis
npm install
npm run dev
```
