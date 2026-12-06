import { RequestDetail } from '@/components/app/request-detail';

export default async function RequestPage({ params }: PageProps<'/[locale]/app/requests/[id]'>) {
  const { id } = await params;
  return <RequestDetail id={id} />;
}
