export async function qrSquares(text: string): Promise<boolean[][]> {
  const { default: make } = await import('qrcode-generator');
  const code = make(0, 'M');
  code.addData(text);
  code.make();
  const size = code.getModuleCount();
  return Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => code.isDark(y, x)));
}
