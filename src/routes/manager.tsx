import { createFileRoute } from "@tanstack/react-router";
import { Manager } from "@/components/business/operations";
import { pageHead } from "@/features/business/model";
export const Route = createFileRoute("/manager")({
  head: () => pageHead("AI Manager"),
  component: Manager,
});
