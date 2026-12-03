import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { stateSchema } from "./model";

export const askManager = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ message: z.string().trim().min(1).max(2000) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("businesses")
      .select("state")
      .eq("owner_id", context.userId)
      .maybeSingle();

    if (error) {
      return {
        ok: false as const,
        error: "Spazio aziendale non disponibile. La richiesta AI non è stata inviata.",
      };
    }
    const parsed = stateSchema.safeParse(row?.state);
    if (!row || !parsed.success) {
      return {
        ok: false as const,
        error: "Attiva prima il tuo spazio reale. La demo non invia richieste AI.",
      };
    }

    try {
      const { requestManagerPlan, ManagerRequestError } = await import("./manager.server");
      const result = await requestManagerPlan({ state: parsed.data, message: data.message });
      return { ok: true as const, response: result.response, text: result.text };
    } catch (error) {
      const { ManagerRequestError } = await import("./manager.server");
      return {
        ok: false as const,
        error:
          error instanceof ManagerRequestError
            ? error.message
            : "Richiesta AI non riuscita. Il tuo testo è ancora disponibile per riprovare.",
      };
    }
  });
