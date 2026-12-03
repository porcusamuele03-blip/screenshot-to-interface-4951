import { useState, useEffect, type FormEvent } from "react";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { Mail, LockKeyhole } from "lucide-react";
import { toast } from "sonner";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/features/business/provider";
import { Button } from "@/components/ui/button";
import { Modal } from "./shared";

export function AuthDialog() {
  const { authOpen, setAuthOpen, user } = useBusiness();
  const [mode, setMode] = useState<"login" | "signup" | "reset" | "password">("login");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setMode("password");
        setAuthOpen(true);
      }
    });
    return () => subscription.unsubscribe();
  }, [setAuthOpen]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    const email = String(values.get("email") ?? "");
    const password = String(values.get("password") ?? "");
    setBusy(true);
    setMessage("");
    try {
      let error;
      if (mode === "login") {
        ({ error } = await supabase.auth.signInWithPassword({ email, password }));
      } else if (mode === "signup") {
        const result = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        error = result.error;
        if (!error) setMessage("Controlla la tua email per confermare la registrazione.");
      } else if (mode === "reset") {
        ({ error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin,
        }));
        if (!error)
          setMessage("Se l’account esiste, riceverai un link per reimpostare la password.");
      } else {
        ({ error } = await supabase.auth.updateUser({ password }));
        if (!error) {
          toast.success("Password aggiornata.");
          setMode("login");
          setAuthOpen(false);
        }
      }
      if (error)
        setMessage(
          mode === "login"
            ? "Accesso non riuscito. Verifica email, password e conferma dell’account."
            : "Operazione non riuscita. Riprova o usa un’altra email.",
        );
      else if (mode === "login") setAuthOpen(false);
    } catch {
      setMessage("Connessione non disponibile. Riprova.");
    } finally {
      setBusy(false);
    }
  }
  async function oauth(provider: "google" | "lovable") {
    setBusy(true);
    try {
      const result = await lovable.auth.signInWithOAuth(provider, {
        redirect_uri: window.location.origin,
      });
      if (result.error) setMessage("Accesso non riuscito. Riprova.");
      else if (!result.redirected) setAuthOpen(false);
    } catch {
      setMessage("Accesso non disponibile.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open={authOpen}
      onClose={() => setAuthOpen(false)}
      title={
        mode === "signup"
          ? "Crea il tuo account"
          : mode === "reset"
            ? "Recupera la password"
            : mode === "password"
              ? "Nuova password"
              : "Accedi ad AI Entrepreneur"
      }
      description="Il tuo spazio aziendale è privato. I dati dimostrativi non vengono importati."
    >
      <form onSubmit={submit} className="space-y-4">
        {mode !== "password" && (
          <div className="form-field">
            <label htmlFor="auth-email">Email</label>
            <input
              id="auth-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              placeholder="nome@azienda.it"
            />
          </div>
        )}
        {mode !== "reset" && (
          <div className="form-field">
            <label htmlFor="auth-password">Password</label>
            <input
              id="auth-password"
              name="password"
              type="password"
              required
              minLength={8}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
            />
          </div>
        )}
        {message && (
          <p role="status" className="text-xs leading-6 text-warning">
            {message}
          </p>
        )}
        <Button disabled={busy} className="w-full" type="submit">
          <LockKeyhole size={15} />
          {busy
            ? "Attendi…"
            : mode === "signup"
              ? "Crea account"
              : mode === "reset"
                ? "Invia link"
                : mode === "password"
                  ? "Salva password"
                  : "Accedi"}
        </Button>
      </form>
      {(mode === "login" || mode === "signup") && (
        <>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            oppure
            <span className="h-px flex-1 bg-border" />
          </div>
          <Button variant="outline" disabled={busy} onClick={() => oauth("google")}>
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
              />
            </svg>
            Continua con Google
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => oauth("lovable")}>
            <LovableMark />
            Continua con Lovable
          </Button>
        </>
      )}
      {mode !== "password" && (
        <div className="flex flex-wrap justify-between gap-2">
          <Button
            variant="link"
            size="sm"
            onClick={() => {
              setMode(mode === "signup" ? "login" : "signup");
              setMessage("");
            }}
          >
            {mode === "signup" ? "Hai già un account? Accedi" : "Crea un account"}
          </Button>
          <Button
            variant="link"
            size="sm"
            onClick={() => {
              setMode(mode === "reset" ? "login" : "reset");
              setMessage("");
            }}
          >
            {mode === "reset" ? "Torna all’accesso" : "Password dimenticata?"}
          </Button>
        </div>
      )}
    </Modal>
  );
}
