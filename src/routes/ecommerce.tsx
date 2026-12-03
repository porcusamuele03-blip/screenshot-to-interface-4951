import { createFileRoute } from "@tanstack/react-router";
import { Ecommerce } from "@/components/business/ecommerce";
import { pageHead } from "@/features/business/model";
export const Route = createFileRoute("/ecommerce")({
  head: () => pageHead("E-commerce"),
  component: Ecommerce,
});
