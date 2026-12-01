import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EmojiPicker } from "./EmojiPicker";

describe("EmojiPicker", () => {
  beforeEach(() => localStorage.clear());

  it("закрыт по умолчанию и открывается по кнопке", async () => {
    const user = userEvent.setup();
    render(<EmojiPicker onSelect={vi.fn()} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Эмодзи" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("вызывает onSelect и оставляет панель открытой", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<EmojiPicker onSelect={onSelect} />);
    await user.click(screen.getByRole("button", { name: "Эмодзи" }));
    await user.click(screen.getByRole("button", { name: "😀" }));
    expect(onSelect).toHaveBeenCalledWith("😀");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("закрывается по Esc и по клику снаружи", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <span>outside</span>
        <EmojiPicker onSelect={vi.fn()} />
      </div>,
    );
    await user.click(screen.getByRole("button", { name: "Эмодзи" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Эмодзи" }));
    await user.click(screen.getByText("outside"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("показывает выбранные эмодзи в «Недавних» при следующем открытии", async () => {
    const user = userEvent.setup();
    render(<EmojiPicker onSelect={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Эмодзи" }));
    await user.click(screen.getByRole("button", { name: "🔥" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Эмодзи" }));
    expect(
      screen.getByRole("button", { name: "Недавние" }),
    ).toBeInTheDocument();
  });
});
