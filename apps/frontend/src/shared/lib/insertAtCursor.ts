// Вставляет текст в позицию курсора (или поверх выделения).
// Возвращает null, если результат превысит maxLength.
export function insertAtCursor(
  value: string,
  insert: string,
  selectionStart: number,
  selectionEnd: number,
  maxLength?: number,
): { value: string; cursor: number } | null {
  const start = Math.max(
    0,
    Math.min(selectionStart, selectionEnd, value.length),
  );
  const end = Math.min(value.length, Math.max(selectionStart, selectionEnd));
  const next = value.slice(0, start) + insert + value.slice(end);
  if (maxLength !== undefined && next.length > maxLength) return null;
  return { value: next, cursor: start + insert.length };
}
