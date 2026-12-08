import { describe, expect, it } from 'vitest'
import { extrairSocios } from './contratoSocial'
import { deProcesso, mesclarSocios, separarEnderecoSocio } from './socios'

const CONTRATO = `INSTRUMENTO PARTICULAR DE CONSTITUIÇÃO DE SOCIEDADE EMPRESÁRIA LIMITADA
MINUSCOLI & FREITAS LTDA
GUILHERME MINUSCOLI, brasileiro, solteiro, nascido em 03/01/1980, empresário, portador da Cédula de Identidade RG nº 1234567890, expedida pela SSP/RS, inscrito no CPF sob o nº 957.568.170-34, residente e domiciliado na Rua Saldanha da Gama, nº 605, Apto 302, Bairro Harmonia, Canoas/RS, CEP 92310-630; e
MARIA DA SILVA FREITAS, brasileira, casada sob o regime de comunhão parcial de bens, empresária, portadora da CNH nº 01234567890 DETRAN/SP, inscrita no CPF/MF sob nº 529.982.247-25, residente e domiciliada na Avenida Paulista, 1000, Bela Vista, São Paulo - SP, CEP: 01310- 100;
resolvem constituir uma sociedade empresária limitada, mediante as seguintes cláusulas:
CLÁUSULA PRIMEIRA - A sociedade girará sob o nome empresarial MINUSCOLI & FREITAS LTDA. Administrador: GUILHERME MINUSCOLI, CPF 957.568.170-34.`

describe('contrato social', () => {
  it('extrai nome, CPF, documento e endereço de cada sócio', () => {
    const s = extrairSocios(CONTRATO)
    expect(s).toHaveLength(2)
    expect(s[0]).toMatchObject({
      nome: 'GUILHERME MINUSCOLI',
      cpf: '957.568.170-34',
      doc_tipo: 'RG',
      doc_numero: '1234567890',
      doc_orgao: 'SSP/RS',
      rua: 'Rua Saldanha da Gama',
      numero: '605',
      complemento: 'Apto 302',
      bairro: 'Harmonia',
      cidade: 'Canoas',
      uf: 'RS',
      cep: '92310-630',
    })
    expect(s[1]).toMatchObject({
      nome: 'MARIA DA SILVA FREITAS',
      cpf: '529.982.247-25',
      doc_tipo: 'CNH',
      doc_numero: '01234567890',
      doc_orgao: 'DETRAN/SP',
      rua: 'Avenida Paulista',
      numero: '1000',
      bairro: 'Bela Vista',
      cidade: 'São Paulo',
      uf: 'SP',
      cep: '01310-100',
    })
  })

  it('lê outro formato (RG com dígito, órgão expedidor, endereço com traços)', () => {
    const t = `ALTERAÇÃO CONTRATUAL Nº 3 DA SOCIEDADE ABC COMERCIO LTDA
JOÃO PEDRO DE OLIVEIRA SANTOS, nacionalidade brasileira, divorciado, comerciante, portador da carteira de identidade n° 12.345.678-9, órgão
expedidor SSP/SP, CPF nº 390.533.447-05, residente e domiciliado à Rua das Flores, 45 - Casa 2 - Jardim América - Ribeirão Preto/SP - CEP 14020-260, e ANA BEATRIZ COSTA, brasileira, solteira, empresária, RG 22.333.444-5 SSP-SP, CPF 452.178.966-80, residente na Alameda Santos, nº 200, apto 11, Cerqueira César, São Paulo/SP, CEP 01418-000. Únicos sócios.`
    const s = extrairSocios(t)
    expect(s.map((x) => x.nome)).toEqual(['JOÃO PEDRO DE OLIVEIRA SANTOS', 'ANA BEATRIZ COSTA'])
    expect(s[0]).toMatchObject({
      doc_numero: '12.345.678-9',
      doc_orgao: 'SSP/SP',
      rua: 'Rua das Flores',
      numero: '45',
      complemento: 'Casa 2',
      bairro: 'Jardim América',
      cidade: 'Ribeirão Preto',
      uf: 'SP',
      cep: '14020-260',
    })
    expect(s[1]).toMatchObject({
      doc_numero: '22.333.444-5',
      doc_orgao: 'SSP/SP',
      rua: 'Alameda Santos',
      numero: '200',
      complemento: 'apto 11',
      bairro: 'Cerqueira César',
      cidade: 'São Paulo',
    })
  })

  it('ignora números que não são CPF válido', () => {
    expect(extrairSocios('FULANO DE TAL, brasileiro, inscrito no CPF sob nº 111.111.111-11')).toHaveLength(0)
  })
})

describe('sócios', () => {
  it('separa o endereço em uma linha', () => {
    expect(separarEnderecoSocio('Rua Saldanha da Gama, Harmonia, Canoas/RS')).toMatchObject({
      rua: 'Rua Saldanha da Gama',
      bairro: 'Harmonia',
      cidade: 'Canoas',
      uf: 'RS',
    })
  })

  it('converte o sócio do processo societário', () => {
    const s = deProcesso({
      nome: 'Guilherme Minuscoli',
      cpf: '95756817034',
      endereco: 'Rua Saldanha da Gama, Harmonia, Canoas/RS',
      numero: '605',
      cep: '92310630',
      rg: '123',
      rg_orgao_emissor: 'SSP/RS',
      cor_raca: 'Branca',
    })
    expect(s).toMatchObject({
      nome: 'GUILHERME MINUSCOLI',
      cpf: '957.568.170-34',
      cep: '92310-630',
      rua: 'Rua Saldanha da Gama',
      numero: '605',
      bairro: 'Harmonia',
      cidade: 'Canoas',
      uf: 'RS',
      doc_tipo: 'RG',
      doc_numero: '123',
      doc_orgao: 'SSP/RS',
      cor_raca: 'Branca',
    })
  })

  it('completa só os campos vazios ao mesclar', () => {
    const r = mesclarSocios(
      [{ nome: 'GUILHERME MINUSCOLI', cpf: '', qualificacao: 'Sócio-Administrador', cor_raca: 'Parda' }],
      [
        { nome: 'GUILHERME MINUSCOLI', cpf: '957.568.170-34', qualificacao: 'Sócio', cor_raca: 'Branca' },
        { nome: 'OUTRO SOCIO', cpf: '', qualificacao: null },
      ],
    )
    expect(r).toHaveLength(2)
    expect(r[0]).toMatchObject({ cpf: '957.568.170-34', qualificacao: 'Sócio-Administrador', cor_raca: 'Parda' })
  })
})

describe('contrato social — robustez', () => {
  it('lê três sócios (inclusive sócia casada e sócio com CNH)', () => {
    const t = `CONTRATO SOCIAL DA SOCIEDADE TRIO COMERCIO LTDA
ANA PAULA DE SOUZA, brasileira, casada, empresária, RG nº 12.345.678-9 SSP/SP, CPF nº 529.982.247-25, residente na Rua A, 10, Centro, São Paulo/SP, CEP 01001-000;
BRUNO DOS SANTOS, brasileiro, solteiro, comerciante, CNH nº 01234567890 DETRAN/SP, CPF nº 390.533.447-05, residente na Rua B, 20, Centro, São Paulo/SP, CEP 01002-000; e
CARLOS EDUARDO LIMA, brasileiro, divorciado, empresário, RG nº 22.333.444-5 SSP/SP, CPF nº 957.568.170-34, residente na Rua C, 30, Centro, São Paulo/SP, CEP 01003-000;
resolvem constituir a sociedade. CLÁUSULA PRIMEIRA - ...`
    const s = extrairSocios(t)
    expect(s.map((x) => [x.nome, x.cpf])).toEqual([
      ['ANA PAULA DE SOUZA', '529.982.247-25'],
      ['BRUNO DOS SANTOS', '390.533.447-05'],
      ['CARLOS EDUARDO LIMA', '957.568.170-34'],
    ])
    expect(s[1]).toMatchObject({ doc_tipo: 'CNH', rua: 'Rua B', numero: '20', cep: '01002-000' })
  })

  it('não trava em textos longos sem vírgula (carimbos de contrato autenticado)', () => {
    const palavras = 'de da do sociedade junta comercial certifico registro autenticacao cartorio selo firma residente rua cpf'.split(' ')
    const longo = (up: boolean) =>
      Array.from({ length: 8000 }, (_, i) => palavras[(i * 7919) % palavras.length])
        .map((w) => (up ? w.toUpperCase() : w))
        .join(' ')
    for (const t of [longo(false), longo(true), `FULANO DE TAL, brasileiro, CPF 957.568.170-34, residente e domiciliado na ${longo(true)}`]) {
      const ini = Date.now()
      extrairSocios(t)
      expect(Date.now() - ini).toBeLessThan(1000)
    }
  })
})

describe('contrato padrão da Junta (Redesim)', () => {
  it('lê "RESIDENTE E DOMICILIADO(A) no(a)", "Órgão Emissor:" e a qualificação antes do nome', () => {
    const t = `NOVA ERA ECOMMERCE LTDA CONTRATO SOCIAL DE SOCIEDADE LIMITADA
Sócio-Administrador   FULANO DE TAL, nacionalidade: brasileira, casado (a), natural da cidade de São Paulo/SP, nascido(a) em: 04/03/1972, n° do documento de identidade: RG
12345678 Órgão Emissor: IIRGD/SP, Empresário, n° do CPF: 957.568.170-34, RESIDENTE E DOMICILIADO(A)
no(a) RUA NINA RODRIGUES, 432 - Bairro: AYROSA, Osasco - SP CEP 06283030.
Resolvem constituir uma sociedade limitada. Cláusula Primeira - ...
Marina Centurion Dardani, CPF: 529.982.247-25`
    expect(extrairSocios(t)).toEqual([
      expect.objectContaining({
        nome: 'FULANO DE TAL',
        qualificacao: 'Sócio-Administrador',
        cpf: '957.568.170-34',
        doc_tipo: 'RG',
        doc_numero: '12345678',
        doc_orgao: 'IIRGD/SP',
        rua: 'RUA NINA RODRIGUES',
        numero: '432',
        bairro: 'AYROSA',
        cidade: 'Osasco',
        uf: 'SP',
        cep: '06283-030',
      }),
    ])
  })
})

describe('nomes de sócios', () => {
  it('tira palavras do título grudadas e ignora órgão emissor (DENATRAN RJ)', () => {
    const t = `ALTERAÇÃO CONTRATUAL COM CONSOLIDAÇÃO THIAGO DE OLIVEIRA TITONELLI, brasileiro, solteiro, empresário, CPF nº 957.568.170-34, residente na Rua A, 1, Centro, Rio de Janeiro/RJ, CEP 20000-000; e
MARIA SOUZA LIMA, brasileira, casada, empresária, CNH nº 0123456789, DENATRAN RJ, brasileira, CPF nº 529.982.247-25, residente na Rua B, 2, Centro, Rio de Janeiro/RJ, CEP 20000-001;`
    expect(extrairSocios(t).map((s) => [s.nome, s.cpf])).toEqual([
      ['THIAGO DE OLIVEIRA TITONELLI', '957.568.170-34'],
      ['MARIA SOUZA LIMA', '529.982.247-25'],
    ])
  })
})

describe('camada de texto quebrada', () => {
  it('reconhece texto com letras soltas (vai para o OCR)', async () => {
    const { textoEspacado } = await import('./ocr')
    expect(
      textoEspacado(
        'F A BI O P O R T E L A C A R V A L H O, n a ci o n ali d a d e: br asil eir a, di v or ci a d o ( a), n at ur al d a ci d a d e d e S ã o P a ul o',
      ),
    ).toBe(true)
    expect(
      textoEspacado(
        'FABIO PORTELA CARVALHO, nacionalidade: brasileira, divorciado (a), natural da cidade de São Paulo/SP, nascido em 08/10/1976, documento de identidade CNH, Órgão Emissor DETRAN/SP, Empresário',
      ),
    ).toBe(false)
  })
})

describe('ajustes de OCR', () => {
  it('número colado no complemento e razão social sem rótulo da Junta', async () => {
    const { separarEnderecoSocio } = await import('./socios')
    const { lerEmpresaDoContrato } = await import('./documentos')
    expect(separarEnderecoSocio('RUA ONZE DE JUNHO, 189 APT 2001-A - Bairro: FAZENDA, Itajaí - SC CEP 88301660')).toMatchObject({
      rua: 'RUA ONZE DE JUNHO',
      numero: '189',
      complemento: 'APT 2001-A',
      bairro: 'FAZENDA',
      cidade: 'Itajaí',
      uf: 'SC',
      cep: '88301-660',
    })
    expect(lerEmpresaDoContrato('Requerimento Capa NOME EMPRESARIAL PORTE MIX PRIME VARIEDADES LTDA ME CNPJ 70.102.386/0001-28').razao_social).toBe(
      'MIX PRIME VARIEDADES LTDA',
    )
  })
})

describe('MEI e empresário individual', () => {
  it('lê o titular do CCMEI com rótulos lado a lado (como o navegador extrai)', () => {
    const t = `Certificado da Condição de\nMicroempreendedor Individual\nEmpresário(a)\nNome Civil   CPF\nJOANA PEREIRA DOS SANTOS   957.568.170-34\nCNPJ   Data de Abertura\n38.592.197/0001-78   20/09/2020`
    expect(extrairSocios(t)).toEqual([expect.objectContaining({ nome: 'JOANA PEREIRA DOS SANTOS', cpf: '957.568.170-34', qualificacao: 'Titular' })])
  })

  it('lê o titular do CCMEI com rótulos um embaixo do outro', () => {
    const t = `Certificado da Condição de\nMicroempreendedor Individual\nEmpresário(a)\nNome Civil\nJOANA PEREIRA DOS SANTOS\n\nCPF\n957.568.170-34\n\nCNPJ\n38.592.197/0001-78`
    expect(extrairSocios(t)[0]).toMatchObject({ nome: 'JOANA PEREIRA DOS SANTOS', cpf: '957.568.170-34' })
  })

  it('não confunde o estado de nascimento com o nome do empresário', () => {
    const t = `JOANA PEREIRA DOS SANTOS, brasileira, natural de Ipatinga, estado de Minas Gerais, solteira, nascida em 20/06/1997, empresária, CPF nº 957.568.170-34, nº do documento de identidade: RG 19856185, Orgão Emissor: SSP/MG, residente e domiciliada na Estrada das Flores, nº 10, Bairro Centro, Nilópolis/RJ, CEP 26.520-502, resolve alterar o Requerimento de Empresário. CLÁUSULA 1ª - O Empresário`
    const s = extrairSocios(t)
    expect(s).toHaveLength(1)
    expect(s[0]).toMatchObject({ nome: 'JOANA PEREIRA DOS SANTOS', cpf: '957.568.170-34', doc_numero: '19856185' })
  })
})
