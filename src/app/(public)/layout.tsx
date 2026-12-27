import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { TranslationProvider } from "@/components/translation-provider";
import { getSettings } from "@/lib/settings";
import { getActivePopups } from "@/lib/popups";
import { getMenuItems, getFooterLinks } from "@/lib/site-nav";
import { CartProvider } from "@/lib/cart-context";
import { getHiddenPaths } from "@/lib/page-visibility";
import { isHrefHidden } from "@/lib/page-paths";
import { PageRefresher } from "@/components/page-refresher";
import { PopupManager } from "./popup-manager";

export default async function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [allMenuItems, allFooterLinks, settings, popups, hiddenPaths] = await Promise.all([
    getMenuItems(),
    getFooterLinks(),
    getSettings(),
    getActivePopups(),
    getHiddenPaths(),
  ]);
  const menuItems = allMenuItems.filter((item) => !isHrefHidden(item.href, hiddenPaths));
  const footerLinks = allFooterLinks.filter((link) => !isHrefHidden(link.href, hiddenPaths));

  return (
    <TranslationProvider>
      <CartProvider shopHidden={isHrefHidden("/boutique", hiddenPaths)}>
        <div className="flex flex-col">
          <SiteHeader
            items={menuItems}
            siteName={settings.shop_name}
            logoUrl={settings.header_logo_url}
          />
          <main className="flex-1">{children}</main>
          <SiteFooter
            copyrightText={settings.footer_copyright_text}
            links={footerLinks}
          />
        </div>
        <PageRefresher />
        <PopupManager popups={popups} />
      </CartProvider>
    </TranslationProvider>
  );
}
