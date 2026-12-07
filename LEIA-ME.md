# Cifras da Igreja

Aplicativo local para organizar músicas cifradas, ajustar o tom e consultar acordes por instrumento.

## Abrir no computador

1. Instale o Node.js 20 ou mais recente, caso ainda não esteja instalado.
2. Abra esta pasta no terminal.
3. Execute `npm install` uma vez.
4. Execute `npm run dev`.
5. Abra `http://localhost:5173` no navegador.

No Windows, também é possível abrir `abrir-app.bat`. Ele abre a versão compilada diretamente em `http://127.0.0.1:4174`, sem depender da porta de desenvolvimento do Vite.

## Importar o acervo

Use **Importar pasta** e escolha a pasta `2. Diretório de CÂNTICOS (compartilhado)`. Cada arquivo `.docx`, `.pdf`, `.pptx` e `.ppt` antigo vira uma música, processada em grupos. O título vem da primeira linha com texto; se não houver texto extraível, o app usa o nome do arquivo. O conteúdo restante fica no editor. Áudio e vídeo são ignorados. Músicas com títulos iguais são mantidas como registros separados.

O texto extraído aparece no editor para revisão. PDFs digitalizados sem texto selecionável são cadastrados vazios, com o título do arquivo, para que a letra possa ser preenchida manualmente. O importador não usa OCR neste primeiro momento.

## Dados e privacidade

### Importação do Cifra Club

Na página **Importar**, cole o link de uma música. O app extrai a letra e os acordes da cifra principal, ignorando tablaturas e indicações de batida, setas, contagens e BPM. Acordes ficam associados à posição correspondente na frase, e as indicações de seção reconhecidas viram partes no editor.

O resultado abre em **Revisar música importada**. Ajuste a letra, os acordes e o título antes de clicar em **Salvar música**. **Cancelar** descarta o rascunho sem adicionar nada à biblioteca. Se o site não permitir a leitura automática, use **Colar letra e cifras**, que também abre a revisão antes de salvar.

Os testes dessa importação podem ser executados com `node --test import.test.mjs`.

## Armazenamento

- O servidor guarda a biblioteca em `.data/songs.json` nesta pasta.
- O navegador mantém uma cópia local para leitura e edição sem internet. Alterações pendentes são enviadas quando a conexão ao servidor volta.
- A cifra original é preservada; a mudança de tom só altera a exibição.
- Não copie os arquivos originais para dentro do projeto. A importação lê a pasta que você escolher.
- A versão inicial roda no computador onde o servidor foi iniciado. Compartilhar a biblioteca pela internet entre os celulares dos músicos exige hospedar o servidor e configurar acesso privado. Isso ainda não está habilitado.

## Instrumentos

O dicionário mostra notas do acorde para teclado e baixo e desenhos de braço para violão/guitarra e ukulele. No desenho, a corda mais grossa fica à esquerda; os números indicam os dedos, `●` marca a tônica, `○` mostra corda solta e `×` mostra corda que não deve ser tocada. Em acordes mais complexos, exibe as notas identificadas e informa quando não há desenho disponível.

As frases têm uma pequena margem inicial. Assim, um acorde colocado no começo da linha pode representar a nota tocada antes da primeira palavra, como nas cifras do Cifra Club.

### Sons dos acordes

O botão **Tocar acorde** usa gravações reais de piano e violão nylon da biblioteca Meta Open Sound. As amostras incorporadas são das coleções Meta Piano e Meta Nylon Guitar, disponibilizadas sob CC0, e ficam armazenadas localmente no app para permitir uso offline. Fonte e licença: https://github.com/facebookincubator/Meta-open-sound.

## Cifras na letra

- A biblioteca é agrupada por letra inicial e ordenada alfabeticamente.
- Em músicas importadas com acordes em linhas próprias, o espaçamento da linha de cifras é usado para posicionar os acordes sobre a letra.
- Dê três cliques/toques rápidos no ponto da letra para abrir um campo de nova cifra.
- Clique uma vez em uma cifra existente para consultar, alterar ou adicionar outra cifra no mesmo ponto.

## Construir para uso local

Execute `npm run build` e depois `npm start`. O servidor abre em `http://localhost:4174`.
