import { createFileRoute } from "@tanstack/react-router";
import { Reports } from "@/components/business/finance";
import { pageHead } from "@/features/business/model";
export const Route = createFileRoute("/report")({
  head: () => pageHead("Report e analisi"),
  component: Reports,
});
