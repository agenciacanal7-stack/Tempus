export type CoisaGaveta = { categoria: string; texto: string; feito?: boolean; nota?: string };
export type Ideia = { texto: string; foto?: string };

// Reduz a foto para caber no banco (lado maior 900px, JPEG).
export async function fotoPequena(f: File): Promise<string> {
  const img = await createImageBitmap(f);
  const k = Math.min(1, 900 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}
