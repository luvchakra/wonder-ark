"use server";

import { redirect, unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { cleanUpDeletedAccount, deleteAccount } from "@cofounderai/core/auth/delete-account";
import { isCurrentPassword } from "@cofounderai/core/auth/current-password";
import { createClient } from "@cofounderai/core/db/server";
import type { RenameActionState } from "@cofounderai/module-discovery/lib/tenancy/types";

export async function updateProfileAction(
  _prevState: RenameActionState,
  formData: FormData,
): Promise<RenameActionState> {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const bio = String(formData.get("bio") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  const jobTitle = String(formData.get("jobTitle") ?? "").trim();
  const location = String(formData.get("location") ?? "").trim();
  const timezone = String(formData.get("timezone") ?? "").trim();

  const supabase = await createClient();
  // updateUser's `data` merges into existing user_metadata -- it doesn't replace it, so
  // this can't clobber avatar_url (set separately by updateAvatarAction) or OAuth-provided
  // fields like `picture`.
  const { error } = await supabase.auth.updateUser({
    data: {
      full_name: fullName || null,
      bio: bio || null,
      phone: phone || null,
      job_title: jobTitle || null,
      location: location || null,
      timezone: timezone || null,
    },
  });
  if (error) return { error: error.message };

  revalidatePath("/dashboard/settings/profile");
  revalidatePath("/dashboard");
  return { success: true };
}

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const ALLOWED_AVATAR_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export async function updateAvatarAction(
  _prevState: RenameActionState,
  formData: FormData,
): Promise<RenameActionState> {
  const file = formData.get("avatar");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Choose an image to upload." };
  }
  if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
    return { error: "Only PNG, JPEG, WebP, or GIF images are supported." };
  }
  if (file.size > MAX_AVATAR_BYTES) {
    return { error: "Image must be 5MB or smaller." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  // Path is prefixed by the user's own id (storage RLS in
  // 20260906110000_avatars_storage_bucket.sql checks exactly this against auth.uid()), and
  // timestamped so a re-upload doesn't fight browser/CDN caching on the old file's URL.
  const extension = file.name.split(".").pop()?.toLowerCase() || "png";
  const path = `${user.id}/avatar-${Date.now()}.${extension}`;

  try {
    const { error: uploadError } = await supabase.storage
      .from("avatars")
      .upload(path, file, { contentType: file.type, upsert: true });
    if (uploadError) throw uploadError;

    const {
      data: { publicUrl },
    } = supabase.storage.from("avatars").getPublicUrl(path);

    const { error: updateError } = await supabase.auth.updateUser({
      data: { avatar_url: publicUrl },
    });
    if (updateError) throw updateError;
  } catch (error) {
    unstable_rethrow(error);
    return { error: error instanceof Error ? error.message : "Something went wrong." };
  }

  revalidatePath("/dashboard/settings/profile");
  revalidatePath("/dashboard");
  return { success: true };
}

export type PasswordActionState = { error: string } | { success: string } | null;

/** ARK-45: change the password while signed in. Asks for the current one, so an unlocked
 * computer isn't enough to take the account over. */
export async function changePasswordAction(
  _prevState: PasswordActionState,
  formData: FormData,
): Promise<PasswordActionState> {
  const currentPassword = String(formData.get("currentPassword") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");
  if (!currentPassword) return { error: "Enter your current password." };
  if (password.length < 8) return { error: "Password must be at least 8 characters." };
  if (password !== confirmPassword) return { error: "Passwords do not match." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return { error: "Not authenticated." };

  const check = await isCurrentPassword(user.email, currentPassword);
  if ("error" in check) return { error: check.error };
  if (!check.matches) return { error: "That isn't your current password." };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (error.code === "insufficient_aal") {
      return { error: "Your account has a second sign-in step. Open Platform admin, enter your code, then try again." };
    }
    return { error: error.message };
  }

  // As after a reset: whoever else knew the old password is signed out. The password is
  // already changed, so a failure here is reported beside that, not instead of it.
  const { error: othersError } = await supabase.auth.signOut({ scope: "others" });
  return {
    success: othersError
      ? "Password changed, but your other devices may still be signed in."
      : "Password changed. Your other devices are signed out.",
  };
}

/** ARK-45: for someone who forgot the current password, or signs in with Google and never had
 * one. The link goes only to the signed-in person's own address. */
export async function emailPasswordLinkAction(): Promise<PasswordActionState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return { error: "Not authenticated." };

  const origin = (await headers()).get("origin") ?? "http://localhost:3000";
  const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });
  if (error) return { error: error.message };
  return { success: `We've asked for a link to be sent to ${user.email}. It can take a few minutes.` };
}

/** ARK-43: delete your own account. The person proves it's them with their password, or by
 * typing their address when they have none. Everything else is decided and done in one step by
 * the database (core.delete_account). */
export async function deleteAccountAction(
  _prevState: PasswordActionState,
  formData: FormData,
): Promise<PasswordActionState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return { error: "Not authenticated." };

  if ((user.identities ?? []).some((identity) => identity.provider === "email")) {
    const password = String(formData.get("deletePassword") ?? "");
    if (!password) return { error: "Enter your password." };
    const check = await isCurrentPassword(user.email, password);
    if ("error" in check) return { error: check.error };
    if (!check.matches) return { error: "That isn't your password." };
  } else if (String(formData.get("deleteEmail") ?? "").trim().toLowerCase() !== user.email.toLowerCase()) {
    return { error: "Type your email address exactly as shown." };
  }

  const result = await deleteAccount({ id: user.id, email: user.email });
  if (!result.ok) return { error: result.error };

  // The account is gone whatever happens next: clear this browser, then the email and photo.
  await supabase.auth.signOut({ scope: "local" });
  const { id, email } = user;
  after(() => cleanUpDeletedAccount({ id, email, plan: result.plan }));
  redirect("/login?deleted=1");
}
