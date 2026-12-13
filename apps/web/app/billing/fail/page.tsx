import PaymentFailure from "./payment-failure";

export default async function PaymentFailurePage({ searchParams }: {
  searchParams: Promise<{ code?: string }>;
}) {
  const { code } = await searchParams;
  return <PaymentFailure canceled={code === "PAY_PROCESS_CANCELED" || code === "USER_CANCEL"}/>;
}
