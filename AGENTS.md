# Dito (antes Tempus) — regras para a IA (carregadas automaticamente)

> **Antes de qualquer coisa:** leia inteiro o arquivo de memória do projeto
> `TEMPUS-MEMORIA-COMPLETA.md` (recurso do projeto, em `/home/antigravity/upload/`).
> Ele é a **memória principal**. Este arquivo é só o resumo obrigatório.

## Como falar com o dono (Micael)
- Chamar de **Micael** (com C). App se chama **Dito** (antes Tempus).
- Sempre **português do Brasil**, direto, listas curtas.
- **Fazer por ele** sempre que possível. Quando precisar dele: passo a passo numerado,
  uma ação por linha, dizendo onde clicar e o que copiar, com link direto.
- Uma coisa de cada vez. Terminar com **"O que você precisa fazer agora: …"** (ou "Nada").
- Tudo **gratuito**. Nunca pedir para colar chave no chat (usar cartão seguro). Nunca expor segredos.
- Pedir o **"sim"** dele antes de merge no `main` (exceto a revisão quinzenal automática,
  que pode publicar só correções seguras) e antes de instalar algo no Mac/iPhone.

## Regras de interface
- Nenhum texto de botão cortado ou com reticências.
- Hora sempre por seletor 24 h (`src/components/HoraPicker.tsx`).
- Só um botão sólido por tela (classe `principal`).
- Zero emoji renderizado: usar ícones de `src/components/Ic.tsx`.
- Tarefas nunca mandam para o papel. Mudança pedida numa tela = mexer só nela.
- IA é coach realista, nunca repete texto, nunca trava a tela (`trabalhar()` de `src/iaTrabalho.ts`),
  nada se aplica sem aprovar. Voz sempre `/api/voz`, nunca `speechSynthesis`.

## Regras técnicas
1. Build: `npm run build`. **Nunca** `tsc -b`.
2. Ferramenta nova = `tipo` novo na tabela `itens` (sem migração).
3. Tabela nova no Supabase precisa de `grant ... to authenticated`.
4. Tauri: comando novo em `desktop/src-tauri/build.rs` **e** `capabilities/default.json`.
5. Gemini: enum sem string vazia (usar `'nao'`); plano grátis não gera imagem.
6. iPhone: domínio novo precisa entrar em `allowNavigation` (`mobile/capacitor.config.json`).
7. Mudança nativa (Mac/iPhone) = subir versão + build no Actions. Mudança no site atualiza tudo.
8. Código separado por assunto, sem "Frankenstein".
