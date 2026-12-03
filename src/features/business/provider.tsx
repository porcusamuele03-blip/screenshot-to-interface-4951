import { createContext, useContext, useEffect, useState, useRef, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { demoState, logChange, type BusinessState } from "./model";
import { loadWorkspace, createWorkspace, saveWorkspace } from "./workspace.functions";

type Store = {
  state: BusinessState;
  demo: boolean;
  busy: boolean;
  user: User | null;
  authOpen: boolean;
  setAuthOpen: (v: boolean) => void;
  change: (fn: (s: BusinessState) => BusinessState) => Promise<boolean>;
  activate: () => Promise<boolean>;
  switchDemo: () => void;
};
const Context = createContext<Store | null>(null);
export function BusinessProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(demoState);
  const [demo, setDemo] = useState(true);
  const [busy, setBusy] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const workspace = useRef<{ id: string; revision: number } | null>(null);
  const locked = useRef(false);
  const identity = useRef<string | null>(null);
  const load = useServerFn(loadWorkspace);
  const create = useServerFn(createWorkspace);
  const save = useServerFn(saveWorkspace);
  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);
  useEffect(() => {
    identity.current = user?.id ?? null;
    if (!user) {
      workspace.current = null;
      setDemo(true);
      setState(demoState());
      return;
    }
    const id = user.id;
    setBusy(true);
    load()
      .then((row) => {
        if (identity.current !== id) return;
        if (row) {
          workspace.current = { id: row.id, revision: row.revision };
          setState(row.state);
          setDemo(false);
        }
        setAuthOpen(false);
      })
      .catch(() => toast.error("Spazio aziendale non disponibile. La demo resta separata."))
      .finally(() => setBusy(false));
  }, [user?.id]);
  async function change(fn: (s: BusinessState) => BusinessState) {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    const next = fn(structuredClone(state));
    try {
      if (!demo) {
        const current = workspace.current;
        if (!current) throw new Error("Accedi per salvare.");
        const revision = await save({ data: { ...current, state: next } });
        workspace.current = { id: current.id, revision };
      }
      setState(next);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Operazione non riuscita.");
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function activate() {
    if (!user) {
      setAuthOpen(true);
      return false;
    }
    setBusy(true);
    try {
      let row = await load();
      if (!row) row = await create();
      workspace.current = { id: row.id, revision: row.revision };
      setState(row.state);
      setDemo(false);
      toast.success("Spazio reale attivo. Nessun dato demo è stato importato.");
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Attivazione non riuscita.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <Context.Provider
      value={{
        state,
        demo,
        busy,
        user,
        authOpen,
        setAuthOpen,
        change,
        activate,
        switchDemo: () => {
          setDemo(true);
          setState(demoState());
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useBusiness() {
  const store = useContext(Context);
  if (!store) throw new Error("BusinessProvider missing");
  return store;
}
