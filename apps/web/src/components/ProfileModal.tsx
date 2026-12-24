"use client";

import type { UserProfile } from "@twiggy/shared";
import { useState, type FormEvent } from "react";
import { updateUserProfileApi } from "@/lib/api";
import { ProfileFields, type ProfileDraft } from "./ProfileFields";
import { Dialog, errorText, Notice } from "./ui";

export function ProfileModal({
  token,
  user,
  onClose,
  onUpdated
}: {
  token: string;
  user: UserProfile;
  onClose: () => void;
  onUpdated: (user: UserProfile) => void;
}) {
  const { name, city, address, diet, allergens, budget } = user;
  const [draft, setDraft] = useState<ProfileDraft>({ name, city, address, diet, allergens, budget });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { city: nextCity, ...rest } = draft;
      const res = await updateUserProfileApi(token, {
        ...rest,
        ...(nextCity !== city ? { city: nextCity } : {})
      });
      onUpdated(res.user);
      onClose();
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  };

  return (
    <Dialog title="Your profile" onClose={onClose}>
      <form onSubmit={(event) => void save(event)} className="space-y-5">
        <ProfileFields value={draft} onChange={setDraft} />
        {error && <Notice tone="error">{error}</Notice>}
        <button type="submit" disabled={saving} className="btn btn-primary w-full">
          {saving ? "Saving…" : "Save profile"}
        </button>
      </form>
    </Dialog>
  );
}
