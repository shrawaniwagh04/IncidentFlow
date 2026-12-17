import { useSearchParams } from "react-router-dom";

const MESSAGES: Record<string, { title: string; body: string; retry: boolean }> = {
  denied: { title: "You don't have access", body: "You don't have access; ask an Admin.", retry: false },
  idp_unavailable: { title: "Sign-in is unavailable", body: "Google sign-in is unavailable right now. Already signed-in users are not affected. Try again in a moment.", retry: true },
  invalid_login: { title: "Sign-in could not be verified", body: "The sign-in could not be verified. Start again.", retry: true },
  expired: { title: "Your session expired", body: "Sign in to continue. Anything you were typing may need to be re-entered.", retry: false },
};

export function LoginPage() {
  const [params] = useSearchParams();
  const error = params.get("error");
  const msg = error ? MESSAGES[error] : undefined;
  const returnTo = params.get("returnTo");
  const href = `/api/auth/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`;
  return (
    <main style={{ maxWidth: 420, margin: "4rem auto", padding: "0 1rem" }}>
      <h1>Sign in</h1>
      {msg && (
        <div role="alert" style={{ border: "1px solid currentColor", padding: "0.75rem", margin: "1rem 0" }}>
          <strong>⚠ {msg.title}</strong>
          <p style={{ margin: "0.25rem 0 0" }}>{msg.body}</p>
        </div>
      )}
      <p>Incident Flow uses your organisation's single sign-on.</p>
      <a href={href} style={{ display: "inline-block", minHeight: 44, lineHeight: "44px", padding: "0 1.25rem", border: "1px solid currentColor", borderRadius: 6 }}>
        {msg?.retry ? "Try again with Google" : "Sign in with Google"}
      </a>
    </main>
  );
}
