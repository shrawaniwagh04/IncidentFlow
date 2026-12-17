import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("App", () => {
  it("renders the title and sends a signed-out user to the login page", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "unauthenticated", message: "Sign in" }), { status: 401 })));
    render(<App />);
    expect(screen.getByText("Incident Flow")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
  });
});
