export function PriceNotice({
  priceChanged,
  problems,
}: {
  priceChanged: boolean;
  problems: string[];
}) {
  if (!priceChanged && problems.length === 0) return null;
  return (
    <div
      role="status"
      className="mt-6 flex flex-col gap-1 border border-zinc-300 px-4 py-3 text-sm dark:border-zinc-700"
    >
      {priceChanged ? (
        <p>Des prix ont changé depuis l&apos;ajout au panier. Les montants affichés sont à jour.</p>
      ) : null}
      {problems.map((problem) => (
        <p key={problem} className="text-red-600 dark:text-red-400">
          {problem}
        </p>
      ))}
    </div>
  );
}
