import { createFileRoute } from "@tanstack/react-router";
import { Finance } from "@/components/business/finance";
import { pageHead } from "@/features/business/model";
export const Route = createFileRoute("/finanze")({
  head: () => pageHead("Centro finanziario"),
  component: Finance,
});
