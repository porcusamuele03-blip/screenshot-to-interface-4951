import { createFileRoute } from "@tanstack/react-router";
import { Dashboard } from "@/components/business/dashboard";
import { pageHead } from "@/features/business/model";
export const Route = createFileRoute("/")({
  head: () => pageHead("Panoramica aziendale"),
  component: Dashboard,
});
