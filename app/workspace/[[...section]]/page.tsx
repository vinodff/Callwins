import { notFound } from "next/navigation";
import { WorkspaceApp } from "../../../components/workspace/WorkspaceApp";
import { isSection } from "../../../components/workspace/navigation";
import "../../../components/workspace/workspace.css";

export const metadata={robots:{index:false,follow:false}};

export default async function WorkspacePage({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section } = await params;
  const selected = section?.[0] ?? "overview";
  if ((section?.length ?? 0) > 1 || !isSection(selected)) notFound();
  return <WorkspaceApp section={selected} campaignWorker={process.env.TAALPOST_CAMPAIGN_WORKER === "1"} />;
}
