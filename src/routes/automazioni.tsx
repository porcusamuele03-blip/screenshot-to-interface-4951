import { createFileRoute } from "@tanstack/react-router";
import { Tasks } from "@/components/business/operations";
import { pageHead } from "@/features/business/model";
export const Route = createFileRoute("/automazioni")({
  head: () => pageHead("Automazioni e attività"),
  component: Tasks,
});
