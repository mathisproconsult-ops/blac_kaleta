import { createClient } from "@/lib/supabase/server";
import { logout } from "./actions";
import { AdminSidebar, type NavEntry } from "./admin-sidebar";

export default async function AdminDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const email = (data?.claims as { email?: string } | undefined)?.email;

  const { count: unreadOrders } = await supabase
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("read", false);

  const navItems: NavEntry[] = [
    { type: "link", label: "Overview", href: "/admin" },
    { type: "link", label: "Commandes", href: "/admin/orders", badge: unreadOrders ?? 0 },
    {
      type: "group",
      label: "Vente",
      children: [
        { label: "Produits", href: "/admin/products" },
        { label: "Catégories", href: "/admin/categories" },
        { label: "Techniques", href: "/admin/techniques" },
        { label: "Options", href: "/admin/options" },
      ],
    },
    { type: "link", label: "Œuvres récentes", href: "/admin/oeuvres-recentes" },
    { type: "link", label: "Sketchbook", href: "/admin/sketchbook" },
    { type: "link", label: "Médias", href: "/admin/media" },
    { type: "link", label: "Clients", href: "/admin/customers" },
    { type: "link", label: "Messages", href: "/admin/messages" },
    {
      type: "group",
      label: "Réglages",
      children: [
        { label: "Menu", href: "/admin/menu" },
        { label: "Pied de page", href: "/admin/footer" },
        { label: "Contenu des pages", href: "/admin/pages" },
        { label: "Popups", href: "/admin/popups" },
      ],
    },
    { type: "link", label: "Paramètres", href: "/admin/settings" },
  ];

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <AdminSidebar navItems={navItems} email={email} logoutAction={logout} />
      <main className="flex-1 overflow-x-hidden bg-[#fafaf9] p-4 dark:bg-[#0a0a0a] dark:text-zinc-100 sm:p-6 lg:p-10">
        {children}
      </main>
    </div>
  );
}
