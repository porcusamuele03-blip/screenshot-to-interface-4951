import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { stateSchema, emptyState } from "./model";
import { z } from "zod";

export const loadWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("businesses")
      .select("id,state,revision")
      .eq("owner_id", context.userId)
      .maybeSingle();
    if (error) throw new Error("Impossibile caricare lo spazio aziendale.");
    return data
      ? { id: data.id, state: stateSchema.parse(data.state), revision: data.revision }
      : null;
  });
export const createWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const state = emptyState();
    const { data, error } = await context.supabase
      .from("businesses")
      .insert({ owner_id: context.userId, name: state.settings.name, state })
      .select("id,revision")
      .single();
    if (error)
      throw new Error(
        "Impossibile creare lo spazio aziendale. Potrebbe esistere già: ricarica la pagina.",
      );
    return { id: data.id, state, revision: data.revision };
  });
export const saveWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        revision: z.number().int().nonnegative(),
        state: stateSchema,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("businesses")
      .update({ state: data.state, name: data.state.settings.name })
      .eq("id", data.id)
      .eq("owner_id", context.userId)
      .eq("revision", data.revision)
      .select("revision")
      .maybeSingle();
    if (error) throw new Error("Salvataggio non riuscito. Nessuna modifica applicata.");
    if (!row)
      throw new Error(
        "Lo spazio è stato modificato in un’altra finestra. Ricarica prima di continuare.",
      );
    return row.revision;
  });
