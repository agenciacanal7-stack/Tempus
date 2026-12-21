// Roteiros públicos do próprio Dito, iguais para qualquer pessoa. Nenhum dado
// pessoal, frase dinâmica do usuário, agenda, e-mail ou metadado entra no prompt.
const ROTEIROS = {
  amostra: 'Oi! É assim que eu vou falar com você. Uma coisa de cada vez.',
  manha: 'Bom dia! Um novo dia é uma chance de começar de novo, sem precisar resolver tudo de uma vez. Abra o Dito, confira seus compromissos e escolha um primeiro passo possível. Faça espaço para uma pausa quando precisar. O importante é seguir no seu ritmo. Uma coisa de cada vez.',
  tarde: 'É hora de conferir como o dia está caminhando. Olhe para o que você já conseguiu fazer, sem se cobrar pelo que ainda falta. No Dito, escolha uma próxima tarefa que faça sentido para este momento. Uma pausa também pode fazer parte do seu plano. Continue no seu ritmo.',
  noite: 'Hora de encerrar o dia com tranquilidade. Confira no Dito o que ficou registrado e o que deseja retomar amanhã. Você não precisa resolver tudo agora. Reconheça os pequenos passos, reserve tempo para descansar e deixe o próximo dia chegar com calma.',
} as const;
export type MomentoPublico = keyof typeof ROTEIROS;
export function roteiroPublico(momento: unknown): string | undefined {
  return typeof momento === 'string' && Object.hasOwn(ROTEIROS, momento)
    ? ROTEIROS[momento as MomentoPublico] : undefined;
}
const TEMAS: Record<MomentoPublico, string> = {
  manha: 'iniciar o dia: consultar agenda, identificar compromissos, escolher a tarefa prioritária e definir um primeiro passo pequeno',
  tarde: 'revisar o progresso: conferir tarefas concluídas e pendentes, olhar os próximos compromissos da agenda e escolher o próximo passo possível',
  noite: 'encerrar o dia: conferir tarefas e compromissos, registrar o que foi concluído, reorganizar pendências para amanhã e descansar',
  amostra: '',
};
// Apenas enum controlado pelo servidor. Não aceita dados nem texto fornecido pelo usuário.
export function promptMotivacaoPublica(momento: unknown): string | undefined {
  if (typeof momento !== 'string' || !Object.hasOwn(TEMAS, momento) || momento === 'amostra') return;
  return `Escreva uma mensagem motivacional original para o aplicativo Dito, em português brasileiro, de 55 a 75 palavras, para ser lida em voz natural. Tema: ${TEMAS[momento as MomentoPublico]}. Seja prático, acolhedor e sem cobranças. Dê sugestões claras de como organizar tarefas e agenda no aplicativo, sem inventar fatos sobre a pessoa, horários, números, compromissos ou tarefas específicas. Não mencione nomes, informações pessoais, saúde, medicamentos ou instruções médicas. Não use formatação, títulos ou indicações de cena. Responda somente com a mensagem.`;
}
export const vozPublicaAtiva = () => process.env.DITO_VOZ_PUBLICA_PROTOTIPO === 'true';
