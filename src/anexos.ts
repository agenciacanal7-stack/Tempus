// Anexos (fotos e documentos) para Agenda, Tarefas e Notas — salvos na tabela genérica `itens` (tipo: 'anexo'), sem migração.
import { fotoPequena } from './gavetaMidia';

export type AnexoTarefa = {
  task_id: string;
  nome: string;
  mime: string;
  tamanho: number;
  dataUrl: string;
};

const LIMITE_DOC_BYTES = 1_500_000; // ~1,5 MB para manter sincronização leve no Supabase/offline

export function ehImagemAnexo(mime: string): boolean {
  return String(mime || '').toLowerCase().startsWith('image/');
}

export function formatarTamanhoAnexo(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function prepararAnexoArquivo(file: File, taskId: string): Promise<AnexoTarefa> {
  const mime = file.type || 'application/octet-stream';
  if (ehImagemAnexo(mime)) {
    const dataUrl = await fotoPequena(file);
    return {
      task_id: taskId,
      nome: (file.name || 'foto.jpg').slice(0, 120),
      mime: 'image/jpeg',
      tamanho: Math.round((dataUrl.length * 3) / 4),
      dataUrl,
    };
  }
  if (file.size > LIMITE_DOC_BYTES) {
    throw new Error('Arquivo muito grande. Envie documentos de até 1,5 MB.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Não foi possível ler este arquivo.'));
    reader.readAsDataURL(file);
  });
  return {
    task_id: taskId,
    nome: (file.name || 'documento').slice(0, 120),
    mime,
    tamanho: file.size,
    dataUrl,
  };
}
