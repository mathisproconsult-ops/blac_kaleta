import type { Metadata } from "next";
import { ContactForm } from "./contact-form";
import { requireVisiblePage } from "@/lib/page-visibility";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = {
  title: "Contact — Blac_Kaleta",
};

export default async function ContactPage() {
  await requireVisiblePage("/contact");
  const { contact_email: contactEmail } = await getSettings();

  return (
    <div className="mx-auto max-w-xl px-4 py-8 sm:px-6 sm:py-10 lg:px-10 lg:py-12">
      <h1 className="text-2xl font-semibold uppercase tracking-wide">Contact</h1>
      <a href={`mailto:${contactEmail}`} className="mt-4 block text-sm text-zinc-600 hover:underline dark:text-zinc-400">
        {contactEmail}
      </a>
      <ContactForm />
    </div>
  );
}
