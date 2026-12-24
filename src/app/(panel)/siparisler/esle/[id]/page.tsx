import { EsleView } from "./esle-view";

export default async function EslePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EsleView id={id} />;
}
