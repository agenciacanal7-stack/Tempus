import { vozPublicaAtiva } from './_roteiros_publicos.js';
// Assistente do Dito: todas as ações de IA que olham o dia/semana da pessoa.
// O app manda um retrato curto das tarefas e da agenda; o Gemini devolve texto e mudanças sugeridas.
// Nada é aplicado aqui: o app mostra a sugestão e a pessoa decide.
import { type SupabaseClient } from '@supabase/supabase-js';
import { chavesGemini, criarClienteServico, verificarAcessoConta, verificarEstadoIAPausada, verificarUsoIA } from './_controle.js';
import { avaliarConformidadePrivacidade, registrarMetricaIA } from './_provedor_ia.js';
import { chamarGeminiComRodizio, contextoTempo, normalizarData, normalizarHora } from './_calendario.js';

import { processarOrganizar } from './_organizar.js';

// Uma única função Vercel para as duas rotas públicas. Mantém o limite
// original do ditado (120 s); o timeout interno do assistente não muda.
export const config = { maxDuration: 120 };

type Req = { method?: string; url?: string; query?: Record<string, string | string[] | undefined>; headers: Record<string, string | string[] | undefined>; body?: unknown };
type Res = { setHeader?: (k: string, v: string) => void; status: (n: number) => { json: (b: unknown) => void } };

export type DepsAssistente = {
  db?: SupabaseClient;
  chaves?: string[];
  chamarGeminiFn?: typeof chamarGeminiComRodizio;
  exigirAssinaturaAtiva?: boolean;
  agora?: Date;
};

const ITEM_MUDA = { type: 'OBJECT', properties: { id: { type: 'STRING' }, data: { type: 'STRING', description: 'AAAA-MM-DD ou vazio' }, hora: { type: 'STRING', description: 'HH:MM ou vazio' }, titulo: { type: 'STRING', description: 'novo título, ou vazio para manter' }, motivo: { type: 'STRING' } }, required: ['id', 'data', 'hora', 'titulo', 'motivo'] };
const ITEM_NOVA = { type: 'OBJECT', properties: { titulo: { type: 'STRING' }, data: { type: 'STRING' }, hora: { type: 'STRING' }, duracao_min: { type: 'INTEGER' }, repetir: { type: 'STRING', enum: ['nao', 'diario', 'dias_uteis', 'semanal'] } }, required: ['titulo', 'data', 'hora', 'duracao_min', 'repetir'] };
const SCHEMA = {
  type: 'OBJECT',
  properties: {
    texto: { type: 'STRING', description: 'A resposta para a pessoa. Curta, calma, frases simples, sem markdown.' },
    carga: { type: 'STRING', enum: ['leve', 'equilibrado', 'pesado', 'nao_se_aplica'] },
    mudancas: { type: 'ARRAY', items: ITEM_MUDA },
    novas: { type: 'ARRAY', items: ITEM_NOVA },
    subtarefas: { type: 'ARRAY', items: { type: 'STRING' } },
    perguntas: { type: 'ARRAY', items: { type: 'OBJECT', properties: { pergunta: { type: 'STRING' }, opcoes: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['pergunta', 'opcoes'] } },
    escolha: { type: 'STRING' },
    titulo: { type: 'STRING' },
    sonhos: { type: 'ARRAY', items: { type: 'OBJECT', properties: { titulo: { type: 'STRING' }, horizonte: { type: 'STRING', enum: ['1m', '3m', '6m', '1a', '5a'] }, porque: { type: 'STRING' } }, required: ['titulo', 'horizonte', 'porque'] } },
    sugestoes: { type: 'ARRAY', items: { type: 'OBJECT', properties: { titulo: { type: 'STRING' }, categoria: { type: 'STRING', enum: ['filme', 'livro', 'lugar', 'outro'] }, quando: { type: 'STRING' }, porque: { type: 'STRING' } }, required: ['titulo', 'categoria', 'quando', 'porque'] } },
    achados: { type: 'ARRAY', items: { type: 'STRING' } },
    desenho: { type: 'STRING', description: 'Só quando pedido: descrição em inglês de uma ilustração.' },
  },
  required: ['texto', 'carga', 'mudancas', 'novas', 'subtarefas', 'perguntas', 'escolha', 'titulo'],
};

const TOM: Record<string, string> = {
  calma: 'Tom calmo, acolhedor e gentil, como um amigo tranquilo.',
  animada: 'Tom animado e caloroso, com energia, mas sem exagero nem muitos emojis (no máximo 1).',
  direta: 'Tom direto e prático: frases curtas, sem rodeios, ainda gentil.',
};

const COACH_TOM = 'Você é o COACH pessoal da pessoa: carinhoso, mas firme e provocador, como um mentor que acredita muito nela. Sem culpa, sem cobrança pesada, mas sempre empurrando para frente e para sonhar MAIOR (curto, médio e longo prazo). Fale direto com ela, frases curtas.';

// Tudo que é escrever, listar, imaginar ou desenhar sonhos acontece DENTRO do Dito (Mural de sonhos), nunca no papel.
const NO_MURAL = 'IMPORTANTE: nunca mande a pessoa escrever em papel, caderno, bloco, post-it ou outro app. Tarefas de escrever, listar, descrever, imaginar ou visualizar sonhos são feitas DENTRO do Dito, no Mural de sonhos, onde o coach ajuda: escreva o título assim, terminando em "no Mural" (ex.: "Escrever 3 sonhos no Mural", "Descrever como vai ser o dia da mudança no Mural").';

const ACOES: Record<string, (e: string) => string> = {
  manha: () => 'COACH DA MANHÃ. Em no máximo 3 linhas curtas (separadas por \\n), diga por onde começar hoje: 1) a primeira coisa, 2) o que é essencial, 3) uma dica de ritmo. Avalie a carga de hoje em "carga" (leve, equilibrado, pesado) considerando tarefas, durações e compromissos. Se estiver pesado, sugira em "mudancas" o que adiar (só tarefas que NÃO são essenciais; data = um dia com folga nos próximos 7 dias; hora = horário livre na grade daquele dia; motivo curto). Se não, mudancas vazio.',
  atrasei: (e) => `A pessoa ATRASOU: "${e}". Reorganize o resto de HOJE a partir de agora + o atraso. Em "mudancas", dê nova hora às tarefas de hoje que ainda não foram feitas; o que não couber até 22:00 vai para amanhã ou depois (data nova). Essenciais ficam hoje se possível. Em "texto", explique em 2 frases calmas.`,
  semana: () => 'PLANEJAR A SEMANA (próximos 7 dias). Distribua as tarefas abertas sem data e as dos dias cheios, respeitando os compromissos e o limite por dia. Deixe ~20% do dia livre como folga para imprevistos. Nada entre 22:00 e 07:00. Para toda tarefa sem hora, analise a grade do dia escolhido, defina um horário livre específico (com folga de 15 a 30 min) e estime duracao_min realista pela natureza da tarefa. Em "mudancas" (id, data, hora). Em "texto", resuma em até 4 linhas como ficou a semana, dia a dia, bem curto. Avalie "carga" da semana.',
  horario: (e) => `ACHAR HORÁRIO. Pedido: "${e}". Analise o que a tarefa exige para estimar duracao_min realista (15 a 120 min), encontre horários livres na agenda (sem conflito, entre 07:00 e 21:30, com folga de 15 a 30 min) e crie em "novas" as tarefas/blocos pedidos (titulo, data, hora, duracao_min). Em "texto", diga em 1-2 frases os horários escolhidos.`,
  travado: (e) => `A pessoa está TRAVADA na tarefa: "${e}". Em "texto": primeiro o menor passo possível, de 2 minutos, bem concreto e físico ("abra o arquivo X", "separe o material"), depois \\n e uma frase curta de encorajamento. Em "subtarefas", 3 a 5 passos pequenos para depois.`,
  decidir: (e) => `COPILOTO DE DECISÃO. Dúvida: "${e}". Pese energia necessária, prazo e impacto, usando a agenda e as tarefas. Em "escolha", a opção recomendada (curta). Em "texto", 2 a 3 frases explicando o porquê, sem julgamento.`,
  detetive: () => 'DETETIVE DE PROCRASTINAÇÃO E AMIGO HONESTO. Olhe as tarefas com "adiada Nx" e as antigas. Em "texto": 1) qual padrão você nota no que é adiado (tipo de tarefa, horário, tamanho), em 1 frase; 2) um truque prático para isso; 3) para a tarefa mais empurrada, uma pergunta carinhosa sobre o que está travando e ofereça quebrar em passos. Se nada é adiado, diga isso com carinho. Em "subtarefas", passos pequenos para a tarefa mais empurrada (ou vazio).',
  celebrar: () => 'O QUE EU FIZ DE BOM HOJE. Faça uma leitura ATUALIZADA do dia usando TUDO abaixo: FEITAS HOJE, COMPROMISSOS DE HOJE QUE JÁ ACONTECERAM (contam como feitos) e TUDO QUE DEU PONTOS HOJE. Em "texto", 3 a 4 linhas curtas (separadas por \\n): 1) um resumo carinhoso do dia citando coisas REAIS pelo nome (tarefas e compromissos), 2) por que isso importa, 3) uma vitória pequena que talvez a pessoa nem tenha notado (cuidado, foco, pausa), 4) um fechamento motivador. Escreva sempre com palavras novas, nunca um texto genérico. Se de fato nada aconteceu, acolha sem culpa e valorize o descanso.',
  rotina: (e) => `ASSISTENTE DE ROTINA. ${e ? `Pedido: "${e}".` : ''} Olhe as tarefas que se repetem ou são parecidas e monte uma rotina simples (manhã, tarde ou noite) a partir do que a pessoa JÁ faz. Em "novas", os passos da rotina com hora e repetir (diario ou dias_uteis), data = hoje. Em "texto", explique em 2 frases.`,
  resumo: () => 'RESUMO DO DIA FALADO, como um podcast de 1 minuto. Será lido em voz alta: escreva em "texto" um parágrafo corrido e natural (sem listas, sem símbolos, horas por extenso como "às duas da tarde"), cerca de 120 palavras: cumprimente pelo nome, diga os compromissos, o essencial, uma sugestão de ordem e termine com algo encorajador.',
  conversa: (e) => `CONVERSA POR VOZ. ${e ? `A pessoa perguntou: "${e}".` : 'Escute o áudio anexado com a pergunta ou pedido da pessoa.'} Responda em "texto" de forma curta e falada (até 3 frases, sem listas nem símbolos), usando as tarefas, a agenda e a tabela de referência de datas. Se ela pedir para criar algo com data mas sem horário, analise a grade daquele dia, escolha um horário livre específico e estime duracao_min realista para a atividade em "novas"; se pedir para mudar algo existente, ponha em "mudancas".`,
  revisao_perguntas: () => 'REVISÃO SEMANAL GUIADA. Crie 5 perguntas de MÚLTIPLA ESCOLHA sobre a semana da pessoa (o que funcionou, energia, o que travou, prioridade da próxima semana, um cuidado consigo), cada uma com 3 a 4 opções curtas, usando o que ela fez e adiou. Em "texto", uma frase de abertura acolhedora.',
  revisao_fim: (e) => `FIM DA REVISÃO SEMANAL. Respostas da pessoa: ${e}. Em "texto": um resumo da semana em 3 linhas curtas e 3 sugestões práticas para a próxima semana (uma por linha, começando com "•"). Em "novas", até 3 tarefas que fazem sentido criar (data na próxima semana).`,
  editar: (e) => `DITADO QUE EDITA. ${e ? `Comando: "${e}".` : 'Escute o áudio anexado com o comando de edição.'} Ache a tarefa ou compromisso a que a pessoa se refere (pelo sentido, não só pela palavra exata) e coloque em "mudancas" (id, nova data/hora/título usando a tabela de datas; deixe vazio o que não muda). Só tarefas com [id] podem ser mudadas. Compromissos da AGENDA (Google) não têm id: se for um deles, deixe mudancas vazio e diga com carinho que esse precisa ser mudado no Google Agenda. Em "texto", diga em 1 frase o que VAI mudar quando a pessoa aprovar (nunca diga que já mudou). Se não achar, diga isso e deixe mudancas vazio.`,
  encurtar: (e) => `TÍTULO CURTO. Tarefa: "${e}". Em "titulo", reescreva com até 6 palavras, começando com verbo, sem perder o sentido. Em "texto", só "Sugestão de título mais curto".`,
  ideias: (e) => `IDEIAS DE PARTIDA para a tarefa criativa: "${e}". Em "subtarefas", 4 ideias curtas e concretas para começar (não passos burocráticos). Em "texto", uma frase de incentivo.`,
  contexto: (e) => `LEMBRETE COM CONTEXTO. Tarefa: "${e}". Em "subtarefas", o que a pessoa vai precisar ter em mãos ou lembrar na hora (contato, documento, assunto a falar, perguntas), 3 a 5 itens curtos. Use as notas da tarefa e as outras tarefas se houver pistas. Em "texto", 1 frase.`,
  fim_dia: (e) => `FIM DO DIA. A pessoa terminou tudo o que tinha para hoje. Em "texto", UMA frase curta (até 25 palavras) do mascote do app, celebrando e encerrando o dia. Varie o tema a cada vez entre: produtividade e constância, vitória e conquista, fé cristã (buscar o Senhor, gratidão a Deus, um versículo curto parafraseado), família e presença, descanso merecido. Sem culpa, sem cobrança, sem emojis em excesso (no máximo 1). NÃO repita nem se pareça com estas frases já usadas: ${e || '(nenhuma)'}. Se houver reações da pessoa abaixo das frases, use para sentir o emocional dela: se a mais recente for triste, acolha com mais carinho e esperança; se for fé (🙏), pode trazer mais Deus; se for muito feliz, celebre junto.`,
  mural: (e) => `MURAL DE SONHOS, MODO COACH. ${COACH_TOM} Sonhos da pessoa (JSON): ${e}. Em "texto", 2 a 3 frases: uma provocação poderosa sobre os sonhos dela (cite um sonho real pelo nome), o que ela pode fazer ESTA SEMANA, e um empurrão para sonhar maior. Em "perguntas", UMA pergunta de coach que faça ela pensar (com 3 opções curtas de resposta). Em "novas", 3 tarefas pequenas e concretas para os próximos 7 dias que aproximam ela dos sonhos (titulo começando com verbo, data AAAA-MM-DD, hora vazia, duracao_min 15 a 60, repetir "nao"). ${NO_MURAL} Se não houver sonhos, provoque ela a criar o primeiro e sugira em "sonhos" 3 ideias variadas.`,
  sonhar_maior: (e) => `SONHAR MAIOR, MODO COACH. ${COACH_TOM} Sonhos atuais (JSON): ${e}. Em "sonhos", sugira 4 sonhos NOVOS e mais ousados, variando o horizonte (1m, 3m, 6m, 1a, 5a) e as áreas (carreira, finanças, família, fé, saúde, experiências), conectados ao que ela já sonha e ao que ela faz (tarefas abaixo). "porque" = 1 frase provocadora. Em "texto", 1 frase desafiando ela a pensar grande.`,
  mapa_sonho: (e) => `MAPA PARA UM SONHO, MODO COACH. ${COACH_TOM} Sonho (JSON): ${e}. Seja REALISTA sobre o que o sonho exige (dinheiro, documentos, estudo, prazos externos). Monte a ROTA de hoje até o prazo do sonho: em "novas", 4 a 8 marcos/tarefas concretas em ordem, com datas espalhadas entre hoje e o prazo (a primeira nos próximos 3 dias), titulo começando com verbo, hora vazia, duracao_min realista, repetir "nao" (ou "semanal" para um hábito que sustenta o sonho). Em "texto", 2 frases: uma provocação sobre este sonho e o primeiro passo de hoje. Em "subtarefas", 3 perguntas curtas que um coach faria para ela clarear este sonho. ${NO_MURAL}`,
  oficina_sonho: (e) => `OFICINA DOS SONHOS, MODO COACH. ${COACH_TOM} A pessoa está no Mural de sonhos escrevendo os sonhos dela e pediu ajuda (pode estar travada). Dados (JSON: tarefa, quantos sonhos quer, o que já escreveu linha a linha, respostas que já deu ao coach): ${e}. Ajude a ESTRUTURAR, sem tirar a essência nem impor sonhos. Em "sonhos": primeiro UM para cada linha que ela escreveu, na MESMA ordem, com o título mais claro e concreto (até 10 palavras, com algo mensurável ou visível quando der, ex.: "ter dinheiro" vira "Ter 6 meses de reserva guardados"), o horizonte realista e "porque" = 1 frase que traduz o que esse sonho dá para ela; depois, se faltarem sonhos para chegar na quantidade, complete com ideias ligadas ao que ela já escreveu, às respostas e às tarefas dela, variando as áreas (família, fé, carreira, finanças, saúde, experiências). Em "texto", 1 a 2 frases de coach: reconheça o que ela já escreveu e dê um empurrão. Em "perguntas", UMA pergunta de coach que ajude a destravar (ex.: "Se dinheiro não fosse problema, o que você faria no próximo ano?"), com 3 opções curtas. ${NO_MURAL}`,
  oficina_guia: (e) => `OFICINA DOS SONHOS, CONVERSA GUIADA, MODO COACH. ${COACH_TOM} A pessoa abriu no Mural de sonhos uma tarefa ou compromisso ligado aos sonhos e quer concluí-lo respondendo perguntas, com você ajudando. Dados (JSON): ${e}. "tarefa" = o que ela precisa fazer; "sonhos_do_mural" = os sonhos que ela já tem (com perguntas de coach que ficaram em aberto); "respostas" = o que ela já respondeu nesta conversa; "ja_escrito" = sonhos que ela já digitou. Se a tarefa fala de um sonho do mural, use esse sonho e as perguntas em aberto dele como base, e ponha o título EXATO desse sonho em "titulo" (senão, "titulo" vazio).
Se "terminar" for true OU ela já respondeu o suficiente para concluir a tarefa (em geral 3 a 5 respostas), FECHE: "escolha" = "pronto"; em "texto", 2 a 3 frases de coach resumindo o que ficou claro com as palavras dela e o próximo passo; em "subtarefas", 3 a 5 conclusões curtas da conversa (para guardar); se "escrever_sonhos" for true, em "sonhos" monte a quantidade pedida ("quantos") de sonhos claros e concretos a partir das respostas e do já escrito (título até 10 palavras, horizonte realista, "porque" com as palavras dela); "perguntas" vazio.
Senão, PERGUNTE: "escolha" = "perguntar"; em "texto", 1 frase curta reagindo à última resposta (ou abrindo a conversa, se não houver resposta); em "perguntas", UMA pergunta nova (nunca repita uma já feita), concreta e que avance a tarefa, com 3 a 4 opções curtas, variadas e realistas (a pessoa também pode escrever do jeito dela). Comece amplo (o que ela quer sentir, viver, ter) e vá ficando concreto (quando, quanto, com quem, primeiro passo). ${NO_MURAL}`,
  visualizar_sonho: (e) => `VISUALIZAR UM SONHO, MODO COACH. ${COACH_TOM} Sonho (JSON): ${e}. Ajude a pessoa a VER esse sonho realizado. Em "texto", uma cena vívida em segunda pessoa e no presente, de 3 a 4 frases, como se o sonho já tivesse acontecido (onde ela está, quem está junto, o que sente), realista e ligada ao "porque". Em "subtarefas", 4 detalhes sensoriais curtos, começando com "Você vê", "Você ouve", "Você sente" e "Você pensa". Em "titulo", uma legenda de até 6 palavras para o quadro.`,
  avaliar_sonho: (e) => `AVALIAÇÃO REALISTA DE UM SONHO, MODO COACH. ${COACH_TOM} Sonho (JSON): ${e}. Seja REALISTA e honesto(a), sem desanimar: pense no que esse sonho exige de verdade (dinheiro, documentos, estudo, prática, prazos externos como vistos, idiomas, economias). Em "escolha", o horizonte realista: "1m", "3m", "6m", "1a" ou "5a" (5a = 5 anos ou mais). Em "texto", 2 frases: quanto tempo isso costuma levar e por quê (cite 1 ou 2 exigências concretas), e uma frase de coach dizendo que é possível com plano. Ex.: morar nos Estados Unidos costuma levar de 1 a 3 anos por causa de visto, idioma e reserva financeira.`,
  ansiedade: (e) => `A pessoa disse que ESTÁ COM ANSIEDADE agora. Guie um processo curto (2 a 4 minutos) para desacelerar, como um coach calmo. Escolha UMA técnica DIFERENTE das últimas usadas (${e || 'nenhuma ainda'}). Varie entre: respiração (4-7-8, quadrada, suspiro duplo), aterramento 5-4-3-2-1, relaxar os músculos, oração curta e entregar a Deus, escrever a preocupação e separar o que dá para controlar, água fria no rosto e nos pulsos, caminhar e olhar para longe, autocompaixão, lugar seguro na imaginação, mão no peito e voz gentil. Em "titulo", o nome curto da técnica. Em "texto", 1 a 2 frases acolhedoras de abertura (sem diagnóstico). Em "subtarefas", 4 a 6 passos curtos e concretos, no imperativo gentil, até 25 palavras cada; se tiver contagem, escreva os números. Nunca sugira remédio. Se o que a pessoa contou parecer uma crise grave, diga no texto, com carinho, que ela pode ligar para o CVV no 188, a qualquer hora.`,
  agua: (e) => `COACH DA ÁGUA. Situação de hoje (JSON): ${e}. Use também a hora atual, a agenda e as tarefas do contexto. Em "texto", 2 a 3 frases curtas e práticas, como um coach de saúde realista: diga o que fazer AGORA (ex.: quanto beber da garrafa até certo horário) e encaixe na vida real da pessoa (antes ou depois dos compromissos que aparecem na agenda, levar a garrafa junto, gole a cada tarefa feita). Seja realista: se estiver muito atrasado, não peça para beber tudo de uma vez; perto da hora de dormir, não force. Sem culpa, sem números inventados de saúde. Texto sempre novo: não repita as ideias de "antigas".`,
  ansiedade_nao: (e) => `A pessoa disse que NÃO está com ansiedade agora. Em "texto", 1 a 2 frases de coach, sempre diferentes, celebrando isso e colocando a pessoa para cima para seguir o dia (pode trazer fé, conquista, constância, cuidado consigo). Não repita nem se pareça com: ${e || '(nenhuma)'}.`,
  gaveta: (e) => `CURADORIA DA GAVETA. A gaveta guarda filmes, séries, livros e lugares que a pessoa quer curtir. O que ela já tem (JSON): ${e}. Analise os gostos (gêneros, universos como Marvel e DC, autores, tipos de lugar) e sugira em "sugestoes" 6 coisas NOVAS que combinam com ela: lançamentos e estreias recentes ou próximos que você conhece (filmes, séries, livros) e lugares/experiências. NÃO repita o que já está na gaveta. Em "quando", diga a data ou período de lançamento se souber (ex.: "estreia em maio de 2027", "já disponível") ou vazio. "porque" = 1 frase ligando ao gosto dela. Em "texto", 1 frase sobre o gosto dela que você percebeu. Seja honesta: só cite lançamentos que você realmente conhece.`,
  buscar: (e) => `BUSCA INTELIGENTE na agenda e nas tarefas. Pergunta: "${e}". Entenda o SENTIDO (ex.: "quando é o dentista" acha "consulta odontológica"; "aniversários de dezembro" acha aniversários do mês). Em "achados", liste os itens encontrados, um por string, no formato "AAAA-MM-DD HH:MM · título" (hora vazia se não tiver); para tarefas com [id], comece com o id entre colchetes. Em "texto", responda a pergunta em 1-2 frases diretas (ex.: "Seu dentista é terça, 15 de dezembro, às 14h"). Se não achar, diga isso.`,
  audio_manha: (e) => `ÁUDIO PARA COMEÇAR O DIA, como um coach motivacional falando direto com a pessoa. Será lido em voz alta: um parágrafo corrido e natural de cerca de 90 a 100 palavras (30 a 40 segundos), sem listas nem símbolos, horas por extenso. Cumprimente pelo nome, traga energia e fé (pode citar Deus com naturalidade), lembre o essencial do dia de forma leve (use as tarefas e a agenda abaixo), e termine com uma frase forte para começar. Texto SEMPRE novo: não repita ideias, aberturas nem frases destes áudios anteriores: ${e || '(nenhum)'}.`,
  audio_meio_dia: (e) => `ÁUDIO DE METADE DO DIA, como um coach realista e encorajador falando direto com a pessoa. Será lido em voz alta: um parágrafo corrido e natural de cerca de 90 a 100 palavras (30 a 40 segundos), sem listas nem símbolos, horas por extenso. Olhe o que JÁ FOI EXECUTADO hoje (FEITAS HOJE e compromissos que já passaram) e reconheça isso, depois veja o que AINDA FALTA executar hoje para entregar um dia melhor, sugerindo foco no próximo passo com leveza e energia renovada para a tarde. Texto SEMPRE novo: não repita ideias, aberturas nem frases destes áudios anteriores: ${e || '(nenhum)'}.`,
  audio_noite: (e) => `ÁUDIO PARA FECHAR O DIA, como um coach acolhedor. Será lido em voz alta: um parágrafo corrido e natural de cerca de 90 a 100 palavras (30 a 40 segundos), sem listas nem símbolos. Reconheça o que a pessoa fez hoje (use FEITAS HOJE abaixo, cite 1 ou 2 coisas reais), acolha sem culpa o que ficou, traga gratidão e fé, família e descanso, e prepare a mente para amanhã. Texto SEMPRE novo: não repita ideias, aberturas nem frases destes áudios anteriores: ${e || '(nenhum)'}.`,
  frase_agora: (e) => `FRASE DO MASCOTE NA TELA "AGORA". ${COACH_TOM} Antes de escrever, ANALISE o momento da pessoa no retrato abaixo: hora do dia, quantas tarefas já fez e quantas faltam, a tarefa de agora, compromissos que vêm, pontos de hoje e o humor. Escolha o que mais vai MOTIVAR agora (ex.: celebrar o que já fez, dar coragem para a próxima, lembrar de pausar se fez muito). Em "texto", UMA única frase bem escrita, de 6 a 12 palavras, terminada em ponto ou exclamação, que caiba num balão pequeno. SEM cumprimento e SEM o nome da pessoa (o app já cumprimenta antes). Não cite títulos longos de tarefas: no máximo 3 palavras de uma tarefa. Varie o tema a cada vez: foco no agora, constância, coragem, vitória, fé, descanso merecido, cuidado consigo, sonhos grandes. Sem emoji, sem aspas, sem reticências. ${e}`,
  passos: (e) => `QUEBRAR EM PASSOS. Tarefa: "${e}". Em "subtarefas", 3 a 6 passos pequenos e concretos, em ordem. Em "texto", 1 frase.`,
};

export async function processarAssistente(req: Req, res: Res, deps?: DepsAssistente) {
  res.setHeader?.('Cache-Control', 'no-store');
  res.setHeader?.('Pragma', 'no-cache');
  res.setHeader?.('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });

  const db = deps?.db ?? criarClienteServico();
  if (!db) {
    return res.status(503).json({ erro: 'Serviço indisponível no momento. Acesso bloqueado por segurança.' });
  }

  // Autorização centralizada no servidor ANTES de ler contexto/áudio, contar cota ou acionar provedor.
  const acesso = await verificarAcessoConta(db, req.headers.authorization, {
    recurso: 'ia',
    exigirEmailVerificado: true,
    agoraMs: deps?.agora?.getTime(),
    exigirAssinaturaAtiva: deps?.exigirAssinaturaAtiva,
  });
  if (!acesso.ok) {
    return res.status(acesso.httpStatus).json({ erro: acesso.erro });
  }

  let b: {
    acao?: string; entrada?: string; contexto?: string; nome?: string; personalidade?: string;
    glossario?: string; limite?: number; audio?: string; mime?: string;
    hoje_local?: string; hora_local?: string; fuso?: string;
  };
  try {
    b = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as typeof b;
  } catch {
    return res.status(400).json({ erro: 'Corpo da requisição inválido.' });
  }

  if (b?.acao === 'desenhar') return res.status(501).json({ erro: 'Geração de imagens externas desativada nesta fase para preservar sua privacidade. Suas imagens já salvas no Mural dos Sonhos permanecem intactas.' });
  const modoAudio = b?.acao === 'disponibilidade_resumo';
  const acao = ACOES[String(b?.acao || '')];
  if (!modoAudio && !acao) return res.status(400).json({ erro: 'Ação desconhecida.' });

  // Bloqueios globais de pausa e conformidade de privacidade antes de verificar chave ou consumir cota.
  const estadoPausaInicial = await verificarEstadoIAPausada(db);
  if (estadoPausaInicial.pausada) {
    registrarMetricaIA({ modalidade: 'texto', bloqueioPausa: true });
    return res.status(503).json({ erro: estadoPausaInicial.erro });
  }
  const confPriv = avaliarConformidadePrivacidade();
  // Consulta sem título de tarefa, agenda, áudio ou outras informações privadas.
  // Não consome cota nem aciona o provedor; acesso e pausa já foram validados.
  if (modoAudio) return res.status(200).json({ modo: confPriv.autorizado ? 'externo' : 'local', ...(!confPriv.autorizado && vozPublicaAtiva() ? { vozPublica: true } : {}) });
  if (!confPriv.autorizado) {
    registrarMetricaIA({ modalidade: 'texto', bloqueioPrivacidade: true });
    return res.status(403).json({ erro: confPriv.motivo, codigo: 'ia_privacidade_bloqueada' });
  }

  const chaves = deps?.chaves ?? chavesGemini();
  if (!chaves.length) return res.status(501).json({ erro: 'Assistente de IA ainda não configurado.' });

  const requestIdRaw = Array.isArray(req.headers['x-request-id']) ? req.headers['x-request-id'][0] : req.headers['x-request-id'];
  const plataformaRaw = Array.isArray(req.headers['x-dito-plataforma']) ? req.headers['x-dito-plataforma'][0] : req.headers['x-dito-plataforma'];

  const perm = await verificarUsoIA(db, acesso.user, 'ia', {
    contemDadosPessoais: true,
    requestId: requestIdRaw ? String(requestIdRaw).slice(0, 120) : null,
    plataforma: plataformaRaw ? String(plataformaRaw).slice(0, 40) : null,
    agora: deps?.agora,
    exigirAssinaturaAtiva: deps?.exigirAssinaturaAtiva,
  });
  if (!perm.permitido) return res.status(perm.status || 429).json({ erro: perm.erro });

  const tempo = contextoTempo({ hojeLocal: b?.hoje_local, horaLocal: b?.hora_local, fuso: b?.fuso });
  const entrada = String(b.entrada || '').slice(0, 4000);
  const prompt = `Você é o assistente do app Dito, para ${b.nome || 'a pessoa'}. O Dito é um assistente de produtividade inclusivo, pensado para ser acolhedor, claro e acessível a qualquer pessoa (inclusive quem prefere passos simples, previsibilidade e baixo ruído mental). Nunca diagnostique nem presuma condições clínicas; adapte-se ao ritmo e às preferências individuais com comunicação acolhedora, organização clara e divisão de tarefas.
Agora é ${tempo.agoraTexto} (hoje = ${tempo.hoje}, hora atual = ${tempo.horaAtual}, fuso ${tempo.fuso}). Português do Brasil.
Calendário de referência (use estas datas exatas, nunca calcule de cabeça):
${tempo.tabela14Dias}

Nunca escreva indicações de voz ou de cena (como "(voz calma)", "[pausa]", "fale de forma amigável"): escreva só o que deve ser lido.
${TOM[b.personalidade || 'calma'] || TOM.calma}
Não use palavras com gênero para a pessoa (nada de cansado/cansada, animado/animada): prefira formas neutras. Nunca culpe nem cobre. Nada de vermelho, urgência falsa ou listas enormes. Limite de tarefas por dia: ${Math.max(1, Math.min(20, Number(b.limite) || 5))}.
${b.glossario ? `Jeito de falar da pessoa (use para entender o que ela quer dizer):\n${String(b.glossario).slice(0, 2000)}\n` : ''}
TAREFA AGORA: ${acao(entrada)}
Nunca sugira escrever em papel ou caderno: tudo é feito dentro do app Dito.
Nunca diga que já aplicou ou mudou algo: você só sugere, a pessoa aprova no app. Campos que não se aplicam: arrays vazios, strings vazias, carga "nao_se_aplica". Use apenas ids que aparecem abaixo.

Retrato atual (tarefas com [id]; "adiada Nx" = quantas vezes foi empurrada):
${String(b.contexto || '(vazio)').slice(0, 14000)}`;

  const temAudio = Boolean(b?.audio);
  const parts: unknown[] = [];
  if (temAudio) {
    parts.push({ inline_data: { mime_type: (b.mime || 'audio/webm').split(';')[0], data: b.audio } });
  }
  parts.push({ text: prompt });

  const criativo = ['fim_dia', 'mural', 'gaveta', 'sonhar_maior', 'mapa_sonho', 'ansiedade', 'ansiedade_nao', 'audio_manha', 'audio_meio_dia', 'audio_noite', 'celebrar', 'agua', 'frase_agora', 'oficina_sonho', 'oficina_guia', 'visualizar_sonho'].includes(String(b.acao));
  const usaCalendario = ['manha', 'atrasei', 'semana', 'horario', 'conversa', 'editar', 'buscar', 'rotina'].includes(String(b.acao));
  const baseModelos = temAudio || usaCalendario
    ? ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest']
    : [process.env.GEMINI_MODEL || 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-flash-latest'];
  const modelos = Array.from(new Set(baseModelos));
  const chamarGemini = deps?.chamarGeminiFn ?? chamarGeminiComRodizio;

  const t0 = Date.now();
  const resIA = await chamarGemini({
    chaves,
    modelos,
    parts,
    generationConfig: { temperature: criativo ? 1 : 0.3, responseMimeType: 'application/json', responseSchema: SCHEMA },
    thinkingPreferido: 'off',
    timeoutMs: 40000,
    checarPausa: async () => (await verificarEstadoIAPausada(db)).pausada,
  });

  if (!resIA.ok) return res.status(resIA.status).json({ erro: resIA.erro });

  try {
    const out = JSON.parse(resIA.texto);
    for (const n of out.novas || []) {
      if (n.repetir === 'nao') n.repetir = '';
      if (n.data) n.data = normalizarData(n.data, tempo.hoje);
      if (n.hora) n.hora = normalizarHora(n.hora);
    }
    for (const m of out.mudancas || []) {
      if (m.data) m.data = normalizarData(m.data, tempo.hoje);
      if (m.hora) m.hora = normalizarHora(m.hora);
    }
    out._ms = Date.now() - t0;
    return res.status(200).json(out);
  } catch {
    return res.status(502).json({ erro: 'A IA respondeu num formato estranho. Tente de novo.' });
  }
}

// O rewrite mantém /api/organizar para todos os clientes existentes.
// O parâmetro de roteamento não altera os controles de autorização,
// privacidade, cotas ou payload próprios de cada operação.
export async function processarRotaAssistente(req: Req, res: Res, deps?: DepsAssistente) {
  const url = new URL(req.url || '/', 'https://dito.invalid');
  const marcadores = url.searchParams.getAll('rota');
  const rota = req.query?.rota;
  // Aceita a representação de URL reescrita ou a rota original, sem
  // escolher silenciosamente uma operação se o marcador for ambíguo.
  if (Array.isArray(rota) || marcadores.length > 1 ||
      (rota !== undefined && marcadores.length === 1 && rota !== marcadores[0]) ||
      (rota !== undefined && rota !== 'organizar') ||
      (marcadores.length === 1 && marcadores[0] !== 'organizar')) {
    res.setHeader?.('Cache-Control', 'no-store');
    res.setHeader?.('Pragma', 'no-cache');
    res.setHeader?.('X-Content-Type-Options', 'nosniff');
    return res.status(400).json({ erro: 'Rota inválida ou ambígua.' });
  }
  if (url.pathname === '/api/organizar' || rota === 'organizar' || marcadores[0] === 'organizar') {
    return processarOrganizar(req, res, deps);
  }
  return processarAssistente(req, res, deps);
}

export default async function handler(req: Req, res: Res) {
  return processarRotaAssistente(req, res);
}


