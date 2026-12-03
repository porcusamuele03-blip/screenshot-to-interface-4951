import { createFileRoute } from "@tanstack/react-router";
import { Products } from "@/components/business/products";
import { pageHead } from "@/features/business/model";
export const Route = createFileRoute("/prodotti")({
  head: () => pageHead("Ricerca prodotti"),
  component: Products,
});
