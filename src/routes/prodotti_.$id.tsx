import { createFileRoute } from "@tanstack/react-router";
import { ProductDetail } from "@/components/business/products";
import { pageHead } from "@/features/business/model";
export const Route = createFileRoute("/prodotti_/$id")({
  head: () => pageHead("Dettaglio prodotto"),
  component: ProductPage,
});
function ProductPage() {
  const { id } = Route.useParams();
  return <ProductDetail id={id} />;
}
