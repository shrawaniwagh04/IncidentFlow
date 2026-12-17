import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, type ReactNode } from "react";
import { api, ApiError, type Me } from "./api";

interface AuthState { me: Me | null; loading: boolean; signOut: () => Promise<void> }
const Ctx = createContext<AuthState>({ me: null, loading: true, signOut: async () => undefined });
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["me"],
    queryFn: () => api<Me>("/me").catch((e) => { if (e instanceof ApiError && e.status === 401) return null; throw e; }),
    retry: false,
  });
  const signOut = async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    qc.setQueryData(["me"], null);
    qc.removeQueries({ predicate: (x) => x.queryKey[0] !== "me" });
  };
  return <Ctx.Provider value={{ me: q.data ?? null, loading: q.isLoading, signOut }}>{children}</Ctx.Provider>;
}
