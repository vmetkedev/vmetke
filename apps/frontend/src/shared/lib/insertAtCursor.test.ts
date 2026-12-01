import { describe, expect, it } from "vitest";
import { insertAtCursor } from "./insertAtCursor";

describe("insertAtCursor", () => {
  it("вставляет в позицию курсора", () => {
    expect(insertAtCursor("ab", "😀", 1, 1)).toEqual({
      value: "a😀b",
      cursor: 3,
    });
  });

  it("заменяет выделение", () => {
    expect(insertAtCursor("abcd", "😀", 1, 3)).toEqual({
      value: "a😀d",
      cursor: 3,
    });
  });

  it("вставляет в конец пустой строки", () => {
    expect(insertAtCursor("", "👍", 0, 0)).toEqual({ value: "👍", cursor: 2 });
  });

  it("возвращает null при превышении maxLength", () => {
    expect(insertAtCursor("abc", "😀", 3, 3, 4)).toBeNull();
  });
});
