import { createFileRoute } from "@tanstack/react-router";
import { Settings } from "@/components/business/settings";
import { pageHead } from "@/features/business/model";
export const Route = createFileRoute("/impostazioni")({
  head: () => pageHead("Impostazioni"),
  component: Settings,
});
