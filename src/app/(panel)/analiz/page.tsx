import { AnalysisView } from "./analysis-view";
import { analysisProps, normPeriod } from "./compute";

export const dynamic = "force-dynamic";

export default async function AnalysisPage({ searchParams }: { searchParams: Promise<{ donem?: string }> }) {
  const sp = await searchParams;
  return <AnalysisView {...await analysisProps(normPeriod(sp.donem))} />;
}
