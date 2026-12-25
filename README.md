# agente-painel

App web (PWA) para acompanhar o agente de marketing pelo celular: calendário, próximas postagens (com imagens e legenda pronta para copiar), peças esperando aprovação, números da conta e dos anúncios, e relatórios.

**Este repositório só tem o código. Não tem nenhum dado.** O app lê os dados direto do repositório privado do agente, pela API do GitHub, com uma chave que fica salva só no aparelho de quem usa.

## Instalar no celular
1. Abra o endereço do GitHub Pages deste repositório no navegador do celular (Safari no iPhone, Chrome no Android).
2. iPhone: Compartilhar → **Adicionar à Tela de Início**. Android: menu ⋮ → **Instalar app** (ou "Adicionar à tela inicial").
3. Na primeira abertura, cole a chave de acesso (veja abaixo).

## Chave de acesso (fine-grained token)
GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token:
- **Repository access:** Only select repositories → só o repositório do agente.
- **Permissions → Repository permissions → Contents: Read-only** (Metadata: Read-only é automático). Nada mais.
- Validade: a que preferir; quando expirar, o app avisa e você cola uma nova em Ajustes.

A chave só lê. Aprovar, rejeitar, pausar e retomar continuam no GitHub (Actions → Controle do agente), e o app tem o atalho.

## Segurança
- Sem bibliotecas de terceiros; política de segurança de conteúdo (CSP) só permite falar com `api.github.com`.
- O service worker guarda só os arquivos do app, nunca os dados.
- "Apagar a chave deste aparelho" em Ajustes remove a chave do celular. Para invalidar de vez, revogue o token no GitHub.

## Mais de uma página
Com duas ou mais marcas no repositório do agente, aparece um seletor no topo e em “Para qual página?” no pedido. Páginas com `"video3d"` no `marca.json` mostram **Criar vídeo** e recebem o vídeo pronto, sem a etapa de revisar texto.
