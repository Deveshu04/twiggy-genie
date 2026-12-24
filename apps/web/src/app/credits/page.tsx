import { Logo } from "@/components/ui";
import credits from "@/lib/photo-credits.json";

export const metadata = { title: "Photo credits | Twiggy" };

export default function CreditsPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
      <Logo />
      <h1 className="mt-8 text-4xl">Photo credits</h1>
      <p className="mt-2 text-muted">
        Food photos come from Wikimedia Commons, cropped and resized. They show the kind of dish, not
        the exact plate a restaurant will send.
      </p>
      <ul className="mt-5 divide-y divide-line border-y border-line">
        {credits.map((credit) => (
          <li key={credit.dish} className="py-3">
            <a href={credit.page} className="font-semibold text-brinjal underline underline-offset-4">
              {credit.dish}
            </a>
            <span className="block text-[15px] text-muted">
              {credit.author},{" "}
              {credit.licenseUrl ? (
                <a href={credit.licenseUrl} className="underline underline-offset-4">{credit.license}</a>
              ) : (
                credit.license
              )}
            </span>
          </li>
        ))}
      </ul>
    </main>
  );
}
