import { createFileRoute } from "@tanstack/react-router";
import { Agents } from "@/components/business/operations";
import { pageHead } from "@/features/business/model";
export const Route = createFileRoute("/agenti")({
  head: () => pageHead("Agenti AI"),
  component: Agents,
});
