# Publicar o HOUSE Tangedores

Este pacote contém o código-fonte, a versão compilada do site e os dados atuais do aplicativo.

## Requisitos do servidor

- Node.js 20 ou mais recente.
- Um serviço com armazenamento persistente para a pasta `.data`.
- Um domínio apontado para o servidor.
- HTTPS habilitado pelo painel da hospedagem ou por um proxy reverso.

Hospedagens exclusivamente estáticas não são suficientes, porque cadastro, login, músicas, eventos, solicitações, histórico e arquivos dependem do servidor Node.js.

## Instalação

1. Envie todo o conteúdo deste pacote ao servidor.
2. No terminal da hospedagem, entre na pasta do projeto.
3. Execute `npm ci`.
4. Execute `npm run build` caso a hospedagem faça uma nova compilação. A pasta `dist` já acompanha este pacote.
5. Inicie com `npm start`.

O servidor usa a porta informada pela variável `PORT`. Quando ela não existe, usa a porta `4174`. O endereço de escuta pode ser definido por `HOST`; o padrão já é `0.0.0.0`.

## Configuração recomendada

- Comando de instalação: `npm ci`
- Comando de construção: `npm run build`
- Comando de inicialização: `npm start`
- Versão do Node.js: 20 ou superior
- Pasta persistente: `.data`
- Verificação de funcionamento: `/api/health`

## Domínio e HTTPS

No painel do domínio, crie o apontamento solicitado pela hospedagem. Depois associe o domínio ao serviço Node.js e habilite o certificado HTTPS. O aplicativo já confia no proxy da hospedagem e serve todas as páginas pelo mesmo servidor.

## Dados e atualizações futuras

Todos os dados editáveis ficam em `.data`. Antes de qualquer atualização, faça uma cópia dessa pasta. Para atualizar o sistema sem perder o acervo:

1. Preserve a pasta `.data` que está no servidor.
2. Substitua os arquivos do aplicativo pela nova versão.
3. Execute `npm ci` e `npm run build` novamente.
4. Reinicie o serviço.

Não publique a pasta `.data` em repositórios públicos. Ela contém informações privadas da igreja e credenciais armazenadas de forma protegida.

## Primeiro acesso após a migração

As sessões temporárias não acompanham o pacote de publicação. Isso não apaga contas nem cargos; cada usuário apenas precisará entrar novamente.
