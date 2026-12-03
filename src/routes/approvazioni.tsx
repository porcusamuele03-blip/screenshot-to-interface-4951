import { createFileRoute } from "@tanstack/react-router";
import { Approvals } from "@/components/business/operations";
import { pageHead } from "@/features/business/model";
export const Route = createFileRoute("/approvazioni")({
  head: () => pageHead("Centro approvazioni"),
  component: Approvals,
});
