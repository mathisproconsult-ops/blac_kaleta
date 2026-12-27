export function HiddenPageBadge({ children = "Masquée" }: { children?: string }) {
  return (
    <span className="rounded bg-[#fbeee3] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#9a4f16] dark:bg-[#2c1c0f] dark:text-[#e8a870]">
      {children}
    </span>
  );
}
