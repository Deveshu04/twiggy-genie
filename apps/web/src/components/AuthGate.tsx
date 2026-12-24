"use client";

import type { UserProfile } from "@twiggy/shared";
import { useState, type FormEvent } from "react";
import { loginAccount, signupAccount } from "@/lib/api";
import { DishPhoto } from "./DishPhoto";
import { ProfileFields, type ProfileDraft } from "./ProfileFields";
import { errorText, Logo, Notice, VegMark } from "./ui";

const EMPTY_PROFILE: ProfileDraft = {
  name: "",
  city: "Bengaluru",
  address: "",
  diet: "veg",
  allergens: [],
  budget: 500
};

function ExampleOrder() {
  return (
    <figure className="max-w-md space-y-3 text-[17px]">
      <p className="ml-10 rounded-2xl rounded-br-sm bg-white/12 px-4 py-3">
        Something spicy under ₹300, in 40 minutes. No peanuts, I&apos;m vegetarian.
      </p>
      <div className="mr-10 rounded-2xl rounded-bl-sm bg-surface px-4 py-3 text-ink">
        <p>This fits. Shall I order it?</p>
        <div className="mt-3 flex items-center gap-2 border-t border-line pt-3">
          <DishPhoto dishName="Masala Dosa" className="mr-1 h-16 w-24 rounded-lg" />
          <VegMark type="veg" />
          <span className="flex-1 font-semibold">Masala Dosa</span>
          <span>₹214</span>
        </div>
        <p className="mt-1 text-[15px] text-muted">Arrives in about 34 minutes. No peanuts.</p>
      </div>
      <p className="ml-auto w-fit rounded-2xl rounded-br-sm bg-white/12 px-4 py-3">Haan, kar do</p>
      <figcaption className="pt-1 text-[15px] text-white/70">
        An example. Genie never orders until you say yes.{" "}
        <a href="/credits" className="underline underline-offset-4">Photo credits</a>
      </figcaption>
    </figure>
  );
}

export function AuthGate({
  onAuthenticated
}: {
  onAuthenticated: (token: string, user: UserProfile) => void;
}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [profile, setProfile] = useState(EMPTY_PROFILE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isLogin = mode === "login";

  const authenticate = async (
    request: () => Promise<{ token: string; user: UserProfile }>
  ): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const { token, user } = await request();
      onAuthenticated(token, user);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    void authenticate(() =>
      isLogin ? loginAccount(email, password) : signupAccount({ email, password, ...profile })
    );
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1fr]">
      <section className="flex flex-col gap-8 bg-brinjal px-6 py-6 text-white lg:px-14 lg:py-10">
        <Logo inverted />
        <div className="flex max-w-xl flex-1 flex-col justify-center gap-10">
          <h1 className="text-4xl text-balance sm:text-5xl lg:text-6xl">Order food by asking for it.</h1>
          <div className="hidden lg:block">
            <ExampleOrder />
          </div>
        </div>
      </section>

      <main className="flex items-center justify-center bg-surface px-5 py-8 sm:px-10">
        <div className={`w-full ${isLogin ? "max-w-sm" : "max-w-lg"}`}>
          <h2 className="text-3xl">{isLogin ? "Log in" : "Create your account"}</h2>
          <p className="mt-1 text-muted">
            {isLogin ? "New to Twiggy? " : "Already have an account? "}
            <button
              type="button"
              className="min-h-10 font-semibold text-brinjal underline underline-offset-4"
              onClick={() => {
                setMode(isLogin ? "signup" : "login");
                setError(null);
              }}
            >
              {isLogin ? "Create an account" : "Log in"}
            </button>
          </p>

          <form onSubmit={submit} className="mt-5 space-y-4">
            <label className="block">
              <span className="mb-1 block font-semibold">Email</span>
              <input required type="email" autoComplete="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold">Password</span>
              <input
                required
                type="password"
                minLength={isLogin ? 1 : 8}
                autoComplete={isLogin ? "current-password" : "new-password"}
                className="field"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              {!isLogin && <span className="mt-1 block text-[15px] text-muted">At least 8 characters.</span>}
            </label>
            {!isLogin && <ProfileFields value={profile} onChange={setProfile} />}
            {error && <Notice tone="error">{error}</Notice>}
            <button type="submit" disabled={busy} className="btn btn-primary w-full">
              {busy ? "One moment…" : isLogin ? "Log in" : "Create account"}
            </button>
          </form>

          {isLogin && (
            <div className="mt-6 border-t border-line pt-5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void authenticate(() => loginAccount("demo@twiggy.in", "twiggy123"))}
                className="btn btn-quiet w-full"
              >
                Try the demo account
              </button>
              <p className="mt-2 text-[15px] text-muted">
                Vegetarian, allergic to peanuts, in Bengaluru. Shared by everyone who tries it.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
