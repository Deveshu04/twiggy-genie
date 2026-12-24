import { GroupOrderPage } from "@/components/GroupOrderPage";

export const metadata = { title: "Group order on Twiggy" };

export default async function GroupPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <GroupOrderPage code={code} />;
}
